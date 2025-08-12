const express = require('express');
const { optionalAuth } = require('../middleware/auth');
const { validateTradingPair, validatePagination } = require('../middleware/validation');
const marketController = require('../controllers/marketController');

const router = express.Router();

/**
 * @swagger
 * /api/v1/market/tickers:
 *   get:
 *     summary: Get market tickers for all trading pairs
 *     tags: [Market Data]
 *     responses:
 *       200:
 *         description: Market tickers retrieved successfully
 *       500:
 *         description: Server error
 */
router.get('/tickers', optionalAuth, marketController.getTickers);

/**
 * @swagger
 * /api/v1/market/candles/{baseSymbol}/{quoteSymbol}:
 *   get:
 *     summary: Get candlestick data for trading pair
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
 *         name: interval
 *         schema:
 *           type: string
 *           enum: [1m, 5m, 15m, 1h, 4h, 1d]
 *           default: 1h
 *         description: Candlestick interval
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 1000
 *           default: 100
 *         description: Number of candles to return
 *     responses:
 *       200:
 *         description: Candlestick data retrieved successfully
 *       500:
 *         description: Server error
 */
router.get('/candles/:baseSymbol/:quoteSymbol', 
  optionalAuth, 
  validateTradingPair, 
  marketController.getCandles
);

/**
 * @swagger
 * /api/v1/market/trades/{baseSymbol}/{quoteSymbol}:
 *   get:
 *     summary: Get recent trades for trading pair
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
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *           default: 50
 *         description: Number of trades to return
 *     responses:
 *       200:
 *         description: Recent trades retrieved successfully
 *       500:
 *         description: Server error
 */
router.get('/trades/:baseSymbol/:quoteSymbol', 
  optionalAuth, 
  validateTradingPair, 
  validatePagination,
  marketController.getRecentTrades
);

/**
 * @swagger
 * /api/v1/market/tokens:
 *   get:
 *     summary: Get list of supported tokens
 *     tags: [Market Data]
 *     parameters:
 *       - in: query
 *         name: network
 *         schema:
 *           type: string
 *           enum: [ethereum, bsc, polygon]
 *         description: Filter by network
 *     responses:
 *       200:
 *         description: Supported tokens retrieved successfully
 *       500:
 *         description: Server error
 */
router.get('/tokens', optionalAuth, marketController.getSupportedTokens);

module.exports = router;
