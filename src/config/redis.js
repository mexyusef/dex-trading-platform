const redis = require('redis');

let logger;
try {
  logger = require('../utils/logger');
} catch (error) {
  // Fallback to console if logger is not available
  logger = console;
}

let redisClient;

const connectRedis = async () => {
  try {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    
    redisClient = redis.createClient({
      url: redisUrl,
      retry_strategy: (options) => {
        if (options.error && options.error.code === 'ECONNREFUSED') {
          logger.error('Redis server connection refused');
          return new Error('Redis server connection refused');
        }
        if (options.total_retry_time > 1000 * 60 * 60) {
          logger.error('Redis retry time exhausted');
          return new Error('Retry time exhausted');
        }
        if (options.attempt > 10) {
          logger.error('Redis max retry attempts reached');
          return undefined;
        }
        // Reconnect after
        return Math.min(options.attempt * 100, 3000);
      }
    });

    redisClient.on('error', (err) => {
      logger.error('Redis Client Error:', err);
    });

    redisClient.on('connect', () => {
      logger.info('✅ Redis Client Connected');
    });

    redisClient.on('ready', () => {
      logger.info('✅ Redis Client Ready');
    });

    redisClient.on('end', () => {
      logger.warn('Redis Client Connection Ended');
    });

    await redisClient.connect();

  } catch (error) {
    logger.error('Redis connection failed:', error);
    // Don't exit process for Redis connection failure
    // The app can still function without Redis caching
  }
};

const getRedisClient = () => {
  return redisClient;
};

const closeRedisConnection = async () => {
  if (redisClient) {
    await redisClient.quit();
    logger.info('Redis connection closed');
  }
};

// Graceful shutdown
process.on('SIGINT', closeRedisConnection);
process.on('SIGTERM', closeRedisConnection);

module.exports = {
  connectRedis,
  getRedisClient,
  closeRedisConnection
};

// Export default function for backward compatibility
module.exports.default = connectRedis;
