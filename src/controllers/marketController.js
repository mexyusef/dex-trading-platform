const Trade = require('../models/Trade');
const Order = require('../models/Order');
const logger = require('../utils/logger');
const axios = require('axios');

// @desc    Get market tickers for all trading pairs
// @route   GET /api/v1/market/tickers
// @access  Public
const getTickers = async (req, res) => {
  try {
    // Get 24h statistics for all trading pairs
    const pipeline = [
      {
        $match: {
          createdAt: {
            $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) // Last 24 hours
          }
        }
      },
      {
        $group: {
          _id: '$pair',
          volume: { $sum: { $multiply: ['$quantity', '$price'] } },
          high: { $max: '$price' },
          low: { $min: '$price' },
          count: { $sum: 1 },
          lastPrice: { $last: '$price' },
          firstPrice: { $first: '$price' }
        }
      },
      {
        $project: {
          pair: '$_id',
          volume: 1,
          high: 1,
          low: 1,
          count: 1,
          lastPrice: 1,
          priceChange: { $subtract: ['$lastPrice', '$firstPrice'] },
          priceChangePercent: {
            $multiply: [
              { $divide: [{ $subtract: ['$lastPrice', '$firstPrice'] }, '$firstPrice'] },
              100
            ]
          }
        }
      }
    ];

    const tickers = await Trade.aggregate(pipeline);

    res.status(200).json({
      success: true,
      data: {
        tickers: tickers.map(ticker => ({
          symbol: ticker.pair,
          price: ticker.lastPrice?.toString() || '0',
          priceChange: ticker.priceChange?.toString() || '0',
          priceChangePercent: ticker.priceChangePercent?.toFixed(2) || '0.00',
          volume: ticker.volume?.toString() || '0',
          high: ticker.high?.toString() || '0',
          low: ticker.low?.toString() || '0',
          count: ticker.count || 0
        }))
      }
    });

  } catch (error) {
    logger.error('Error getting market tickers:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve market tickers'
    });
  }
};

// @desc    Get candlestick data for trading pair
// @route   GET /api/v1/market/candles/:baseSymbol/:quoteSymbol
// @access  Public
const getCandles = async (req, res) => {
  try {
    const { baseSymbol, quoteSymbol } = req.params;
    const { interval = '1h', limit = 100 } = req.query;

    const pair = `${baseSymbol.toUpperCase()}/${quoteSymbol.toUpperCase()}`;
    
    // Convert interval to milliseconds
    const intervalMs = {
      '1m': 60 * 1000,
      '5m': 5 * 60 * 1000,
      '15m': 15 * 60 * 1000,
      '1h': 60 * 60 * 1000,
      '4h': 4 * 60 * 60 * 1000,
      '1d': 24 * 60 * 60 * 1000
    };

    const intervalDuration = intervalMs[interval] || intervalMs['1h'];
    const limitNum = Math.min(parseInt(limit), 1000);

    // Aggregate trades into candlestick data
    const pipeline = [
      {
        $match: {
          pair: pair,
          createdAt: {
            $gte: new Date(Date.now() - limitNum * intervalDuration)
          }
        }
      },
      {
        $group: {
          _id: {
            $toDate: {
              $subtract: [
                { $toLong: '$createdAt' },
                { $mod: [{ $toLong: '$createdAt' }, intervalDuration] }
              ]
            }
          },
          open: { $first: '$price' },
          high: { $max: '$price' },
          low: { $min: '$price' },
          close: { $last: '$price' },
          volume: { $sum: { $multiply: ['$quantity', '$price'] } },
          trades: { $sum: 1 }
        }
      },
      {
        $sort: { _id: 1 }
      },
      {
        $limit: limitNum
      }
    ];

    const candles = await Trade.aggregate(pipeline);

    res.status(200).json({
      success: true,
      data: {
        pair,
        interval,
        candles: candles.map(candle => ({
          timestamp: candle._id.getTime(),
          open: candle.open?.toString() || '0',
          high: candle.high?.toString() || '0',
          low: candle.low?.toString() || '0',
          close: candle.close?.toString() || '0',
          volume: candle.volume?.toString() || '0',
          trades: candle.trades || 0
        }))
      }
    });

  } catch (error) {
    logger.error('Error getting candlestick data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve candlestick data'
    });
  }
};

// @desc    Get recent trades for trading pair
// @route   GET /api/v1/market/trades/:baseSymbol/:quoteSymbol
// @access  Public
const getRecentTrades = async (req, res) => {
  try {
    const { baseSymbol, quoteSymbol } = req.params;
    const { limit = 50 } = req.query;

    const pair = `${baseSymbol.toUpperCase()}/${quoteSymbol.toUpperCase()}`;
    const limitNum = Math.min(parseInt(limit), 100);

    const trades = await Trade.find({ pair })
      .sort({ createdAt: -1 })
      .limit(limitNum)
      .select('tradeId price quantity side createdAt');

    res.status(200).json({
      success: true,
      data: {
        pair,
        trades: trades.map(trade => ({
          id: trade.tradeId,
          price: trade.price.toString(),
          quantity: trade.quantity.toString(),
          side: trade.side,
          timestamp: trade.createdAt.getTime()
        }))
      }
    });

  } catch (error) {
    logger.error('Error getting recent trades:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve recent trades'
    });
  }
};

// @desc    Get list of supported tokens
// @route   GET /api/v1/market/tokens
// @access  Public
const getSupportedTokens = async (req, res) => {
  try {
    const { network } = req.query;

    // This would typically come from a database or configuration
    // For now, return a static list of supported tokens
    const supportedTokens = [
      {
        symbol: 'ETH',
        name: 'Ethereum',
        address: '0x0000000000000000000000000000000000000000',
        decimals: 18,
        networks: ['ethereum', 'bsc', 'polygon'],
        logoUrl: 'https://cryptologos.cc/logos/ethereum-eth-logo.png'
      },
      {
        symbol: 'USDT',
        name: 'Tether USD',
        address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
        decimals: 6,
        networks: ['ethereum', 'bsc', 'polygon'],
        logoUrl: 'https://cryptologos.cc/logos/tether-usdt-logo.png'
      },
      {
        symbol: 'USDC',
        name: 'USD Coin',
        address: '0xA0b86a33E6441b8e776f89d2b5B977c737C0b8e8',
        decimals: 6,
        networks: ['ethereum', 'bsc', 'polygon'],
        logoUrl: 'https://cryptologos.cc/logos/usd-coin-usdc-logo.png'
      },
      {
        symbol: 'BTC',
        name: 'Bitcoin',
        address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
        decimals: 8,
        networks: ['ethereum', 'bsc'],
        logoUrl: 'https://cryptologos.cc/logos/bitcoin-btc-logo.png'
      }
    ];

    let filteredTokens = supportedTokens;
    
    if (network) {
      filteredTokens = supportedTokens.filter(token => 
        token.networks.includes(network.toLowerCase())
      );
    }

    res.status(200).json({
      success: true,
      data: {
        tokens: filteredTokens,
        count: filteredTokens.length
      }
    });

  } catch (error) {
    logger.error('Error getting supported tokens:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve supported tokens'
    });
  }
};

module.exports = {
  getTickers,
  getCandles,
  getRecentTrades,
  getSupportedTokens
};
