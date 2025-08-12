const rateLimit = require('express-rate-limit');
const slowDown = require('express-slow-down');
const helmet = require('helmet');
const mongoSanitize = require('express-mongo-sanitize');
const xss = require('xss-clean');
const hpp = require('hpp');
const cors = require('cors');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');
const logger = require('../utils/logger');
const geoip = require('geoip-lite');
const crypto = require('crypto');

// Enhanced rate limiting for different endpoints
const createRateLimit = (windowMs, max, message, skipSuccessfulRequests = false) => {
  return rateLimit({
    windowMs,
    max,
    message: {
      success: false,
      error: message
    },
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests,
    handler: (req, res) => {
      logger.warn(`Rate limit exceeded for IP: ${req.ip}, endpoint: ${req.path}`);
      res.status(429).json({
        success: false,
        error: message,
        retryAfter: Math.round(windowMs / 1000)
      });
    }
  });
};

// Different rate limits for different endpoints
const authRateLimit = createRateLimit(
  15 * 60 * 1000, // 15 minutes
  5, // 5 attempts
  'Too many authentication attempts, please try again later',
  true
);

const tradingRateLimit = createRateLimit(
  60 * 1000, // 1 minute
  100, // 100 requests
  'Too many trading requests, please slow down'
);

const generalRateLimit = createRateLimit(
  15 * 60 * 1000, // 15 minutes
  1000, // 1000 requests
  'Too many requests, please try again later'
);

const apiRateLimit = createRateLimit(
  60 * 1000, // 1 minute
  60, // 60 requests per minute
  'API rate limit exceeded'
);

// Progressive delay for repeated requests
const speedLimiter = slowDown({
  windowMs: 15 * 60 * 1000, // 15 minutes
  delayAfter: 50, // Allow 50 requests per windowMs without delay
  delayMs: 500, // Add 500ms delay per request after delayAfter
  maxDelayMs: 20000, // Maximum delay of 20 seconds
});

// Security headers configuration
const securityHeaders = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https:"],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'", "wss:", "ws:"],
      frameSrc: ["'none'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: [],
    },
  },
  crossOriginEmbedderPolicy: false,
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  }
});

// CORS configuration
const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (mobile apps, etc.)
    if (!origin) return callback(null, true);
    
    const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',') || [
      'http://localhost:3000',
      'http://localhost:3001',
      'https://dex-platform.com'
    ];
    
    if (allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      logger.warn(`CORS blocked origin: ${origin}`);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  optionsSuccessStatus: 200,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-API-Key']
};

// IP whitelist/blacklist middleware
const ipFilter = (req, res, next) => {
  const clientIP = req.ip || req.connection.remoteAddress;
  
  // Check blacklist
  const blacklistedIPs = process.env.BLACKLISTED_IPS?.split(',') || [];
  if (blacklistedIPs.includes(clientIP)) {
    logger.warn(`Blocked blacklisted IP: ${clientIP}`);
    return res.status(403).json({
      success: false,
      error: 'Access denied'
    });
  }
  
  // Check whitelist for admin endpoints
  if (req.path.startsWith('/api/v1/admin')) {
    const whitelistedIPs = process.env.ADMIN_WHITELISTED_IPS?.split(',') || [];
    if (whitelistedIPs.length > 0 && !whitelistedIPs.includes(clientIP)) {
      logger.warn(`Blocked non-whitelisted IP for admin access: ${clientIP}`);
      return res.status(403).json({
        success: false,
        error: 'Admin access denied'
      });
    }
  }
  
  next();
};

// Geolocation-based restrictions
const geoFilter = (req, res, next) => {
  const clientIP = req.ip || req.connection.remoteAddress;
  const geo = geoip.lookup(clientIP);
  
  if (geo) {
    req.geoLocation = geo;
    
    // Check restricted countries
    const restrictedCountries = process.env.RESTRICTED_COUNTRIES?.split(',') || [];
    if (restrictedCountries.includes(geo.country)) {
      logger.warn(`Blocked access from restricted country: ${geo.country}, IP: ${clientIP}`);
      return res.status(403).json({
        success: false,
        error: 'Service not available in your region'
      });
    }
  }
  
  next();
};

// Device fingerprinting
const deviceFingerprint = (req, res, next) => {
  const userAgent = req.get('User-Agent') || '';
  const acceptLanguage = req.get('Accept-Language') || '';
  const acceptEncoding = req.get('Accept-Encoding') || '';
  const ip = req.ip || req.connection.remoteAddress;
  
  // Create device fingerprint
  const fingerprintData = `${userAgent}|${acceptLanguage}|${acceptEncoding}|${ip}`;
  const fingerprint = crypto.createHash('sha256').update(fingerprintData).digest('hex');
  
  req.deviceFingerprint = fingerprint;
  next();
};

// Suspicious activity detection
const suspiciousActivityDetector = async (req, res, next) => {
  try {
    if (req.user) {
      const userId = req.user._id;
      const currentTime = new Date();
      const oneHourAgo = new Date(currentTime.getTime() - 60 * 60 * 1000);
      
      // Check for suspicious patterns
      const recentActivities = await ActivityLog.find({
        userId,
        createdAt: { $gte: oneHourAgo }
      }).sort({ createdAt: -1 }).limit(50);
      
      // Detect rapid-fire requests
      const rapidRequests = recentActivities.filter(activity => 
        currentTime - activity.createdAt < 60000 // Within last minute
      );
      
      if (rapidRequests.length > 20) {
        logger.warn(`Suspicious rapid requests detected for user: ${req.user.email}`);
        await ActivityLog.create({
          userId,
          action: 'security_alert',
          details: { 
            type: 'rapid_requests',
            count: rapidRequests.length,
            timeframe: '1_minute'
          },
          severity: 'high',
          category: 'security',
          ipAddress: req.ip,
          userAgent: req.get('User-Agent')
        });
      }
      
      // Detect multiple IP addresses
      const uniqueIPs = [...new Set(recentActivities.map(a => a.ipAddress))];
      if (uniqueIPs.length > 5) {
        logger.warn(`Multiple IP addresses detected for user: ${req.user.email}`);
        await ActivityLog.create({
          userId,
          action: 'security_alert',
          details: { 
            type: 'multiple_ips',
            ips: uniqueIPs,
            count: uniqueIPs.length
          },
          severity: 'medium',
          category: 'security',
          ipAddress: req.ip,
          userAgent: req.get('User-Agent')
        });
      }
      
      // Detect unusual trading patterns
      const tradingActivities = recentActivities.filter(activity => 
        ['order_placed', 'order_cancelled', 'trade_executed'].includes(activity.action)
      );
      
      if (tradingActivities.length > 100) {
        logger.warn(`High frequency trading detected for user: ${req.user.email}`);
        await ActivityLog.create({
          userId,
          action: 'security_alert',
          details: { 
            type: 'high_frequency_trading',
            count: tradingActivities.length,
            timeframe: '1_hour'
          },
          severity: 'medium',
          category: 'trading',
          ipAddress: req.ip,
          userAgent: req.get('User-Agent')
        });
      }
    }
    
    next();
  } catch (error) {
    logger.error('Error in suspicious activity detection:', error);
    next(); // Continue even if detection fails
  }
};

// Request signature validation for API keys
const validateApiSignature = (req, res, next) => {
  const apiKey = req.get('X-API-Key');
  const signature = req.get('X-Signature');
  const timestamp = req.get('X-Timestamp');
  
  if (apiKey && signature && timestamp) {
    // Validate timestamp (prevent replay attacks)
    const currentTime = Date.now();
    const requestTime = parseInt(timestamp);
    const timeDiff = Math.abs(currentTime - requestTime);
    
    if (timeDiff > 60000) { // 1 minute tolerance
      return res.status(401).json({
        success: false,
        error: 'Request timestamp too old'
      });
    }
    
    // TODO: Validate signature against API secret
    // This would require looking up the API key and validating the HMAC signature
    req.apiAuthenticated = true;
  }
  
  next();
};

// Content validation
const validateContent = (req, res, next) => {
  // Check for malicious content patterns
  const maliciousPatterns = [
    /(<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>)/gi,
    /(javascript:|vbscript:|onload=|onerror=)/gi,
    /(union\s+select|drop\s+table|insert\s+into)/gi
  ];
  
  const checkContent = (obj) => {
    if (typeof obj === 'string') {
      return maliciousPatterns.some(pattern => pattern.test(obj));
    }
    if (typeof obj === 'object' && obj !== null) {
      return Object.values(obj).some(checkContent);
    }
    return false;
  };
  
  if (checkContent(req.body) || checkContent(req.query)) {
    logger.warn(`Malicious content detected from IP: ${req.ip}`);
    return res.status(400).json({
      success: false,
      error: 'Invalid request content'
    });
  }
  
  next();
};

module.exports = {
  authRateLimit,
  tradingRateLimit,
  generalRateLimit,
  apiRateLimit,
  speedLimiter,
  securityHeaders,
  corsOptions: cors(corsOptions),
  ipFilter,
  geoFilter,
  deviceFingerprint,
  suspiciousActivityDetector,
  validateApiSignature,
  validateContent,
  sanitizers: {
    mongoSanitize: mongoSanitize(),
    xssClean: xss(),
    parameterPollution: hpp()
  }
};
