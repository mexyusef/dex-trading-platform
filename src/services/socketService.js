const logger = require('../utils/logger');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');

class SocketService {
  constructor(io) {
    this.io = io;
    this.connectedUsers = new Map(); // userId -> socket mapping
    this.subscribedPairs = new Map(); // socketId -> Set of trading pairs
    this.pairSubscribers = new Map(); // trading pair -> Set of socket IDs
    this.rateLimits = new Map(); // Rate limiting for WebSocket events
    this.heartbeatInterval = null;
    this.userNotifications = new Map(); // userId -> notification preferences
  }

  initialize() {
    this.io.on('connection', (socket) => {
      logger.info(`Socket connected: ${socket.id}`);

      // Handle user authentication
      socket.on('authenticate', (data) => {
        this.handleAuthentication(socket, data);
      });

      // Handle trading pair subscription
      socket.on('subscribe', (data) => {
        this.handleSubscription(socket, data);
      });

      // Handle trading pair unsubscription
      socket.on('unsubscribe', (data) => {
        this.handleUnsubscription(socket, data);
      });

      // Handle order placement via WebSocket
      socket.on('place_order', (data) => {
        this.handleOrderPlacement(socket, data);
      });

      // Handle order cancellation via WebSocket
      socket.on('cancel_order', (data) => {
        this.handleOrderCancellation(socket, data);
      });

      // Handle disconnection
      socket.on('disconnect', () => {
        this.handleDisconnection(socket);
      });

      // Send initial connection confirmation
      socket.emit('connected', {
        socketId: socket.id,
        timestamp: new Date().toISOString()
      });
    });

    logger.info('Socket service initialized');
  }

  async handleAuthentication(socket, data) {
    try {
      const { token } = data;

      if (!token) {
        socket.emit('authentication_error', {
          error: 'Authentication token required'
        });
        return;
      }

      // Verify JWT token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select('-password');

      if (!user) {
        socket.emit('authentication_error', {
          error: 'User not found'
        });
        return;
      }

      // Store user information on socket
      socket.userId = user._id.toString();
      socket.userEmail = user.email;
      socket.authenticated = true;

      // Store socket reference for user
      this.connectedUsers.set(user._id.toString(), socket);

      // Initialize rate limiting for this user
      this.rateLimits.set(socket.id, {
        lastMessage: Date.now(),
        messageCount: 0,
        windowStart: Date.now()
      });

      // Log authentication
      await ActivityLog.create({
        userId: user._id,
        action: 'websocket_connected',
        details: { socketId: socket.id },
        ipAddress: socket.handshake.address,
        userAgent: socket.handshake.headers['user-agent'],
        severity: 'low',
        category: 'authentication'
      });

      socket.emit('authenticated', {
        success: true,
        userId: user._id,
        email: user.email,
        timestamp: new Date().toISOString()
      });

      logger.info(`User ${user.email} authenticated on socket ${socket.id}`);
    } catch (error) {
      logger.error('Authentication error:', error);
      socket.emit('authentication_error', {
        error: error.name === 'JsonWebTokenError' ? 'Invalid token' : 'Authentication failed'
      });
    }
  }

  handleSubscription(socket, data) {
    try {
      const { pairs } = data;
      
      if (!Array.isArray(pairs)) {
        socket.emit('subscription_error', {
          error: 'Pairs must be an array'
        });
        return;
      }

      // Initialize subscription sets if not exists
      if (!this.subscribedPairs.has(socket.id)) {
        this.subscribedPairs.set(socket.id, new Set());
      }

      const socketPairs = this.subscribedPairs.get(socket.id);
      const newSubscriptions = [];

      pairs.forEach(pair => {
        if (!socketPairs.has(pair)) {
          socketPairs.add(pair);
          
          // Add to pair subscribers
          if (!this.pairSubscribers.has(pair)) {
            this.pairSubscribers.set(pair, new Set());
          }
          this.pairSubscribers.get(pair).add(socket.id);
          
          newSubscriptions.push(pair);
        }
      });

      socket.emit('subscribed', {
        pairs: newSubscriptions,
        timestamp: new Date().toISOString()
      });

      logger.info(`Socket ${socket.id} subscribed to pairs: ${newSubscriptions.join(', ')}`);
    } catch (error) {
      logger.error('Subscription error:', error);
      socket.emit('subscription_error', {
        error: 'Subscription failed'
      });
    }
  }

  handleUnsubscription(socket, data) {
    try {
      const { pairs } = data;
      
      if (!Array.isArray(pairs)) {
        socket.emit('unsubscription_error', {
          error: 'Pairs must be an array'
        });
        return;
      }

      const socketPairs = this.subscribedPairs.get(socket.id);
      if (!socketPairs) return;

      const unsubscribed = [];

      pairs.forEach(pair => {
        if (socketPairs.has(pair)) {
          socketPairs.delete(pair);
          
          // Remove from pair subscribers
          const pairSubs = this.pairSubscribers.get(pair);
          if (pairSubs) {
            pairSubs.delete(socket.id);
            if (pairSubs.size === 0) {
              this.pairSubscribers.delete(pair);
            }
          }
          
          unsubscribed.push(pair);
        }
      });

      socket.emit('unsubscribed', {
        pairs: unsubscribed,
        timestamp: new Date().toISOString()
      });

      logger.info(`Socket ${socket.id} unsubscribed from pairs: ${unsubscribed.join(', ')}`);
    } catch (error) {
      logger.error('Unsubscription error:', error);
      socket.emit('unsubscription_error', {
        error: 'Unsubscription failed'
      });
    }
  }

  handleOrderPlacement(socket, data) {
    // This would integrate with the trading engine
    // For now, just acknowledge receipt
    socket.emit('order_placement_received', {
      clientOrderId: data.clientOrderId,
      timestamp: new Date().toISOString()
    });
  }

  handleOrderCancellation(socket, data) {
    // This would integrate with the trading engine
    // For now, just acknowledge receipt
    socket.emit('order_cancellation_received', {
      orderId: data.orderId,
      timestamp: new Date().toISOString()
    });
  }

  handleDisconnection(socket) {
    logger.info(`Socket disconnected: ${socket.id}`);

    // Clean up user mapping
    if (socket.userId) {
      this.connectedUsers.delete(socket.userId);
    }

    // Clean up subscriptions
    const socketPairs = this.subscribedPairs.get(socket.id);
    if (socketPairs) {
      socketPairs.forEach(pair => {
        const pairSubs = this.pairSubscribers.get(pair);
        if (pairSubs) {
          pairSubs.delete(socket.id);
          if (pairSubs.size === 0) {
            this.pairSubscribers.delete(pair);
          }
        }
      });
      this.subscribedPairs.delete(socket.id);
    }
  }

  // Broadcast price update to subscribers
  broadcastPriceUpdate(pair, priceData) {
    const subscribers = this.pairSubscribers.get(pair);
    if (subscribers && subscribers.size > 0) {
      const updateData = {
        type: 'price_update',
        pair,
        data: priceData,
        timestamp: new Date().toISOString()
      };

      subscribers.forEach(socketId => {
        const socket = this.io.sockets.sockets.get(socketId);
        if (socket) {
          socket.emit('price_update', updateData);
        }
      });

      logger.debug(`Broadcasted price update for ${pair} to ${subscribers.size} subscribers`);
    }
  }

  // Broadcast order book update to subscribers
  broadcastOrderBookUpdate(pair, orderBookData) {
    const subscribers = this.pairSubscribers.get(pair);
    if (subscribers && subscribers.size > 0) {
      const updateData = {
        type: 'orderbook_update',
        pair,
        data: orderBookData,
        timestamp: new Date().toISOString()
      };

      subscribers.forEach(socketId => {
        const socket = this.io.sockets.sockets.get(socketId);
        if (socket) {
          socket.emit('orderbook_update', updateData);
        }
      });

      logger.debug(`Broadcasted order book update for ${pair} to ${subscribers.size} subscribers`);
    }
  }

  // Broadcast trade update to subscribers
  broadcastTradeUpdate(pair, tradeData) {
    const subscribers = this.pairSubscribers.get(pair);
    if (subscribers && subscribers.size > 0) {
      const updateData = {
        type: 'trade_update',
        pair,
        data: tradeData,
        timestamp: new Date().toISOString()
      };

      subscribers.forEach(socketId => {
        const socket = this.io.sockets.sockets.get(socketId);
        if (socket) {
          socket.emit('trade_update', updateData);
        }
      });

      logger.debug(`Broadcasted trade update for ${pair} to ${subscribers.size} subscribers`);
    }
  }

  // Send notification to specific user
  sendUserNotification(userId, notification) {
    const socket = this.connectedUsers.get(userId);
    if (socket) {
      socket.emit('notification', {
        ...notification,
        timestamp: new Date().toISOString()
      });

      logger.debug(`Sent notification to user ${userId}`);
    }
  }

  // Send order update to specific user
  sendOrderUpdate(userId, orderData) {
    const socket = this.connectedUsers.get(userId);
    if (socket) {
      socket.emit('order_update', {
        type: 'order_update',
        data: orderData,
        timestamp: new Date().toISOString()
      });

      logger.debug(`Sent order update to user ${userId}`);
    }
  }

  // Get connection statistics
  getStats() {
    return {
      connectedSockets: this.io.sockets.sockets.size,
      authenticatedUsers: this.connectedUsers.size,
      subscribedPairs: this.pairSubscribers.size,
      totalSubscriptions: Array.from(this.subscribedPairs.values())
        .reduce((total, pairs) => total + pairs.size, 0)
    };
  }

  // Broadcast system announcement
  broadcastAnnouncement(announcement) {
    this.io.emit('announcement', {
      ...announcement,
      timestamp: new Date().toISOString()
    });

    logger.info('Broadcasted system announcement to all connected clients');
  }

  // Rate limiting for WebSocket messages
  checkRateLimit(socket) {
    const limit = this.rateLimits.get(socket.id);
    if (!limit) return false;

    const now = Date.now();
    const windowDuration = 60000; // 1 minute window
    const maxMessages = 100; // Max 100 messages per minute

    // Reset window if needed
    if (now - limit.windowStart > windowDuration) {
      limit.windowStart = now;
      limit.messageCount = 0;
    }

    limit.messageCount++;
    limit.lastMessage = now;

    if (limit.messageCount > maxMessages) {
      socket.emit('rate_limit_exceeded', {
        error: 'Rate limit exceeded. Please slow down.',
        retryAfter: Math.ceil((limit.windowStart + windowDuration - now) / 1000)
      });
      return true;
    }

    return false;
  }

  // Enhanced subscription with authentication check
  handleEnhancedSubscription(socket, data) {
    if (!socket.authenticated) {
      socket.emit('subscription_error', {
        error: 'Authentication required for subscriptions'
      });
      return;
    }

    if (this.checkRateLimit(socket)) {
      return;
    }

    this.handleSubscription(socket, data);
  }

  // Send personalized notifications
  async sendPersonalizedNotification(userId, notification) {
    try {
      const socket = this.connectedUsers.get(userId);
      if (!socket) return;

      // Get user notification preferences
      const user = await User.findById(userId).select('preferences.notifications');
      const preferences = user?.preferences?.notifications || {};

      // Check if user wants this type of notification
      if (preferences[notification.type] === false) {
        return;
      }

      socket.emit('notification', {
        ...notification,
        timestamp: new Date().toISOString(),
        personalized: true
      });

      // Log notification
      await ActivityLog.create({
        userId,
        action: 'notification_sent',
        details: { type: notification.type, title: notification.title },
        severity: 'low',
        category: 'notification'
      });

      logger.debug(`Sent personalized notification to user ${userId}`);
    } catch (error) {
      logger.error('Error sending personalized notification:', error);
    }
  }

  // Broadcast market alerts
  broadcastMarketAlert(alert) {
    this.io.emit('market_alert', {
      type: 'market_alert',
      data: alert,
      timestamp: new Date().toISOString()
    });

    logger.info(`Broadcasted market alert: ${alert.message}`);
  }

  // Send wallet update to user
  sendWalletUpdate(userId, walletData) {
    const socket = this.connectedUsers.get(userId);
    if (socket) {
      socket.emit('wallet_update', {
        type: 'wallet_update',
        data: walletData,
        timestamp: new Date().toISOString()
      });

      logger.debug(`Sent wallet update to user ${userId}`);
    }
  }

  // Send security alert to user
  async sendSecurityAlert(userId, alert) {
    try {
      const socket = this.connectedUsers.get(userId);
      if (socket) {
        socket.emit('security_alert', {
          type: 'security_alert',
          data: alert,
          timestamp: new Date().toISOString(),
          priority: 'high'
        });

        // Log security alert
        await ActivityLog.create({
          userId,
          action: 'security_alert_sent',
          details: alert,
          severity: 'high',
          category: 'security'
        });

        logger.warn(`Sent security alert to user ${userId}: ${alert.message}`);
      }
    } catch (error) {
      logger.error('Error sending security alert:', error);
    }
  }

  // Start heartbeat to keep connections alive
  startHeartbeat() {
    this.heartbeatInterval = setInterval(() => {
      this.io.emit('heartbeat', {
        timestamp: new Date().toISOString(),
        connectedUsers: this.connectedUsers.size
      });
    }, 30000); // Every 30 seconds

    logger.info('Started WebSocket heartbeat');
  }

  // Stop heartbeat
  stopHeartbeat() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
      logger.info('Stopped WebSocket heartbeat');
    }
  }

  // Get connection statistics
  getConnectionStats() {
    return {
      connectedUsers: this.connectedUsers.size,
      totalSubscriptions: Array.from(this.subscribedPairs.values())
        .reduce((total, pairs) => total + pairs.size, 0),
      activePairs: this.pairSubscribers.size,
      rateLimitedConnections: Array.from(this.rateLimits.values())
        .filter(limit => limit.messageCount > 50).length
    };
  }

  // Cleanup on shutdown
  cleanup() {
    this.stopHeartbeat();
    this.connectedUsers.clear();
    this.subscribedPairs.clear();
    this.pairSubscribers.clear();
    this.rateLimits.clear();
    this.userNotifications.clear();
    logger.info('SocketService cleanup completed');
  }
}

module.exports = SocketService;
