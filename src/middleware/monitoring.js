const logger = require('../utils/logger');
const { getRedisClient } = require('../config/redis');

// Performance monitoring middleware
const performanceMonitor = (req, res, next) => {
  const startTime = Date.now();
  
  // Override res.end to capture response time
  const originalEnd = res.end;
  res.end = function(...args) {
    const responseTime = Date.now() - startTime;
    
    // Log performance metrics
    logger.info('Request completed', {
      method: req.method,
      url: req.url,
      statusCode: res.statusCode,
      responseTime: `${responseTime}ms`,
      userAgent: req.get('User-Agent'),
      ip: req.ip,
      userId: req.user?.id
    });

    // Store metrics in Redis for analytics
    storeMetrics(req, res, responseTime);
    
    originalEnd.apply(this, args);
  };

  next();
};

// Store performance metrics
const storeMetrics = async (req, res, responseTime) => {
  try {
    const redis = getRedisClient();
    if (!redis) return;

    const timestamp = new Date().toISOString();
    const metrics = {
      timestamp,
      method: req.method,
      url: req.url,
      statusCode: res.statusCode,
      responseTime,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      userId: req.user?.id
    };

    // Store in Redis with TTL
    await redis.setEx(
      `metrics:${timestamp}:${Math.random().toString(36).substr(2, 9)}`,
      86400, // 24 hours TTL
      JSON.stringify(metrics)
    );

    // Update counters
    const hour = new Date().getHours();
    const date = new Date().toISOString().split('T')[0];
    
    await Promise.all([
      redis.incr(`counter:requests:${date}:${hour}`),
      redis.incr(`counter:status:${res.statusCode}:${date}:${hour}`),
      redis.incr(`counter:endpoint:${req.method}:${req.route?.path || req.url}:${date}:${hour}`)
    ]);

  } catch (error) {
    logger.error('Error storing metrics:', error);
  }
};

// Error tracking middleware
const errorTracker = (err, req, res, next) => {
  // Log error with context
  logger.error('Request error', {
    error: err.message,
    stack: err.stack,
    method: req.method,
    url: req.url,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    userId: req.user?.id,
    body: req.body,
    params: req.params,
    query: req.query
  });

  // Store error in Redis for tracking
  storeError(err, req);

  next(err);
};

// Store error information
const storeError = async (err, req) => {
  try {
    const redis = getRedisClient();
    if (!redis) return;

    const timestamp = new Date().toISOString();
    const errorData = {
      timestamp,
      message: err.message,
      stack: err.stack,
      method: req.method,
      url: req.url,
      ip: req.ip,
      userId: req.user?.id,
      statusCode: err.statusCode || 500
    };

    // Store error with TTL
    await redis.setEx(
      `error:${timestamp}:${Math.random().toString(36).substr(2, 9)}`,
      604800, // 7 days TTL
      JSON.stringify(errorData)
    );

    // Update error counters
    const hour = new Date().getHours();
    const date = new Date().toISOString().split('T')[0];
    
    await redis.incr(`counter:errors:${date}:${hour}`);

  } catch (error) {
    logger.error('Error storing error data:', error);
  }
};

// Health check middleware
const healthCheck = async (req, res, next) => {
  if (req.path === '/health') {
    try {
      const health = await getSystemHealth();
      res.status(200).json(health);
    } catch (error) {
      res.status(503).json({
        status: 'ERROR',
        timestamp: new Date().toISOString(),
        error: error.message
      });
    }
  } else {
    next();
  }
};

// Get system health status
const getSystemHealth = async () => {
  const checks = {
    database: false,
    redis: false,
    memory: false,
    disk: false
  };

  try {
    // Check database connection
    const mongoose = require('mongoose');
    checks.database = mongoose.connection.readyState === 1;
  } catch (error) {
    logger.error('Database health check failed:', error);
  }

  try {
    // Check Redis connection
    const redis = getRedisClient();
    if (redis) {
      await redis.ping();
      checks.redis = true;
    }
  } catch (error) {
    logger.error('Redis health check failed:', error);
  }

  try {
    // Check memory usage
    const memUsage = process.memoryUsage();
    const memUsagePercent = (memUsage.heapUsed / memUsage.heapTotal) * 100;
    checks.memory = memUsagePercent < 90; // Alert if memory usage > 90%
  } catch (error) {
    logger.error('Memory health check failed:', error);
  }

  // Overall status
  const allHealthy = Object.values(checks).every(check => check === true);
  
  return {
    status: allHealthy ? 'OK' : 'DEGRADED',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    checks,
    memory: process.memoryUsage(),
    version: process.env.npm_package_version || '1.0.0'
  };
};

// Rate limiting with Redis
const createRateLimiter = (windowMs, maxRequests, keyGenerator) => {
  return async (req, res, next) => {
    try {
      const redis = getRedisClient();
      if (!redis) return next(); // Skip if Redis not available

      const key = keyGenerator ? keyGenerator(req) : `rate_limit:${req.ip}`;
      const window = Math.floor(Date.now() / windowMs);
      const redisKey = `${key}:${window}`;

      const current = await redis.incr(redisKey);
      
      if (current === 1) {
        await redis.expire(redisKey, Math.ceil(windowMs / 1000));
      }

      if (current > maxRequests) {
        return res.status(429).json({
          success: false,
          error: 'Too many requests',
          retryAfter: Math.ceil(windowMs / 1000)
        });
      }

      // Add rate limit headers
      res.set({
        'X-RateLimit-Limit': maxRequests,
        'X-RateLimit-Remaining': Math.max(0, maxRequests - current),
        'X-RateLimit-Reset': new Date(Date.now() + windowMs).toISOString()
      });

      next();
    } catch (error) {
      logger.error('Rate limiting error:', error);
      next(); // Continue on error
    }
  };
};

// API usage tracking
const apiUsageTracker = (req, res, next) => {
  if (req.user) {
    trackApiUsage(req.user.id, req.method, req.route?.path || req.url);
  }
  next();
};

// Track API usage per user
const trackApiUsage = async (userId, method, endpoint) => {
  try {
    const redis = getRedisClient();
    if (!redis) return;

    const date = new Date().toISOString().split('T')[0];
    const hour = new Date().getHours();
    
    await Promise.all([
      redis.incr(`api_usage:user:${userId}:${date}`),
      redis.incr(`api_usage:user:${userId}:${date}:${hour}`),
      redis.incr(`api_usage:endpoint:${method}:${endpoint}:${date}`),
      redis.incr(`api_usage:total:${date}`)
    ]);

  } catch (error) {
    logger.error('Error tracking API usage:', error);
  }
};

// Get system metrics
const getMetrics = async (timeframe = '1h') => {
  try {
    const redis = getRedisClient();
    if (!redis) throw new Error('Redis not available');

    const now = new Date();
    const metrics = {
      requests: 0,
      errors: 0,
      responseTime: 0,
      statusCodes: {},
      endpoints: {}
    };

    // Calculate time range based on timeframe
    let hours = 1;
    if (timeframe === '24h') hours = 24;
    if (timeframe === '7d') hours = 24 * 7;

    // Aggregate metrics
    for (let i = 0; i < hours; i++) {
      const date = new Date(now.getTime() - i * 60 * 60 * 1000);
      const dateStr = date.toISOString().split('T')[0];
      const hour = date.getHours();

      const keys = await redis.keys(`counter:*:${dateStr}:${hour}`);
      
      for (const key of keys) {
        const value = parseInt(await redis.get(key)) || 0;
        
        if (key.includes('requests')) {
          metrics.requests += value;
        } else if (key.includes('errors')) {
          metrics.errors += value;
        } else if (key.includes('status')) {
          const statusCode = key.split(':')[2];
          metrics.statusCodes[statusCode] = (metrics.statusCodes[statusCode] || 0) + value;
        }
      }
    }

    return metrics;
  } catch (error) {
    logger.error('Error getting metrics:', error);
    throw error;
  }
};

module.exports = {
  performanceMonitor,
  errorTracker,
  healthCheck,
  createRateLimiter,
  apiUsageTracker,
  getMetrics,
  getSystemHealth
};
