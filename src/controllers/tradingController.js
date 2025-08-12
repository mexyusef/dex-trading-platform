const Order = require('../models/Order');
const Trade = require('../models/Trade');
const TradingEngine = require('../services/tradingEngine');
const advancedTradingEngine = require('../services/advancedTradingEngine');
const logger = require('../utils/logger');

// Initialize trading engine
const tradingEngine = new TradingEngine();
tradingEngine.initialize().catch(error => {
  logger.error('Failed to initialize trading engine:', error);
});

// @desc    Place a new order
// @route   POST /api/v1/trading/orders
// @access  Private
const placeOrder = async (req, res) => {
  try {
    const {
      baseToken,
      quoteToken,
      side,
      type,
      quantity,
      price,
      stopPrice,
      timeInForce,
      network
    } = req.body;

    // Validate user can trade
    if (!req.user.tradingEnabled) {
      return res.status(403).json({
        success: false,
        error: 'Trading is disabled for your account'
      });
    }

    // Create order data
    const orderData = {
      user: req.user._id,
      baseToken: {
        symbol: baseToken.symbol.toUpperCase(),
        address: baseToken.address,
        decimals: baseToken.decimals || 18
      },
      quoteToken: {
        symbol: quoteToken.symbol.toUpperCase(),
        address: quoteToken.address,
        decimals: quoteToken.decimals || 18
      },
      side,
      type,
      quantity: quantity.toString(),
      price: price ? price.toString() : undefined,
      stopPrice: stopPrice ? stopPrice.toString() : undefined,
      timeInForce: timeInForce || 'GTC',
      network,
      source: req.isApiRequest ? 'api' : 'web',
      clientOrderId: req.body.clientOrderId
    };

    // Process order through trading engine
    const order = await tradingEngine.processOrder(orderData);

    logger.info(`Order placed: ${order.orderId} by user ${req.user.email}`);

    res.status(201).json({
      success: true,
      message: 'Order placed successfully',
      order: {
        orderId: order.orderId,
        pair: order.pair,
        side: order.side,
        type: order.type,
        quantity: order.quantity,
        price: order.price,
        status: order.status,
        filledQuantity: order.filledQuantity,
        remainingQuantity: order.remainingQuantity,
        createdAt: order.createdAt
      }
    });

  } catch (error) {
    logger.error('Error placing order:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to place order'
    });
  }
};

// @desc    Get user's orders
// @route   GET /api/v1/trading/orders
// @access  Private
const getUserOrders = async (req, res) => {
  try {
    const {
      status,
      pair,
      side,
      type,
      page = 1,
      limit = 50,
      startDate,
      endDate
    } = req.query;

    // Build query
    const query = { user: req.user._id };

    if (status) {
      if (Array.isArray(status)) {
        query.status = { $in: status };
      } else {
        query.status = status;
      }
    }

    if (pair) {
      const [base, quote] = pair.split('/');
      query['baseToken.symbol'] = base.toUpperCase();
      query['quoteToken.symbol'] = quote.toUpperCase();
    }

    if (side) query.side = side;
    if (type) query.type = type;

    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    // Execute query with pagination
    const skip = (page - 1) * limit;
    const orders = await Order.find(query)
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip(skip)
      .lean();

    // Get total count for pagination
    const total = await Order.countDocuments(query);

    res.status(200).json({
      success: true,
      data: {
        orders: orders.map(order => ({
          orderId: order.orderId,
          pair: `${order.baseToken.symbol}/${order.quoteToken.symbol}`,
          side: order.side,
          type: order.type,
          quantity: order.quantity,
          price: order.price,
          status: order.status,
          filledQuantity: order.filledQuantity,
          averagePrice: order.averagePrice,
          createdAt: order.createdAt,
          updatedAt: order.updatedAt
        })),
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          pages: Math.ceil(total / limit)
        }
      }
    });

  } catch (error) {
    logger.error('Error getting user orders:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve orders'
    });
  }
};

// @desc    Get specific order
// @route   GET /api/v1/trading/orders/:orderId
// @access  Private
const getOrder = async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await Order.findOne({
      orderId,
      user: req.user._id
    }).lean();

    if (!order) {
      return res.status(404).json({
        success: false,
        error: 'Order not found'
      });
    }

    res.status(200).json({
      success: true,
      order: {
        orderId: order.orderId,
        pair: `${order.baseToken.symbol}/${order.quoteToken.symbol}`,
        side: order.side,
        type: order.type,
        quantity: order.quantity,
        price: order.price,
        stopPrice: order.stopPrice,
        status: order.status,
        filledQuantity: order.filledQuantity,
        averagePrice: order.averagePrice,
        timeInForce: order.timeInForce,
        fills: order.fills,
        feesPaid: order.feesPaid,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt
      }
    });

  } catch (error) {
    logger.error('Error getting order:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve order'
    });
  }
};

// @desc    Cancel order
// @route   DELETE /api/v1/trading/orders/:orderId
// @access  Private
const cancelOrder = async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await tradingEngine.cancelOrder(orderId, req.user._id);

    logger.info(`Order cancelled: ${orderId} by user ${req.user.email}`);

    res.status(200).json({
      success: true,
      message: 'Order cancelled successfully',
      order: {
        orderId: order.orderId,
        status: order.status,
        cancellationReason: order.cancellationReason
      }
    });

  } catch (error) {
    logger.error('Error cancelling order:', error);
    res.status(400).json({
      success: false,
      error: error.message || 'Failed to cancel order'
    });
  }
};

// @desc    Get order book for a trading pair
// @route   GET /api/v1/trading/orderbook/:baseSymbol/:quoteSymbol
// @access  Public
const getOrderBook = async (req, res) => {
  try {
    const { baseSymbol, quoteSymbol } = req.params;
    const { depth = 20 } = req.query;

    const pair = `${baseSymbol.toUpperCase()}/${quoteSymbol.toUpperCase()}`;
    const orderBook = tradingEngine.getOrderBookData(pair, parseInt(depth));

    res.status(200).json({
      success: true,
      data: {
        pair,
        bids: orderBook.bids,
        asks: orderBook.asks,
        timestamp: new Date().toISOString()
      }
    });

  } catch (error) {
    logger.error('Error getting order book:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve order book'
    });
  }
};

// @desc    Get trade history for user
// @route   GET /api/v1/trading/trades
// @access  Private
const getUserTrades = async (req, res) => {
  try {
    const {
      pair,
      startDate,
      endDate,
      page = 1,
      limit = 50
    } = req.query;

    const options = {
      pair,
      startDate,
      endDate,
      limit: parseInt(limit),
      skip: (page - 1) * limit
    };

    const trades = await Trade.getUserTradeHistory(req.user._id, options);

    // Get total count for pagination
    const countQuery = {
      $or: [
        { 'makerOrder.user': req.user._id },
        { 'takerOrder.user': req.user._id }
      ]
    };

    if (pair) {
      const [base, quote] = pair.split('/');
      countQuery['baseToken.symbol'] = base.toUpperCase();
      countQuery['quoteToken.symbol'] = quote.toUpperCase();
    }

    if (startDate || endDate) {
      countQuery.executedAt = {};
      if (startDate) countQuery.executedAt.$gte = new Date(startDate);
      if (endDate) countQuery.executedAt.$lte = new Date(endDate);
    }

    const total = await Trade.countDocuments(countQuery);

    res.status(200).json({
      success: true,
      data: {
        trades: trades.map(trade => ({
          tradeId: trade.tradeId,
          pair: trade.pair,
          side: trade.makerOrder.user.toString() === req.user._id.toString() 
            ? trade.makerOrder.side 
            : trade.takerOrder.side,
          quantity: trade.quantity,
          price: trade.price,
          totalValue: trade.totalValue,
          fee: trade.makerOrder.user.toString() === req.user._id.toString()
            ? trade.makerFee.amount
            : trade.takerFee.amount,
          executedAt: trade.executedAt
        })),
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          pages: Math.ceil(total / limit)
        }
      }
    });

  } catch (error) {
    logger.error('Error getting user trades:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve trades'
    });
  }
};

// @desc    Get market statistics
// @route   GET /api/v1/trading/stats/:baseSymbol/:quoteSymbol
// @access  Public
const getMarketStats = async (req, res) => {
  try {
    const { baseSymbol, quoteSymbol } = req.params;
    const { timeframe = '24h' } = req.query;

    const pair = `${baseSymbol.toUpperCase()}/${quoteSymbol.toUpperCase()}`;
    const stats = await tradingEngine.getMarketStats(pair, timeframe);

    res.status(200).json({
      success: true,
      data: {
        pair,
        timeframe,
        ...stats,
        timestamp: new Date().toISOString()
      }
    });

  } catch (error) {
    logger.error('Error getting market stats:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve market statistics'
    });
  }
};

// @desc    Place an advanced order (stop-loss, take-profit, trailing stop, OCO)
// @route   POST /api/v1/trading/advanced-orders
// @access  Private
const placeAdvancedOrder = async (req, res) => {
  try {
    const {
      pair,
      side,
      type,
      quantity,
      price,
      stopPrice,
      trailingAmount,
      timeInForce,
      reduceOnly,
      postOnly
    } = req.body;

    // Validate advanced order type
    const validAdvancedTypes = ['STOP_LOSS', 'TAKE_PROFIT', 'TRAILING_STOP', 'OCO'];
    if (!validAdvancedTypes.includes(type.toUpperCase())) {
      return res.status(400).json({
        success: false,
        error: 'Invalid advanced order type'
      });
    }

    // Validate required fields based on order type
    if (type.toUpperCase() === 'TRAILING_STOP' && !trailingAmount) {
      return res.status(400).json({
        success: false,
        error: 'Trailing amount is required for trailing stop orders'
      });
    }

    if ((type.toUpperCase() === 'STOP_LOSS' || type.toUpperCase() === 'TAKE_PROFIT') && !stopPrice) {
      return res.status(400).json({
        success: false,
        error: 'Stop price is required for stop-loss and take-profit orders'
      });
    }

    if (type.toUpperCase() === 'OCO' && (!stopPrice || !price)) {
      return res.status(400).json({
        success: false,
        error: 'Both stop price and limit price are required for OCO orders'
      });
    }

    const orderData = {
      userId: req.user._id,
      pair,
      side: side.toUpperCase(),
      type: type.toUpperCase(),
      quantity,
      price,
      stopPrice,
      trailingAmount,
      timeInForce: timeInForce || 'GTC',
      reduceOnly: reduceOnly || false,
      postOnly: postOnly || false
    };

    const order = await advancedTradingEngine.placeAdvancedOrder(orderData);

    logger.info(`Advanced order placed: ${order._id} by user ${req.user.email}`);

    res.status(201).json({
      success: true,
      message: 'Advanced order placed successfully',
      data: { order }
    });

  } catch (error) {
    logger.error('Error placing advanced order:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to place advanced order'
    });
  }
};

// @desc    Modify an existing order
// @route   PUT /api/v1/trading/orders/:orderId
// @access  Private
const modifyOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const modifications = req.body;

    // Verify order belongs to user
    const existingOrder = await Order.findOne({ _id: orderId, user: req.user._id });
    if (!existingOrder) {
      return res.status(404).json({
        success: false,
        error: 'Order not found'
      });
    }

    const modifiedOrder = await advancedTradingEngine.modifyOrder(orderId, modifications);

    logger.info(`Order modified: ${orderId} by user ${req.user.email}`);

    res.status(200).json({
      success: true,
      message: 'Order modified successfully',
      data: { order: modifiedOrder }
    });

  } catch (error) {
    logger.error('Error modifying order:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to modify order'
    });
  }
};

// @desc    Get advanced order types and their requirements
// @route   GET /api/v1/trading/order-types
// @access  Private
const getOrderTypes = async (req, res) => {
  try {
    const orderTypes = {
      MARKET: {
        description: 'Execute immediately at current market price',
        requiredFields: ['pair', 'side', 'quantity'],
        optionalFields: []
      },
      LIMIT: {
        description: 'Execute only at specified price or better',
        requiredFields: ['pair', 'side', 'quantity', 'price'],
        optionalFields: ['timeInForce', 'postOnly']
      },
      STOP_LOSS: {
        description: 'Trigger market order when price reaches stop price',
        requiredFields: ['pair', 'side', 'quantity', 'stopPrice'],
        optionalFields: ['timeInForce']
      },
      TAKE_PROFIT: {
        description: 'Trigger market order when price reaches profit target',
        requiredFields: ['pair', 'side', 'quantity', 'stopPrice'],
        optionalFields: ['timeInForce']
      },
      TRAILING_STOP: {
        description: 'Stop order that trails the market price by specified amount',
        requiredFields: ['pair', 'side', 'quantity', 'trailingAmount'],
        optionalFields: ['timeInForce']
      },
      OCO: {
        description: 'One-Cancels-Other: combines limit and stop orders',
        requiredFields: ['pair', 'side', 'quantity', 'price', 'stopPrice'],
        optionalFields: ['timeInForce']
      }
    };

    res.status(200).json({
      success: true,
      data: { orderTypes }
    });

  } catch (error) {
    logger.error('Error getting order types:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve order types'
    });
  }
};

module.exports = {
  placeOrder,
  getUserOrders,
  getOrder,
  cancelOrder,
  getOrderBook,
  getUserTrades,
  getMarketStats,
  placeAdvancedOrder,
  modifyOrder,
  getOrderTypes
};
