const Redis = require('redis');
const logger = require('../utils/logger');

class CacheService {
  constructor() {
    this.client = null;
    this.isConnected = false;
    this.defaultTTL = 300; // 5 minutes default TTL
  }

  /**
   * Initialize Redis connection
   */
  async initialize() {
    try {
      this.client = Redis.createClient({
        url: process.env.REDIS_URL || 'redis://localhost:6379',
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
          return Math.min(options.attempt * 100, 3000);
        }
      });

      this.client.on('error', (err) => {
        logger.error('Redis Client Error:', err);
        this.isConnected = false;
      });

      this.client.on('connect', () => {
        logger.info('Redis client connected');
        this.isConnected = true;
      });

      this.client.on('ready', () => {
        logger.info('Redis client ready');
        this.isConnected = true;
      });

      this.client.on('end', () => {
        logger.info('Redis client disconnected');
        this.isConnected = false;
      });

      await this.client.connect();
      logger.info('Cache service initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize cache service:', error);
      this.isConnected = false;
    }
  }

  /**
   * Get value from cache
   */
  async get(key) {
    if (!this.isConnected) {
      logger.warn('Cache not available, skipping get operation');
      return null;
    }

    try {
      const value = await this.client.get(key);
      if (value) {
        logger.debug(`Cache hit for key: ${key}`);
        return JSON.parse(value);
      }
      logger.debug(`Cache miss for key: ${key}`);
      return null;
    } catch (error) {
      logger.error(`Error getting cache key ${key}:`, error);
      return null;
    }
  }

  /**
   * Set value in cache
   */
  async set(key, value, ttl = this.defaultTTL) {
    if (!this.isConnected) {
      logger.warn('Cache not available, skipping set operation');
      return false;
    }

    try {
      const serializedValue = JSON.stringify(value);
      await this.client.setEx(key, ttl, serializedValue);
      logger.debug(`Cache set for key: ${key}, TTL: ${ttl}s`);
      return true;
    } catch (error) {
      logger.error(`Error setting cache key ${key}:`, error);
      return false;
    }
  }

  /**
   * Delete key from cache
   */
  async del(key) {
    if (!this.isConnected) {
      return false;
    }

    try {
      const result = await this.client.del(key);
      logger.debug(`Cache delete for key: ${key}, result: ${result}`);
      return result > 0;
    } catch (error) {
      logger.error(`Error deleting cache key ${key}:`, error);
      return false;
    }
  }

  /**
   * Check if key exists in cache
   */
  async exists(key) {
    if (!this.isConnected) {
      return false;
    }

    try {
      const result = await this.client.exists(key);
      return result === 1;
    } catch (error) {
      logger.error(`Error checking cache key existence ${key}:`, error);
      return false;
    }
  }

  /**
   * Set multiple keys at once
   */
  async mset(keyValuePairs, ttl = this.defaultTTL) {
    if (!this.isConnected) {
      return false;
    }

    try {
      const pipeline = this.client.multi();
      
      for (const [key, value] of Object.entries(keyValuePairs)) {
        const serializedValue = JSON.stringify(value);
        pipeline.setEx(key, ttl, serializedValue);
      }
      
      await pipeline.exec();
      logger.debug(`Cache mset for ${Object.keys(keyValuePairs).length} keys`);
      return true;
    } catch (error) {
      logger.error('Error in cache mset:', error);
      return false;
    }
  }

  /**
   * Get multiple keys at once
   */
  async mget(keys) {
    if (!this.isConnected) {
      return {};
    }

    try {
      const values = await this.client.mGet(keys);
      const result = {};
      
      keys.forEach((key, index) => {
        if (values[index]) {
          try {
            result[key] = JSON.parse(values[index]);
          } catch (parseError) {
            logger.error(`Error parsing cached value for key ${key}:`, parseError);
            result[key] = null;
          }
        } else {
          result[key] = null;
        }
      });
      
      logger.debug(`Cache mget for ${keys.length} keys, ${Object.values(result).filter(v => v !== null).length} hits`);
      return result;
    } catch (error) {
      logger.error('Error in cache mget:', error);
      return {};
    }
  }

  /**
   * Increment a numeric value
   */
  async incr(key, amount = 1) {
    if (!this.isConnected) {
      return null;
    }

    try {
      const result = await this.client.incrBy(key, amount);
      logger.debug(`Cache incr for key: ${key}, amount: ${amount}, result: ${result}`);
      return result;
    } catch (error) {
      logger.error(`Error incrementing cache key ${key}:`, error);
      return null;
    }
  }

  /**
   * Set expiration for existing key
   */
  async expire(key, ttl) {
    if (!this.isConnected) {
      return false;
    }

    try {
      const result = await this.client.expire(key, ttl);
      logger.debug(`Cache expire for key: ${key}, TTL: ${ttl}s, result: ${result}`);
      return result === 1;
    } catch (error) {
      logger.error(`Error setting expiration for cache key ${key}:`, error);
      return false;
    }
  }

  /**
   * Get keys matching pattern
   */
  async keys(pattern) {
    if (!this.isConnected) {
      return [];
    }

    try {
      const keys = await this.client.keys(pattern);
      logger.debug(`Cache keys search for pattern: ${pattern}, found: ${keys.length}`);
      return keys;
    } catch (error) {
      logger.error(`Error searching cache keys with pattern ${pattern}:`, error);
      return [];
    }
  }

  /**
   * Clear all cache entries matching pattern
   */
  async clearPattern(pattern) {
    if (!this.isConnected) {
      return 0;
    }

    try {
      const keys = await this.keys(pattern);
      if (keys.length === 0) {
        return 0;
      }

      const result = await this.client.del(keys);
      logger.info(`Cache cleared ${result} keys matching pattern: ${pattern}`);
      return result;
    } catch (error) {
      logger.error(`Error clearing cache pattern ${pattern}:`, error);
      return 0;
    }
  }

  /**
   * Get cache statistics
   */
  async getStats() {
    if (!this.isConnected) {
      return null;
    }

    try {
      const info = await this.client.info('memory');
      const stats = {};
      
      info.split('\r\n').forEach(line => {
        const [key, value] = line.split(':');
        if (key && value) {
          stats[key] = value;
        }
      });

      return {
        connected: this.isConnected,
        memory: stats,
        keyspace: await this.client.info('keyspace')
      };
    } catch (error) {
      logger.error('Error getting cache stats:', error);
      return null;
    }
  }

  /**
   * Health check
   */
  async healthCheck() {
    if (!this.isConnected) {
      return { status: 'disconnected' };
    }

    try {
      const start = Date.now();
      await this.client.ping();
      const latency = Date.now() - start;
      
      return {
        status: 'connected',
        latency: `${latency}ms`,
        connected: this.isConnected
      };
    } catch (error) {
      logger.error('Cache health check failed:', error);
      return {
        status: 'error',
        error: error.message
      };
    }
  }

  /**
   * Disconnect from Redis
   */
  async disconnect() {
    if (this.client && this.isConnected) {
      try {
        await this.client.quit();
        logger.info('Cache service disconnected');
      } catch (error) {
        logger.error('Error disconnecting cache service:', error);
      }
    }
  }
}

module.exports = new CacheService();
