const jwt = require('jsonwebtoken');
const User = require('../models/User');
const logger = require('../utils/logger');

// Protect routes - require authentication
const protect = async (req, res, next) => {
  try {
    let token;

    // Check for token in headers
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }
    // Check for token in cookies (for web interface)
    else if (req.cookies && req.cookies.token) {
      token = req.cookies.token;
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'Not authorized to access this route'
      });
    }

    try {
      // Verify token
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'fallback-secret');
      
      // Get user from token
      const user = await User.findById(decoded.id).select('-password');
      
      if (!user) {
        return res.status(401).json({
          success: false,
          error: 'No user found with this token'
        });
      }

      // Check if user account is active
      if (!user.isActive) {
        return res.status(401).json({
          success: false,
          error: 'User account is deactivated'
        });
      }

      // Check if user account is locked
      if (user.isLocked) {
        return res.status(401).json({
          success: false,
          error: 'User account is temporarily locked'
        });
      }

      // Add user to request object
      req.user = user;
      next();
    } catch (error) {
      logger.error('Token verification failed:', error);
      return res.status(401).json({
        success: false,
        error: 'Not authorized to access this route'
      });
    }
  } catch (error) {
    logger.error('Authentication middleware error:', error);
    return res.status(500).json({
      success: false,
      error: 'Server error during authentication'
    });
  }
};

// Grant access to specific roles
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Not authorized to access this route'
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: `User role ${req.user.role} is not authorized to access this route`
      });
    }

    next();
  };
};

// Check if user has completed KYC verification
const requireKYC = (level = 1) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required'
      });
    }

    if (req.user.kycLevel < level) {
      return res.status(403).json({
        success: false,
        error: `KYC level ${level} verification required for this action`,
        requiredKycLevel: level,
        currentKycLevel: req.user.kycLevel
      });
    }

    if (req.user.kycStatus !== 'approved') {
      return res.status(403).json({
        success: false,
        error: 'KYC verification must be approved for this action',
        kycStatus: req.user.kycStatus
      });
    }

    next();
  };
};

// Check if trading is enabled for user
const requireTradingEnabled = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required'
    });
  }

  if (!req.user.tradingEnabled) {
    return res.status(403).json({
      success: false,
      error: 'Trading is disabled for your account'
    });
  }

  next();
};

// Validate API key for programmatic access
const validateApiKey = async (req, res, next) => {
  try {
    const apiKey = req.headers['x-api-key'];
    const apiSecret = req.headers['x-api-secret'];

    if (!apiKey || !apiSecret) {
      return res.status(401).json({
        success: false,
        error: 'API key and secret required'
      });
    }

    // Find user with matching API key
    const user = await User.findOne({
      'apiKeys.key': apiKey,
      'apiKeys.isActive': true
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid API key'
      });
    }

    // Find the specific API key
    const apiKeyObj = user.apiKeys.find(key => key.key === apiKey && key.isActive);

    if (!apiKeyObj) {
      return res.status(401).json({
        success: false,
        error: 'API key not found or inactive'
      });
    }

    // Verify API secret (in production, this should be hashed)
    if (apiKeyObj.secret !== apiSecret) {
      return res.status(401).json({
        success: false,
        error: 'Invalid API secret'
      });
    }

    // Update last used timestamp
    apiKeyObj.lastUsed = new Date();
    await user.save();

    // Add user and API key info to request
    req.user = user;
    req.apiKey = apiKeyObj;
    req.isApiRequest = true;

    next();
  } catch (error) {
    logger.error('API key validation error:', error);
    return res.status(500).json({
      success: false,
      error: 'Server error during API key validation'
    });
  }
};

// Check API key permissions
const requireApiPermission = (permission) => {
  return (req, res, next) => {
    if (!req.isApiRequest || !req.apiKey) {
      return res.status(401).json({
        success: false,
        error: 'API authentication required'
      });
    }

    if (!req.apiKey.permissions.includes(permission)) {
      return res.status(403).json({
        success: false,
        error: `API key does not have '${permission}' permission`,
        requiredPermission: permission,
        availablePermissions: req.apiKey.permissions
      });
    }

    next();
  };
};

// Optional authentication - doesn't fail if no token provided
const optionalAuth = async (req, res, next) => {
  try {
    let token;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    } else if (req.cookies && req.cookies.token) {
      token = req.cookies.token;
    }

    if (token) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'fallback-secret');
        const user = await User.findById(decoded.id).select('-password');
        
        if (user && user.isActive && !user.isLocked) {
          req.user = user;
        }
      } catch (error) {
        // Token invalid, but continue without user
        logger.debug('Optional auth token invalid:', error.message);
      }
    }

    next();
  } catch (error) {
    logger.error('Optional auth middleware error:', error);
    next(); // Continue even if there's an error
  }
};

module.exports = {
  protect,
  authorize,
  requireKYC,
  requireTradingEnabled,
  validateApiKey,
  requireApiPermission,
  optionalAuth
};
