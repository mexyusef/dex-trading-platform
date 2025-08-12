const Order = require('../models/Order');
const Trade = require('../models/Trade');
const logger = require('../utils/logger');
const { EventEmitter } = require('events');

class AdvancedTradingEngine extends EventEmitter {
  constructor() {
    super();
    this.orderBooks = new Map(); // pair -> { bids: [], asks: [] }
    this.stopOrders = new Map(); // orderId -> order
    this.limitOrders = new Map(); // orderId -> order
    this.priceWatchers = new Map(); // pair -> current price
    this.isRunning = false;
    
    // Start price monitoring
    this.startPriceMonitoring();
  }

  /**
   * Place an advanced order (stop-loss, take-profit, trailing stop)
   */
  async placeAdvancedOrder(orderData) {
    try {
      const {
        userId,
        pair,
        side,
        type,
        quantity,
        price,
        stopPrice,
        trailingAmount,
        timeInForce = 'GTC', // Good Till Cancelled
        reduceOnly = false,
        postOnly = false
      } = orderData;

      // Validate order data
      this.validateOrderData(orderData);

      // Create order object
      const order = await Order.create({
        userId,
        pair,
        side,
        type,
        quantity,
        price,
        stopPrice,
        trailingAmount,
        timeInForce,
        reduceOnly,
        postOnly,
        status: type === 'STOP_LOSS' || type === 'TAKE_PROFIT' ? 'PENDING_TRIGGER' : 'PENDING',
        originalQuantity: quantity,
        executedQuantity: 0,
        averagePrice: 0,
        fees: 0
      });

      // Handle different order types
      switch (type) {
        case 'LIMIT':
          await this.handleLimitOrder(order);
          break;
        case 'MARKET':
          await this.handleMarketOrder(order);
          break;
        case 'STOP_LOSS':
          await this.handleStopLossOrder(order);
          break;
        case 'TAKE_PROFIT':
          await this.handleTakeProfitOrder(order);
          break;
        case 'TRAILING_STOP':
          await this.handleTrailingStopOrder(order);
          break;
        case 'OCO': // One-Cancels-Other
          await this.handleOCOOrder(order);
          break;
        default:
          throw new Error(`Unsupported order type: ${type}`);
      }

      logger.info(`Advanced order placed: ${order._id} - ${type} ${side} ${quantity} ${pair}`);
      
      // Emit order placed event
      this.emit('orderPlaced', order);
      
      return order;

    } catch (error) {
      logger.error('Error placing advanced order:', error);
      throw error;
    }
  }

  /**
   * Handle stop-loss orders
   */
  async handleStopLossOrder(order) {
    // Add to stop orders monitoring
    this.stopOrders.set(order._id.toString(), order);
    
    // Monitor price for trigger
    const currentPrice = await this.getCurrentPrice(order.pair);
    
    if (this.shouldTriggerStopOrder(order, currentPrice)) {
      await this.triggerStopOrder(order, currentPrice);
    }
  }

  /**
   * Handle take-profit orders
   */
  async handleTakeProfitOrder(order) {
    // Similar to stop-loss but opposite trigger condition
    this.stopOrders.set(order._id.toString(), order);
    
    const currentPrice = await this.getCurrentPrice(order.pair);
    
    if (this.shouldTriggerTakeProfitOrder(order, currentPrice)) {
      await this.triggerStopOrder(order, currentPrice);
    }
  }

  /**
   * Handle trailing stop orders
   */
  async handleTrailingStopOrder(order) {
    const currentPrice = await this.getCurrentPrice(order.pair);
    
    // Set initial trailing stop price
    if (order.side === 'SELL') {
      order.trailingStopPrice = currentPrice - order.trailingAmount;
    } else {
      order.trailingStopPrice = currentPrice + order.trailingAmount;
    }
    
    await order.save();
    this.stopOrders.set(order._id.toString(), order);
  }

  /**
   * Handle One-Cancels-Other orders
   */
  async handleOCOOrder(order) {
    // OCO orders have both stop and limit components
    const { stopPrice, price } = order;
    
    if (!stopPrice || !price) {
      throw new Error('OCO orders require both stop price and limit price');
    }
    
    // Create two separate orders internally
    const stopOrder = { ...order.toObject(), type: 'STOP_LOSS', price: stopPrice };
    const limitOrder = { ...order.toObject(), type: 'LIMIT' };
    
    // Link them together
    stopOrder.linkedOrderId = order._id;
    limitOrder.linkedOrderId = order._id;
    
    this.stopOrders.set(`${order._id}_stop`, stopOrder);
    this.limitOrders.set(`${order._id}_limit`, limitOrder);
  }

  /**
   * Modify existing order
   */
  async modifyOrder(orderId, modifications) {
    try {
      const order = await Order.findById(orderId);
      
      if (!order) {
        throw new Error('Order not found');
      }
      
      if (order.status !== 'PENDING' && order.status !== 'PENDING_TRIGGER') {
        throw new Error('Cannot modify order in current status');
      }
      
      // Validate modifications
      const allowedModifications = ['quantity', 'price', 'stopPrice', 'trailingAmount'];
      const invalidFields = Object.keys(modifications).filter(
        field => !allowedModifications.includes(field)
      );
      
      if (invalidFields.length > 0) {
        throw new Error(`Cannot modify fields: ${invalidFields.join(', ')}`);
      }
      
      // Apply modifications
      Object.assign(order, modifications);
      
      // Recalculate if it's a trailing stop
      if (order.type === 'TRAILING_STOP' && modifications.trailingAmount) {
        const currentPrice = await this.getCurrentPrice(order.pair);
        if (order.side === 'SELL') {
          order.trailingStopPrice = currentPrice - order.trailingAmount;
        } else {
          order.trailingStopPrice = currentPrice + order.trailingAmount;
        }
      }
      
      await order.save();
      
      // Update in memory maps
      if (this.stopOrders.has(orderId)) {
        this.stopOrders.set(orderId, order);
      }
      if (this.limitOrders.has(orderId)) {
        this.limitOrders.set(orderId, order);
      }
      
      logger.info(`Order modified: ${orderId}`);
      this.emit('orderModified', order);
      
      return order;
      
    } catch (error) {
      logger.error('Error modifying order:', error);
      throw error;
    }
  }

  /**
   * Cancel order
   */
  async cancelOrder(orderId, userId) {
    try {
      const order = await Order.findOne({ _id: orderId, userId });
      
      if (!order) {
        throw new Error('Order not found');
      }
      
      if (order.status === 'FILLED' || order.status === 'CANCELLED') {
        throw new Error('Cannot cancel order in current status');
      }
      
      // Remove from monitoring
      this.stopOrders.delete(orderId);
      this.limitOrders.delete(orderId);
      
      // Cancel linked orders for OCO
      if (order.linkedOrderId) {
        await this.cancelLinkedOrders(order.linkedOrderId);
      }
      
      // Update order status
      order.status = 'CANCELLED';
      order.cancelledAt = new Date();
      await order.save();
      
      logger.info(`Order cancelled: ${orderId}`);
      this.emit('orderCancelled', order);
      
      return order;
      
    } catch (error) {
      logger.error('Error cancelling order:', error);
      throw error;
    }
  }

  /**
   * Start price monitoring for stop orders
   */
  startPriceMonitoring() {
    if (this.isRunning) return;
    
    this.isRunning = true;
    
    // Monitor prices every second
    this.priceMonitorInterval = setInterval(async () => {
      try {
        await this.checkStopOrders();
        await this.updateTrailingStops();
      } catch (error) {
        logger.error('Error in price monitoring:', error);
      }
    }, 1000);
    
    logger.info('Advanced trading engine started');
  }

  /**
   * Stop price monitoring
   */
  stopPriceMonitoring() {
    if (this.priceMonitorInterval) {
      clearInterval(this.priceMonitorInterval);
      this.priceMonitorInterval = null;
    }
    this.isRunning = false;
    logger.info('Advanced trading engine stopped');
  }

  /**
   * Check if stop orders should be triggered
   */
  async checkStopOrders() {
    for (const [orderId, order] of this.stopOrders) {
      try {
        const currentPrice = await this.getCurrentPrice(order.pair);
        
        if (order.type === 'STOP_LOSS' && this.shouldTriggerStopOrder(order, currentPrice)) {
          await this.triggerStopOrder(order, currentPrice);
        } else if (order.type === 'TAKE_PROFIT' && this.shouldTriggerTakeProfitOrder(order, currentPrice)) {
          await this.triggerStopOrder(order, currentPrice);
        } else if (order.type === 'TRAILING_STOP' && this.shouldTriggerTrailingStop(order, currentPrice)) {
          await this.triggerStopOrder(order, currentPrice);
        }
      } catch (error) {
        logger.error(`Error checking stop order ${orderId}:`, error);
      }
    }
  }

  /**
   * Update trailing stop prices
   */
  async updateTrailingStops() {
    for (const [orderId, order] of this.stopOrders) {
      if (order.type === 'TRAILING_STOP') {
        try {
          const currentPrice = await this.getCurrentPrice(order.pair);
          let updated = false;
          
          if (order.side === 'SELL') {
            // For sell orders, trail up with the price
            const newStopPrice = currentPrice - order.trailingAmount;
            if (newStopPrice > order.trailingStopPrice) {
              order.trailingStopPrice = newStopPrice;
              updated = true;
            }
          } else {
            // For buy orders, trail down with the price
            const newStopPrice = currentPrice + order.trailingAmount;
            if (newStopPrice < order.trailingStopPrice) {
              order.trailingStopPrice = newStopPrice;
              updated = true;
            }
          }
          
          if (updated) {
            await Order.findByIdAndUpdate(orderId, { trailingStopPrice: order.trailingStopPrice });
            this.emit('trailingStopUpdated', order);
          }
        } catch (error) {
          logger.error(`Error updating trailing stop ${orderId}:`, error);
        }
      }
    }
  }

  /**
   * Helper methods
   */
  shouldTriggerStopOrder(order, currentPrice) {
    if (order.side === 'SELL') {
      return currentPrice <= order.stopPrice;
    } else {
      return currentPrice >= order.stopPrice;
    }
  }

  shouldTriggerTakeProfitOrder(order, currentPrice) {
    if (order.side === 'SELL') {
      return currentPrice >= order.stopPrice;
    } else {
      return currentPrice <= order.stopPrice;
    }
  }

  shouldTriggerTrailingStop(order, currentPrice) {
    if (order.side === 'SELL') {
      return currentPrice <= order.trailingStopPrice;
    } else {
      return currentPrice >= order.trailingStopPrice;
    }
  }

  async triggerStopOrder(order, currentPrice) {
    try {
      // Remove from stop orders
      this.stopOrders.delete(order._id.toString());
      
      // Convert to market order
      order.type = 'MARKET';
      order.status = 'PENDING';
      order.triggerPrice = currentPrice;
      order.triggeredAt = new Date();
      
      await order.save();
      
      // Execute as market order
      await this.handleMarketOrder(order);
      
      logger.info(`Stop order triggered: ${order._id} at price ${currentPrice}`);
      this.emit('stopOrderTriggered', order);
      
    } catch (error) {
      logger.error('Error triggering stop order:', error);
      throw error;
    }
  }

  async getCurrentPrice(pair) {
    // This would typically fetch from your price feed
    // For now, return a mock price
    return this.priceWatchers.get(pair) || 100;
  }

  validateOrderData(orderData) {
    const { pair, side, type, quantity } = orderData;
    
    if (!pair || !side || !type || !quantity) {
      throw new Error('Missing required order fields');
    }
    
    if (!['BUY', 'SELL'].includes(side)) {
      throw new Error('Invalid order side');
    }
    
    if (quantity <= 0) {
      throw new Error('Quantity must be positive');
    }
    
    // Add more validation as needed
  }

  // Placeholder methods for basic order handling
  async handleLimitOrder(order) {
    // Implementation for limit orders
    this.limitOrders.set(order._id.toString(), order);
  }

  async handleMarketOrder(order) {
    // Implementation for market orders
    // This would execute immediately at current market price
  }

  async cancelLinkedOrders(linkedOrderId) {
    // Cancel all orders linked to this OCO order
    for (const [key, order] of [...this.stopOrders, ...this.limitOrders]) {
      if (order.linkedOrderId && order.linkedOrderId.toString() === linkedOrderId.toString()) {
        await this.cancelOrder(key, order.userId);
      }
    }
  }
}

module.exports = new AdvancedTradingEngine();
