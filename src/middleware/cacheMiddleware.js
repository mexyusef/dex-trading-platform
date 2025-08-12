const cacheService = require('../services/cacheService');
const logger = require('../utils/logger');

/**
 * Cache middleware for API responses
 */
const cacheMiddleware = (options = {}) => {
  const {
    ttl = 300, // 5 minutes default
    keyGenerator = null,
    condition = null,
    skipCache = false
  } = options;

  return async (req, res, next) => {
    if (skipCache) {
      return next();
    }

    // Generate cache key
    let cacheKey;
    if (keyGenerator && typeof keyGenerator === 'function') {
      cacheKey = keyGenerator(req);
    } else {
      cacheKey = `api:${req.method}:${req.originalUrl}:${JSON.stringify(req.query)}`;
    }

    // Check condition if provided
    if (condition && typeof condition === 'function') {
      if (!condition(req)) {
        return next();
      }
    }

    try {
      // Try to get from cache
      const cachedData = await cacheService.get(cacheKey);
      
      if (cachedData) {
        logger.debug(`Cache hit for key: ${cacheKey}`);
        return res.json({
          ...cachedData,
          cached: true,
          cacheTimestamp: new Date().toISOString()
        });
      }

      // Cache miss - continue to route handler
      logger.debug(`Cache miss for key: ${cacheKey}`);

      // Override res.json to cache the response
      const originalJson = res.json;
      res.json = function(data) {
        // Only cache successful responses
        if (res.statusCode === 200 && data.success !== false) {
          cacheService.set(cacheKey, data, ttl).catch(error => {
            logger.error('Error caching response:', error);
          });
        }
        
        // Call original json method
        return originalJson.call(this, data);
      };

      next();
    } catch (error) {
      logger.error('Cache middleware error:', error);
      next();
    }
  };
};

/**
 * Cache middleware for market data (high frequency updates)
 */
const marketDataCache = cacheMiddleware({
  ttl: 30, // 30 seconds for market data
  keyGenerator: (req) => {
    const { baseSymbol, quoteSymbol } = req.params;
    const { interval, limit } = req.query;
    return `market:${req.path}:${baseSymbol}:${quoteSymbol}:${interval}:${limit}`;
  },
  condition: (req) => req.method === 'GET'
});

/**
 * Cache middleware for user data (longer TTL)
 */
const userDataCache = cacheMiddleware({
  ttl: 600, // 10 minutes for user data
  keyGenerator: (req) => {
    const userId = req.user ? req.user._id : 'anonymous';
    return `user:${userId}:${req.path}:${JSON.stringify(req.query)}`;
  },
  condition: (req) => req.method === 'GET' && req.user
});

/**
 * Cache middleware for static data (very long TTL)
 */
const staticDataCache = cacheMiddleware({
  ttl: 3600, // 1 hour for static data
  keyGenerator: (req) => `static:${req.path}:${JSON.stringify(req.query)}`,
  condition: (req) => req.method === 'GET'
});

/**
 * Cache invalidation middleware
 */
const invalidateCache = (patterns = []) => {
  return async (req, res, next) => {
    // Store original methods
    const originalJson = res.json;
    const originalSend = res.send;

    // Override response methods to invalidate cache after successful operations
    const invalidatePatterns = async () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        for (const pattern of patterns) {
          try {
            let resolvedPattern;
            if (typeof pattern === 'function') {
              resolvedPattern = pattern(req);
            } else {
              resolvedPattern = pattern;
            }
            
            const deletedCount = await cacheService.clearPattern(resolvedPattern);
            if (deletedCount > 0) {
              logger.debug(`Invalidated ${deletedCount} cache entries for pattern: ${resolvedPattern}`);
            }
          } catch (error) {
            logger.error(`Error invalidating cache pattern ${pattern}:`, error);
          }
        }
      }
    };

    res.json = function(data) {
      invalidatePatterns();
      return originalJson.call(this, data);
    };

    res.send = function(data) {
      invalidatePatterns();
      return originalSend.call(this, data);
    };

    next();
  };
};

/**
 * Cache warming middleware - preload frequently accessed data
 */
const warmCache = async () => {
  try {
    logger.info('Starting cache warming...');

    // Warm market data cache
    const marketPairs = ['ETH/USDT', 'BTC/USDT', 'BNB/USDT'];
    const intervals = ['1h', '4h', '1d'];

    for (const pair of marketPairs) {
      for (const interval of intervals) {
        const cacheKey = `market:candles:${pair}:${interval}:100`;
        const exists = await cacheService.exists(cacheKey);
        
        if (!exists) {
          // This would typically fetch from your data source
          const mockData = {
            success: true,
            data: {
              pair,
              interval,
              candles: []
            }
          };
          
          await cacheService.set(cacheKey, mockData, 300);
        }
      }
    }

    // Warm static data cache
    const staticEndpoints = [
      'market:tokens',
      'trading:order-types',
      'market:supported-networks'
    ];

    for (const endpoint of staticEndpoints) {
      const exists = await cacheService.exists(endpoint);
      if (!exists) {
        // Preload with empty structure
        await cacheService.set(endpoint, { warmed: true }, 3600);
      }
    }

    logger.info('Cache warming completed');
  } catch (error) {
    logger.error('Error during cache warming:', error);
  }
};

/**
 * Cache statistics middleware
 */
const cacheStats = async (req, res, next) => {
  if (req.path === '/api/v1/admin/cache/stats') {
    try {
      const stats = await cacheService.getStats();
      const health = await cacheService.healthCheck();
      
      return res.json({
        success: true,
        data: {
          health,
          stats,
          timestamp: new Date().toISOString()
        }
      });
    } catch (error) {
      logger.error('Error getting cache stats:', error);
      return res.status(500).json({
        success: false,
        error: 'Failed to get cache statistics'
      });
    }
  }
  next();
};

/**
 * Cache management middleware for admin operations
 */
const cacheManagement = async (req, res, next) => {
  if (req.path.startsWith('/api/v1/admin/cache/')) {
    const action = req.path.split('/').pop();
    
    try {
      switch (action) {
        case 'clear':
          const { pattern } = req.body;
          const deletedCount = await cacheService.clearPattern(pattern || '*');
          return res.json({
            success: true,
            message: `Cleared ${deletedCount} cache entries`,
            data: { deletedCount }
          });

        case 'warm':
          await warmCache();
          return res.json({
            success: true,
            message: 'Cache warming initiated'
          });

        case 'health':
          const health = await cacheService.healthCheck();
          return res.json({
            success: true,
            data: health
          });

        default:
          return res.status(404).json({
            success: false,
            error: 'Cache management action not found'
          });
      }
    } catch (error) {
      logger.error(`Error in cache management action ${action}:`, error);
      return res.status(500).json({
        success: false,
        error: `Failed to execute cache action: ${action}`
      });
    }
  }
  next();
};

/**
 * Request-specific cache utilities
 */
const cacheUtils = {
  // Generate user-specific cache key
  userKey: (userId, suffix) => `user:${userId}:${suffix}`,
  
  // Generate market-specific cache key
  marketKey: (pair, suffix) => `market:${pair}:${suffix}`,
  
  // Generate trading-specific cache key
  tradingKey: (userId, suffix) => `trading:${userId}:${suffix}`,
  
  // Cache with automatic expiration based on data type
  smartCache: async (key, data, type = 'default') => {
    const ttlMap = {
      market: 30,      // 30 seconds for market data
      user: 600,       // 10 minutes for user data
      static: 3600,    // 1 hour for static data
      trading: 300,    // 5 minutes for trading data
      default: 300     // 5 minutes default
    };
    
    const ttl = ttlMap[type] || ttlMap.default;
    return await cacheService.set(key, data, ttl);
  }
};

module.exports = {
  cacheMiddleware,
  marketDataCache,
  userDataCache,
  staticDataCache,
  invalidateCache,
  warmCache,
  cacheStats,
  cacheManagement,
  cacheUtils
};
