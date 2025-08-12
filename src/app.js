const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { createServer } = require('http');
const { Server } = require('socket.io');
require('dotenv').config();

const connectDB = require('./config/database');
const { connectRedis } = require('./config/redis');
const logger = require('./utils/logger');
const errorHandler = require('./middleware/errorHandler');
const { notFound } = require('./middleware/notFound');
const advancedSecurity = require('./middleware/advancedSecurity');
const cacheService = require('./services/cacheService');
const performanceMonitor = require('./services/performanceMonitor');
const { cacheStats, cacheManagement, warmCache } = require('./middleware/cacheMiddleware');

// Import routes
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/user');
const tradingRoutes = require('./routes/trading');
const marketRoutes = require('./routes/market');
const walletRoutes = require('./routes/wallet');

// Import services
const SocketService = require('./services/socketService');
const MarketDataService = require('./services/marketDataService');

const app = express();
const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    methods: ["GET", "POST"]
  }
});

// Connect to databases
connectDB();
connectRedis();

// Initialize cache service
cacheService.initialize().catch(error => {
  logger.error('Failed to initialize cache service:', error);
});

// Initialize performance monitoring
performanceMonitor.start();

// Set up performance alerts
performanceMonitor.onAlert((alerts) => {
  alerts.forEach(alert => {
    logger.warn(`Performance Alert: ${alert.type} - ${alert.message}`);
    // Here you could send alerts to external monitoring services
  });
});

// Enhanced security middleware
app.use(advancedSecurity.securityHeaders);
app.use(advancedSecurity.corsOptions);
app.use(advancedSecurity.ipFilter);
app.use(advancedSecurity.geoFilter);
app.use(advancedSecurity.deviceFingerprint);
app.use(advancedSecurity.validateApiSignature);
app.use(advancedSecurity.validateContent);

// Sanitization middleware
app.use(advancedSecurity.sanitizers.mongoSanitize);
app.use(advancedSecurity.sanitizers.xssClean);
app.use(advancedSecurity.sanitizers.parameterPollution);

// General rate limiting
app.use(advancedSecurity.generalRateLimit);
app.use(advancedSecurity.speedLimiter);

// Performance monitoring middleware
app.use(performanceMonitor.requestMiddleware());

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Compression middleware
app.use(compression());

// Cache management middleware
app.use(cacheStats);
app.use(cacheManagement);

// Logging middleware
app.use(morgan('combined', {
  stream: {
    write: (message) => logger.info(message.trim())
  }
}));

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development'
  });
});

// API routes with specific rate limiting
app.use('/api/v1/auth', advancedSecurity.authRateLimit, authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/trading', advancedSecurity.tradingRateLimit, advancedSecurity.suspiciousActivityDetector, tradingRoutes);
app.use('/api/v1/market', marketRoutes);
app.use('/api/v1/wallet', walletRoutes);

// API documentation
if (process.env.NODE_ENV !== 'production') {
  const swaggerUi = require('swagger-ui-express');
  const swaggerSpec = require('./config/swagger');
  
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
}

// Initialize Socket.IO service
const socketService = new SocketService(io);
socketService.initialize();

// Initialize market data service
const marketDataService = new MarketDataService(socketService);
marketDataService.start();

// Error handling middleware
app.use(notFound);
app.use(errorHandler);

// Graceful shutdown
const gracefulShutdown = async (signal) => {
  logger.info(`${signal} received, shutting down gracefully`);

  try {
    // Stop performance monitoring
    performanceMonitor.stop();

    // Disconnect cache service
    await cacheService.disconnect();

    // Close server
    server.close(() => {
      logger.info('Process terminated');
      process.exit(0);
    });

    // Force exit after 30 seconds
    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 30000);

  } catch (error) {
    logger.error('Error during graceful shutdown:', error);
    process.exit(1);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  logger.info(`🚀 DEX Trading Platform server running on port ${PORT}`);
  logger.info(`📚 API Documentation available at http://localhost:${PORT}/api-docs`);
  logger.info(`🏥 Health check available at http://localhost:${PORT}/health`);
});

module.exports = { app, server, io };
