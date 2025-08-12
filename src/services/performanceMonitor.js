const os = require('os');
const process = require('process');
const logger = require('../utils/logger');
const cacheService = require('./cacheService');

class PerformanceMonitor {
  constructor() {
    this.metrics = {
      requests: new Map(),
      responses: new Map(),
      errors: new Map(),
      database: new Map(),
      cache: new Map(),
      system: new Map()
    };
    
    this.intervals = {
      system: null,
      cleanup: null
    };
    
    this.thresholds = {
      responseTime: 1000, // 1 second
      memoryUsage: 0.8,   // 80% of available memory
      cpuUsage: 0.8,      // 80% CPU usage
      errorRate: 0.05     // 5% error rate
    };
    
    this.alertCallbacks = [];
  }

  /**
   * Start performance monitoring
   */
  start() {
    // Monitor system metrics every 30 seconds
    this.intervals.system = setInterval(() => {
      this.collectSystemMetrics();
    }, 30000);

    // Cleanup old metrics every 5 minutes
    this.intervals.cleanup = setInterval(() => {
      this.cleanupOldMetrics();
    }, 300000);

    // Initial system metrics collection
    this.collectSystemMetrics();
    
    logger.info('Performance monitoring started');
  }

  /**
   * Stop performance monitoring
   */
  stop() {
    if (this.intervals.system) {
      clearInterval(this.intervals.system);
      this.intervals.system = null;
    }
    
    if (this.intervals.cleanup) {
      clearInterval(this.intervals.cleanup);
      this.intervals.cleanup = null;
    }
    
    logger.info('Performance monitoring stopped');
  }

  /**
   * Middleware to track request performance
   */
  requestMiddleware() {
    return (req, res, next) => {
      const startTime = Date.now();
      const requestId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      
      req.performanceId = requestId;
      req.startTime = startTime;

      // Track request
      this.trackRequest(req);

      // Override res.end to capture response metrics
      const originalEnd = res.end;
      res.end = (...args) => {
        const endTime = Date.now();
        const responseTime = endTime - startTime;
        
        this.trackResponse(req, res, responseTime);
        
        // Check for performance alerts
        this.checkPerformanceAlerts(req, res, responseTime);
        
        return originalEnd.apply(res, args);
      };

      next();
    };
  }

  /**
   * Track incoming request
   */
  trackRequest(req) {
    const timestamp = Date.now();
    const key = this.getTimeKey(timestamp);
    
    if (!this.metrics.requests.has(key)) {
      this.metrics.requests.set(key, {
        total: 0,
        byMethod: {},
        byPath: {},
        byUserAgent: {}
      });
    }
    
    const metrics = this.metrics.requests.get(key);
    metrics.total++;
    
    // Track by method
    metrics.byMethod[req.method] = (metrics.byMethod[req.method] || 0) + 1;
    
    // Track by path (grouped)
    const pathGroup = this.groupPath(req.path);
    metrics.byPath[pathGroup] = (metrics.byPath[pathGroup] || 0) + 1;
    
    // Track by user agent (simplified)
    const userAgent = this.simplifyUserAgent(req.get('User-Agent'));
    metrics.byUserAgent[userAgent] = (metrics.byUserAgent[userAgent] || 0) + 1;
  }

  /**
   * Track response metrics
   */
  trackResponse(req, res, responseTime) {
    const timestamp = Date.now();
    const key = this.getTimeKey(timestamp);
    
    if (!this.metrics.responses.has(key)) {
      this.metrics.responses.set(key, {
        total: 0,
        byStatus: {},
        responseTimes: [],
        totalResponseTime: 0
      });
    }
    
    const metrics = this.metrics.responses.get(key);
    metrics.total++;
    metrics.totalResponseTime += responseTime;
    metrics.responseTimes.push(responseTime);
    
    // Track by status code
    const statusGroup = Math.floor(res.statusCode / 100) * 100;
    metrics.byStatus[statusGroup] = (metrics.byStatus[statusGroup] || 0) + 1;
    
    // Track errors
    if (res.statusCode >= 400) {
      this.trackError(req, res, responseTime);
    }
  }

  /**
   * Track error metrics
   */
  trackError(req, res, responseTime) {
    const timestamp = Date.now();
    const key = this.getTimeKey(timestamp);
    
    if (!this.metrics.errors.has(key)) {
      this.metrics.errors.set(key, {
        total: 0,
        byStatus: {},
        byPath: {},
        slowRequests: 0
      });
    }
    
    const metrics = this.metrics.errors.get(key);
    metrics.total++;
    
    metrics.byStatus[res.statusCode] = (metrics.byStatus[res.statusCode] || 0) + 1;
    
    const pathGroup = this.groupPath(req.path);
    metrics.byPath[pathGroup] = (metrics.byPath[pathGroup] || 0) + 1;
    
    if (responseTime > this.thresholds.responseTime) {
      metrics.slowRequests++;
    }
  }

  /**
   * Track database operation performance
   */
  trackDatabaseOperation(operation, duration, success = true) {
    const timestamp = Date.now();
    const key = this.getTimeKey(timestamp);
    
    if (!this.metrics.database.has(key)) {
      this.metrics.database.set(key, {
        operations: 0,
        totalDuration: 0,
        byOperation: {},
        errors: 0
      });
    }
    
    const metrics = this.metrics.database.get(key);
    metrics.operations++;
    metrics.totalDuration += duration;
    
    if (!metrics.byOperation[operation]) {
      metrics.byOperation[operation] = { count: 0, totalDuration: 0 };
    }
    
    metrics.byOperation[operation].count++;
    metrics.byOperation[operation].totalDuration += duration;
    
    if (!success) {
      metrics.errors++;
    }
  }

  /**
   * Track cache operation performance
   */
  trackCacheOperation(operation, hit = false, duration = 0) {
    const timestamp = Date.now();
    const key = this.getTimeKey(timestamp);
    
    if (!this.metrics.cache.has(key)) {
      this.metrics.cache.set(key, {
        operations: 0,
        hits: 0,
        misses: 0,
        totalDuration: 0,
        byOperation: {}
      });
    }
    
    const metrics = this.metrics.cache.get(key);
    metrics.operations++;
    metrics.totalDuration += duration;
    
    if (hit) {
      metrics.hits++;
    } else {
      metrics.misses++;
    }
    
    metrics.byOperation[operation] = (metrics.byOperation[operation] || 0) + 1;
  }

  /**
   * Collect system metrics
   */
  collectSystemMetrics() {
    const timestamp = Date.now();
    const key = this.getTimeKey(timestamp);
    
    const memUsage = process.memoryUsage();
    const cpuUsage = process.cpuUsage();
    const loadAvg = os.loadavg();
    
    this.metrics.system.set(key, {
      memory: {
        rss: memUsage.rss,
        heapTotal: memUsage.heapTotal,
        heapUsed: memUsage.heapUsed,
        external: memUsage.external,
        arrayBuffers: memUsage.arrayBuffers
      },
      cpu: {
        user: cpuUsage.user,
        system: cpuUsage.system
      },
      system: {
        loadAvg: loadAvg,
        uptime: os.uptime(),
        freeMem: os.freemem(),
        totalMem: os.totalmem()
      },
      process: {
        uptime: process.uptime(),
        pid: process.pid
      }
    });
  }

  /**
   * Get performance summary
   */
  getSummary(timeRange = 3600000) { // Default 1 hour
    const now = Date.now();
    const startTime = now - timeRange;
    
    const summary = {
      timeRange: {
        start: new Date(startTime).toISOString(),
        end: new Date(now).toISOString(),
        duration: timeRange
      },
      requests: this.summarizeRequests(startTime, now),
      responses: this.summarizeResponses(startTime, now),
      errors: this.summarizeErrors(startTime, now),
      database: this.summarizeDatabase(startTime, now),
      cache: this.summarizeCache(startTime, now),
      system: this.summarizeSystem(startTime, now)
    };
    
    return summary;
  }

  /**
   * Check for performance alerts
   */
  checkPerformanceAlerts(req, res, responseTime) {
    const alerts = [];
    
    // Check response time
    if (responseTime > this.thresholds.responseTime) {
      alerts.push({
        type: 'slow_response',
        message: `Slow response time: ${responseTime}ms for ${req.method} ${req.path}`,
        threshold: this.thresholds.responseTime,
        actual: responseTime
      });
    }
    
    // Check memory usage
    const memUsage = process.memoryUsage();
    const memUsagePercent = memUsage.heapUsed / memUsage.heapTotal;
    if (memUsagePercent > this.thresholds.memoryUsage) {
      alerts.push({
        type: 'high_memory',
        message: `High memory usage: ${(memUsagePercent * 100).toFixed(2)}%`,
        threshold: this.thresholds.memoryUsage,
        actual: memUsagePercent
      });
    }
    
    // Trigger alert callbacks
    if (alerts.length > 0) {
      this.triggerAlerts(alerts);
    }
  }

  /**
   * Add alert callback
   */
  onAlert(callback) {
    this.alertCallbacks.push(callback);
  }

  /**
   * Trigger alerts
   */
  triggerAlerts(alerts) {
    for (const callback of this.alertCallbacks) {
      try {
        callback(alerts);
      } catch (error) {
        logger.error('Error in alert callback:', error);
      }
    }
    
    // Log alerts
    for (const alert of alerts) {
      logger.warn(`Performance Alert: ${alert.message}`);
    }
  }

  /**
   * Helper methods
   */
  getTimeKey(timestamp) {
    // Group by 5-minute intervals
    return Math.floor(timestamp / 300000) * 300000;
  }

  groupPath(path) {
    // Group similar paths together
    return path
      .replace(/\/[0-9a-f]{24}/g, '/:id') // MongoDB ObjectIds
      .replace(/\/\d+/g, '/:id') // Numeric IDs
      .replace(/\/0x[a-fA-F0-9]{40}/g, '/:address'); // Ethereum addresses
  }

  simplifyUserAgent(userAgent) {
    if (!userAgent) return 'unknown';
    
    if (userAgent.includes('Chrome')) return 'Chrome';
    if (userAgent.includes('Firefox')) return 'Firefox';
    if (userAgent.includes('Safari')) return 'Safari';
    if (userAgent.includes('curl')) return 'curl';
    if (userAgent.includes('Postman')) return 'Postman';
    
    return 'other';
  }

  cleanupOldMetrics() {
    const cutoff = Date.now() - 3600000; // Keep 1 hour of data
    
    for (const [metricType, metricMap] of Object.entries(this.metrics)) {
      if (metricMap instanceof Map) {
        for (const [key] of metricMap) {
          if (key < cutoff) {
            metricMap.delete(key);
          }
        }
      }
    }
  }

  // Summary methods (simplified for brevity)
  summarizeRequests(startTime, endTime) {
    let total = 0;
    const byMethod = {};
    
    for (const [timestamp, metrics] of this.metrics.requests) {
      if (timestamp >= startTime && timestamp <= endTime) {
        total += metrics.total;
        for (const [method, count] of Object.entries(metrics.byMethod)) {
          byMethod[method] = (byMethod[method] || 0) + count;
        }
      }
    }
    
    return { total, byMethod };
  }

  summarizeResponses(startTime, endTime) {
    let total = 0;
    let totalResponseTime = 0;
    const byStatus = {};
    
    for (const [timestamp, metrics] of this.metrics.responses) {
      if (timestamp >= startTime && timestamp <= endTime) {
        total += metrics.total;
        totalResponseTime += metrics.totalResponseTime;
        for (const [status, count] of Object.entries(metrics.byStatus)) {
          byStatus[status] = (byStatus[status] || 0) + count;
        }
      }
    }
    
    return {
      total,
      averageResponseTime: total > 0 ? totalResponseTime / total : 0,
      byStatus
    };
  }

  summarizeErrors(startTime, endTime) {
    let total = 0;
    const byStatus = {};
    
    for (const [timestamp, metrics] of this.metrics.errors) {
      if (timestamp >= startTime && timestamp <= endTime) {
        total += metrics.total;
        for (const [status, count] of Object.entries(metrics.byStatus)) {
          byStatus[status] = (byStatus[status] || 0) + count;
        }
      }
    }
    
    return { total, byStatus };
  }

  summarizeDatabase(startTime, endTime) {
    let operations = 0;
    let totalDuration = 0;
    let errors = 0;
    
    for (const [timestamp, metrics] of this.metrics.database) {
      if (timestamp >= startTime && timestamp <= endTime) {
        operations += metrics.operations;
        totalDuration += metrics.totalDuration;
        errors += metrics.errors;
      }
    }
    
    return {
      operations,
      averageDuration: operations > 0 ? totalDuration / operations : 0,
      errors,
      errorRate: operations > 0 ? errors / operations : 0
    };
  }

  summarizeCache(startTime, endTime) {
    let operations = 0;
    let hits = 0;
    let misses = 0;
    
    for (const [timestamp, metrics] of this.metrics.cache) {
      if (timestamp >= startTime && timestamp <= endTime) {
        operations += metrics.operations;
        hits += metrics.hits;
        misses += metrics.misses;
      }
    }
    
    return {
      operations,
      hits,
      misses,
      hitRate: operations > 0 ? hits / operations : 0
    };
  }

  summarizeSystem(startTime, endTime) {
    const systemMetrics = [];
    
    for (const [timestamp, metrics] of this.metrics.system) {
      if (timestamp >= startTime && timestamp <= endTime) {
        systemMetrics.push(metrics);
      }
    }
    
    if (systemMetrics.length === 0) {
      return null;
    }
    
    const latest = systemMetrics[systemMetrics.length - 1];
    return {
      memory: latest.memory,
      cpu: latest.cpu,
      system: latest.system,
      process: latest.process
    };
  }
}

module.exports = new PerformanceMonitor();
