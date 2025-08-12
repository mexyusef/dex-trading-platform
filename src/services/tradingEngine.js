const Order = require('../models/Order');
const Trade = require('../models/Trade');
const logger = require('../utils/logger');
const { getRedisClient } = require('../config/redis');

class TradingEngine {
  constructor() {
    this.orderBooks = new Map(); // In-memory order books for each trading pair
    this.redis = null;
    this.isProcessing = new Map(); // Prevent concurrent processing for same pair
  }

  async initialize() {
    try {
      this.redis = getRedisClient();
      await this.loadOrderBooks();
      logger.info('Trading engine initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize trading engine:', error);
      throw error;
    }
  }

  // Load existing open orders into memory
  async loadOrderBooks() {
    try {
      const openOrders = await Order.find({
        status: { $in: ['open', 'partially_filled'] }
      }).sort({ createdAt: 1 });

      for (const order of openOrders) {
        const pair = `${order.baseToken.symbol}/${order.quoteToken.symbol}`;
        this.addOrderToBook(pair, order);
      }

      logger.info(`Loaded ${openOrders.length} open orders into order books`);
    } catch (error) {
      logger.error('Error loading order books:', error);
      throw error;
    }
  }

  // Get or create order book for a trading pair
  getOrderBook(pair) {
    if (!this.orderBooks.has(pair)) {
      this.orderBooks.set(pair, {
        bids: [], // Buy orders (highest price first)
        asks: []  // Sell orders (lowest price first)
      });
    }
    return this.orderBooks.get(pair);
  }

  // Add order to the appropriate order book
  addOrderToBook(pair, order) {
    const orderBook = this.getOrderBook(pair);
    const orderData = {
      orderId: order.orderId,
      userId: order.user.toString(),
      price: parseFloat(order.price),
      quantity: parseFloat(order.quantity),
      filledQuantity: parseFloat(order.filledQuantity || 0),
      timestamp: order.createdAt,
      type: order.type
    };

    if (order.side === 'buy') {
      // Insert buy order in descending price order (highest first)
      const insertIndex = orderBook.bids.findIndex(bid => bid.price < orderData.price);
      if (insertIndex === -1) {
        orderBook.bids.push(orderData);
      } else {
        orderBook.bids.splice(insertIndex, 0, orderData);
      }
    } else {
      // Insert sell order in ascending price order (lowest first)
      const insertIndex = orderBook.asks.findIndex(ask => ask.price > orderData.price);
      if (insertIndex === -1) {
        orderBook.asks.push(orderData);
      } else {
        orderBook.asks.splice(insertIndex, 0, orderData);
      }
    }
  }

  // Remove order from order book
  removeOrderFromBook(pair, orderId) {
    const orderBook = this.getOrderBook(pair);
    
    orderBook.bids = orderBook.bids.filter(order => order.orderId !== orderId);
    orderBook.asks = orderBook.asks.filter(order => order.orderId !== orderId);
  }

  // Process a new order
  async processOrder(orderData) {
    const pair = `${orderData.baseToken.symbol}/${orderData.quoteToken.symbol}`;
    
    // Prevent concurrent processing for the same pair
    if (this.isProcessing.get(pair)) {
      throw new Error('Order processing already in progress for this pair');
    }

    this.isProcessing.set(pair, true);

    try {
      // Create order in database
      const order = await Order.create(orderData);
      
      if (order.type === 'market') {
        await this.executeMarketOrder(order);
      } else if (order.type === 'limit') {
        await this.executeLimitOrder(order);
      }

      return order;
    } catch (error) {
      logger.error('Error processing order:', error);
      throw error;
    } finally {
      this.isProcessing.set(pair, false);
    }
  }

  // Execute market order
  async executeMarketOrder(order) {
    const pair = `${order.baseToken.symbol}/${order.quoteToken.symbol}`;
    const orderBook = this.getOrderBook(pair);
    
    let remainingQuantity = parseFloat(order.quantity);
    let totalFilled = 0;
    let totalValue = 0;
    const fills = [];

    // Get opposite side orders
    const oppositeOrders = order.side === 'buy' ? orderBook.asks : orderBook.bids;

    for (const bookOrder of oppositeOrders) {
      if (remainingQuantity <= 0) break;

      const availableQuantity = bookOrder.quantity - bookOrder.filledQuantity;
      if (availableQuantity <= 0) continue;

      const fillQuantity = Math.min(remainingQuantity, availableQuantity);
      const fillPrice = bookOrder.price;
      const fillValue = fillQuantity * fillPrice;

      // Create trade record
      const trade = await this.createTrade(order, bookOrder, fillQuantity, fillPrice);
      
      // Update order fills
      fills.push({
        quantity: fillQuantity.toString(),
        price: fillPrice.toString(),
        fee: this.calculateFee(fillValue, order.side === 'buy' ? order.takerFee : order.makerFee),
        timestamp: new Date(),
        counterpartyOrderId: bookOrder.orderId
      });

      totalFilled += fillQuantity;
      totalValue += fillValue;
      remainingQuantity -= fillQuantity;

      // Update counterparty order
      await this.updateOrderFill(bookOrder.orderId, fillQuantity);
      bookOrder.filledQuantity += fillQuantity;

      // Remove fully filled orders from book
      if (bookOrder.filledQuantity >= bookOrder.quantity) {
        this.removeOrderFromBook(pair, bookOrder.orderId);
      }
    }

    // Update order status
    const averagePrice = totalFilled > 0 ? totalValue / totalFilled : 0;
    const status = remainingQuantity <= 0 ? 'filled' : 'partially_filled';

    await Order.findByIdAndUpdate(order._id, {
      filledQuantity: totalFilled.toString(),
      averagePrice: averagePrice.toString(),
      status,
      fills,
      feesPaid: this.calculateFee(totalValue, order.side === 'buy' ? order.takerFee : order.makerFee)
    });

    logger.info(`Market order ${order.orderId} executed: ${totalFilled}/${order.quantity} filled at avg price ${averagePrice}`);
  }

  // Execute limit order
  async executeLimitOrder(order) {
    const pair = `${order.baseToken.symbol}/${order.quoteToken.symbol}`;
    const orderBook = this.getOrderBook(pair);
    
    let remainingQuantity = parseFloat(order.quantity);
    let totalFilled = 0;
    let totalValue = 0;
    const fills = [];

    // Get opposite side orders that can be matched
    const oppositeOrders = order.side === 'buy' ? orderBook.asks : orderBook.bids;
    const orderPrice = parseFloat(order.price);

    for (const bookOrder of oppositeOrders) {
      if (remainingQuantity <= 0) break;

      // Check if prices can match
      const canMatch = order.side === 'buy' 
        ? bookOrder.price <= orderPrice 
        : bookOrder.price >= orderPrice;

      if (!canMatch) break;

      const availableQuantity = bookOrder.quantity - bookOrder.filledQuantity;
      if (availableQuantity <= 0) continue;

      const fillQuantity = Math.min(remainingQuantity, availableQuantity);
      const fillPrice = bookOrder.price; // Use maker's price
      const fillValue = fillQuantity * fillPrice;

      // Create trade record
      const trade = await this.createTrade(order, bookOrder, fillQuantity, fillPrice);
      
      // Update order fills
      fills.push({
        quantity: fillQuantity.toString(),
        price: fillPrice.toString(),
        fee: this.calculateFee(fillValue, order.makerFee),
        timestamp: new Date(),
        counterpartyOrderId: bookOrder.orderId
      });

      totalFilled += fillQuantity;
      totalValue += fillValue;
      remainingQuantity -= fillQuantity;

      // Update counterparty order
      await this.updateOrderFill(bookOrder.orderId, fillQuantity);
      bookOrder.filledQuantity += fillQuantity;

      // Remove fully filled orders from book
      if (bookOrder.filledQuantity >= bookOrder.quantity) {
        this.removeOrderFromBook(pair, bookOrder.orderId);
      }
    }

    // Update order status
    const averagePrice = totalFilled > 0 ? totalValue / totalFilled : 0;
    let status;
    
    if (remainingQuantity <= 0) {
      status = 'filled';
    } else if (totalFilled > 0) {
      status = 'partially_filled';
      // Add remaining quantity to order book
      this.addOrderToBook(pair, order);
    } else {
      status = 'open';
      // Add full order to order book
      this.addOrderToBook(pair, order);
    }

    await Order.findByIdAndUpdate(order._id, {
      filledQuantity: totalFilled.toString(),
      averagePrice: averagePrice.toString(),
      status,
      fills,
      feesPaid: this.calculateFee(totalValue, order.makerFee)
    });

    logger.info(`Limit order ${order.orderId} processed: ${totalFilled}/${order.quantity} filled, status: ${status}`);
  }

  // Create trade record
  async createTrade(takerOrder, makerOrder, quantity, price) {
    const trade = await Trade.create({
      baseToken: takerOrder.baseToken,
      quoteToken: takerOrder.quoteToken,
      price: price.toString(),
      quantity: quantity.toString(),
      makerOrder: {
        orderId: makerOrder.orderId,
        user: makerOrder.userId,
        side: takerOrder.side === 'buy' ? 'sell' : 'buy'
      },
      takerOrder: {
        orderId: takerOrder.orderId,
        user: takerOrder.user,
        side: takerOrder.side
      },
      makerFee: {
        amount: this.calculateFee(quantity * price, takerOrder.makerFee),
        token: takerOrder.quoteToken.symbol
      },
      takerFee: {
        amount: this.calculateFee(quantity * price, takerOrder.takerFee),
        token: takerOrder.quoteToken.symbol
      },
      network: takerOrder.network,
      txHash: `0x${Math.random().toString(16).substr(2, 64)}`, // Placeholder
      blockNumber: Math.floor(Math.random() * 1000000),
      status: 'confirmed'
    });

    return trade;
  }

  // Update order fill
  async updateOrderFill(orderId, fillQuantity) {
    const order = await Order.findOne({ orderId });
    if (order) {
      const newFilledQuantity = parseFloat(order.filledQuantity || 0) + fillQuantity;
      const status = newFilledQuantity >= parseFloat(order.quantity) ? 'filled' : 'partially_filled';
      
      await Order.findByIdAndUpdate(order._id, {
        filledQuantity: newFilledQuantity.toString(),
        status
      });
    }
  }

  // Calculate trading fee
  calculateFee(value, feeRate) {
    return (value * parseFloat(feeRate)).toString();
  }

  // Cancel order
  async cancelOrder(orderId, userId) {
    const order = await Order.findOne({ orderId, user: userId });
    
    if (!order) {
      throw new Error('Order not found');
    }

    if (!order.canBeCancelled()) {
      throw new Error('Order cannot be cancelled');
    }

    // Remove from order book
    const pair = `${order.baseToken.symbol}/${order.quoteToken.symbol}`;
    this.removeOrderFromBook(pair, orderId);

    // Update order status
    await Order.findByIdAndUpdate(order._id, {
      status: 'cancelled',
      cancellationReason: 'user_cancelled'
    });

    logger.info(`Order ${orderId} cancelled by user ${userId}`);
    return order;
  }

  // Get order book data for a trading pair
  getOrderBookData(pair, depth = 20) {
    const orderBook = this.getOrderBook(pair);

    return {
      bids: orderBook.bids.slice(0, depth).map(order => ({
        price: order.price.toString(),
        quantity: (order.quantity - order.filledQuantity).toString(),
        total: (order.price * (order.quantity - order.filledQuantity)).toString()
      })),
      asks: orderBook.asks.slice(0, depth).map(order => ({
        price: order.price.toString(),
        quantity: (order.quantity - order.filledQuantity).toString(),
        total: (order.price * (order.quantity - order.filledQuantity)).toString()
      }))
    };
  }

  // Get market statistics for a trading pair
  async getMarketStats(pair, timeframe = '24h') {
    try {
      const [baseSymbol, quoteSymbol] = pair.split('/');
      const stats = await Trade.calculateVolume(baseSymbol, quoteSymbol, timeframe);

      if (stats.length === 0) {
        return {
          volume: '0',
          tradeCount: 0,
          high: '0',
          low: '0',
          lastPrice: '0',
          priceChange: '0',
          priceChangePercent: '0'
        };
      }

      const marketStats = stats[0];

      // Get latest trade for last price
      const latestTrade = await Trade.findOne({
        'baseToken.symbol': baseSymbol,
        'quoteToken.symbol': quoteSymbol,
        status: 'confirmed'
      }).sort({ executedAt: -1 });

      const lastPrice = latestTrade ? latestTrade.price : '0';

      return {
        volume: marketStats.totalVolume.toString(),
        tradeCount: marketStats.tradeCount,
        high: marketStats.maxPrice.toString(),
        low: marketStats.minPrice.toString(),
        lastPrice,
        avgPrice: marketStats.avgPrice.toString()
      };
    } catch (error) {
      logger.error('Error getting market stats:', error);
      throw error;
    }
  }
}

module.exports = TradingEngine;
