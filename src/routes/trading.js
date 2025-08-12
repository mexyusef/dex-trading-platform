const express = require('express');
const {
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
} = require('../controllers/tradingController');

const { protect, requireKYC, requireTradingEnabled, optionalAuth } = require('../middleware/auth');
const {
  validateOrderCreation,
  validateTradingPair,
  validateOrderId,
  validatePagination,
  validateDateRange
} = require('../middleware/validation');

const router = express.Router();

/**
 * @swagger
 * components:
 *   schemas:
 *     Order:
 *       type: object
 *       required:
 *         - baseToken
 *         - quoteToken
 *         - side
 *         - type
 *         - quantity
 *         - network
 *       properties:
 *         baseToken:
 *           type: object
 *           properties:
 *             symbol:
 *               type: string
 *             address:
 *               type: string
 *             decimals:
 *               type: number
 *         quoteToken:
 *           type: object
 *           properties:
 *             symbol:
 *               type: string
 *             address:
 *               type: string
 *             decimals:
 *               type: number
 *         side:
 *           type: string
 *           enum: [buy, sell]
 *         type:
 *           type: string
 *           enum: [market, limit, stop_loss, stop_limit]
 *         quantity:
 *           type: string
 *         price:
 *           type: string
 *         stopPrice:
 *           type: string
 *         timeInForce:
 *           type: string
 *           enum: [GTC, IOC, FOK]
 *         network:
 *           type: string
 *           enum: [ethereum, bsc, polygon]
 *     OrderResponse:
 *       type: object
 *       properties:
 *         orderId:
 *           type: string
 *         pair:
 *           type: string
 *         side:
 *           type: string
 *         type:
 *           type: string
 *         quantity:
 *           type: string
 *         price:
 *           type: string
 *         status:
 *           type: string
 *         filledQuantity:
 *           type: string
 *         createdAt:
 *           type: string
 *           format: date-time
 */

/**
 * @swagger
 * /api/v1/trading/orders:
 *   post:
 *     summary: Place a new order
 *     tags: [Trading]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/Order'
 *     responses:
 *       201:
 *         description: Order placed successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 order:
 *                   $ref: '#/components/schemas/OrderResponse'
 *       400:
 *         description: Validation error
 *       401:
 *         description: Not authenticated
 *       403:
 *         description: Trading disabled or insufficient KYC
 *       500:
 *         description: Server error
 */
router.post('/orders', 
  protect, 
  requireKYC(1), 
  requireTradingEnabled, 
  validateOrderCreation, 
  placeOrder
);

/**
 * @swagger
 * /api/v1/trading/orders:
 *   get:
 *     summary: Get user's orders
 *     tags: [Trading]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [pending, open, partially_filled, filled, cancelled, rejected, expired]
 *         description: Filter by order status
 *       - in: query
 *         name: pair
 *         schema:
 *           type: string
 *         description: Trading pair (e.g., ETH/USDT)
 *       - in: query
 *         name: side
 *         schema:
 *           type: string
 *           enum: [buy, sell]
 *         description: Order side
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *           enum: [market, limit, stop_loss, stop_limit]
 *         description: Order type
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           minimum: 1
 *         description: Page number
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *         description: Number of items per page
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start date for filtering
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End date for filtering
 *     responses:
 *       200:
 *         description: Orders retrieved successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.get('/orders', 
  protect, 
  validatePagination, 
  validateDateRange, 
  getUserOrders
);

/**
 * @swagger
 * /api/v1/trading/orders/{orderId}:
 *   get:
 *     summary: Get specific order
 *     tags: [Trading]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *         description: Order ID
 *     responses:
 *       200:
 *         description: Order retrieved successfully
 *       401:
 *         description: Not authenticated
 *       404:
 *         description: Order not found
 *       500:
 *         description: Server error
 */
router.get('/orders/:orderId', 
  protect, 
  validateOrderId, 
  getOrder
);

/**
 * @swagger
 * /api/v1/trading/orders/{orderId}:
 *   delete:
 *     summary: Cancel order
 *     tags: [Trading]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *         description: Order ID
 *     responses:
 *       200:
 *         description: Order cancelled successfully
 *       400:
 *         description: Order cannot be cancelled
 *       401:
 *         description: Not authenticated
 *       404:
 *         description: Order not found
 *       500:
 *         description: Server error
 */
router.delete('/orders/:orderId', 
  protect, 
  validateOrderId, 
  cancelOrder
);

/**
 * @swagger
 * /api/v1/trading/orderbook/{baseSymbol}/{quoteSymbol}:
 *   get:
 *     summary: Get order book for trading pair
 *     tags: [Market Data]
 *     parameters:
 *       - in: path
 *         name: baseSymbol
 *         required: true
 *         schema:
 *           type: string
 *         description: Base token symbol
 *       - in: path
 *         name: quoteSymbol
 *         required: true
 *         schema:
 *           type: string
 *         description: Quote token symbol
 *       - in: query
 *         name: depth
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *           default: 20
 *         description: Order book depth
 *     responses:
 *       200:
 *         description: Order book retrieved successfully
 *       500:
 *         description: Server error
 */
router.get('/orderbook/:baseSymbol/:quoteSymbol', 
  optionalAuth, 
  validateTradingPair, 
  getOrderBook
);

/**
 * @swagger
 * /api/v1/trading/trades:
 *   get:
 *     summary: Get user's trade history
 *     tags: [Trading]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: pair
 *         schema:
 *           type: string
 *         description: Trading pair (e.g., ETH/USDT)
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           minimum: 1
 *         description: Page number
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *         description: Number of items per page
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Start date for filtering
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           format: date-time
 *         description: End date for filtering
 *     responses:
 *       200:
 *         description: Trade history retrieved successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.get('/trades', 
  protect, 
  validatePagination, 
  validateDateRange, 
  getUserTrades
);

/**
 * @swagger
 * /api/v1/trading/stats/{baseSymbol}/{quoteSymbol}:
 *   get:
 *     summary: Get market statistics for trading pair
 *     tags: [Market Data]
 *     parameters:
 *       - in: path
 *         name: baseSymbol
 *         required: true
 *         schema:
 *           type: string
 *         description: Base token symbol
 *       - in: path
 *         name: quoteSymbol
 *         required: true
 *         schema:
 *           type: string
 *         description: Quote token symbol
 *       - in: query
 *         name: timeframe
 *         schema:
 *           type: string
 *           enum: [1h, 24h, 7d]
 *           default: 24h
 *         description: Statistics timeframe
 *     responses:
 *       200:
 *         description: Market statistics retrieved successfully
 *       500:
 *         description: Server error
 */
router.get('/stats/:baseSymbol/:quoteSymbol',
  optionalAuth,
  validateTradingPair,
  getMarketStats
);

/**
 * @swagger
 * /api/v1/trading/advanced-orders:
 *   post:
 *     summary: Place an advanced order
 *     tags: [Trading]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - pair
 *               - side
 *               - type
 *               - quantity
 *             properties:
 *               pair:
 *                 type: string
 *                 example: "ETH/USDT"
 *               side:
 *                 type: string
 *                 enum: [BUY, SELL]
 *               type:
 *                 type: string
 *                 enum: [STOP_LOSS, TAKE_PROFIT, TRAILING_STOP, OCO]
 *               quantity:
 *                 type: string
 *                 example: "1.5"
 *               price:
 *                 type: string
 *                 example: "2000.00"
 *               stopPrice:
 *                 type: string
 *                 example: "1950.00"
 *               trailingAmount:
 *                 type: string
 *                 example: "50.00"
 *               timeInForce:
 *                 type: string
 *                 enum: [GTC, IOC, FOK]
 *                 default: GTC
 *               reduceOnly:
 *                 type: boolean
 *                 default: false
 *               postOnly:
 *                 type: boolean
 *                 default: false
 *     responses:
 *       201:
 *         description: Advanced order placed successfully
 *       400:
 *         description: Invalid order parameters
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Server error
 */
router.post('/advanced-orders',
  protect,
  requireKYC,
  requireTradingEnabled,
  placeAdvancedOrder
);

/**
 * @swagger
 * /api/v1/trading/orders/{orderId}:
 *   put:
 *     summary: Modify an existing order
 *     tags: [Trading]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *         description: Order ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               quantity:
 *                 type: string
 *                 example: "2.0"
 *               price:
 *                 type: string
 *                 example: "2100.00"
 *               stopPrice:
 *                 type: string
 *                 example: "2050.00"
 *               trailingAmount:
 *                 type: string
 *                 example: "75.00"
 *     responses:
 *       200:
 *         description: Order modified successfully
 *       400:
 *         description: Invalid modification parameters
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Order not found
 *       500:
 *         description: Server error
 */
router.put('/orders/:orderId',
  protect,
  requireKYC,
  requireTradingEnabled,
  validateOrderId,
  modifyOrder
);

/**
 * @swagger
 * /api/v1/trading/order-types:
 *   get:
 *     summary: Get available order types and their requirements
 *     tags: [Trading]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Order types retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: object
 *                   properties:
 *                     orderTypes:
 *                       type: object
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Server error
 */
router.get('/order-types',
  protect,
  getOrderTypes
);

module.exports = router;
