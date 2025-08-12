const Trade = require('../models/Trade');
const Order = require('../models/Order');
const logger = require('../utils/logger');
const { getRedisClient } = require('../config/redis');

class MarketDataService {
  constructor(socketService) {
    this.socketService = socketService;
    this.redis = null;
    this.priceCache = new Map();
    this.tickerCache = new Map();
    this.intervals = new Map();
    this.isRunning = false;
  }

  async start() {
    try {
      this.redis = getRedisClient();
      this.isRunning = true;

      // Start periodic updates
      this.startPriceUpdates();
      this.startOrderBookUpdates();
      this.startTickerUpdates();

      logger.info('Market data service started');
    } catch (error) {
      logger.error('Failed to start market data service:', error);
      throw error;
    }
  }

  stop() {
    this.isRunning = false;
    
    // Clear all intervals
    this.intervals.forEach(interval => clearInterval(interval));
    this.intervals.clear();

    logger.info('Market data service stopped');
  }

  startPriceUpdates() {
    // Update prices every 5 seconds
    const interval = setInterval(async () => {
      if (!this.isRunning) return;

      try {
        await this.updatePrices();
      } catch (error) {
        logger.error('Error updating prices:', error);
      }
    }, 5000);

    this.intervals.set('prices', interval);
  }

  startOrderBookUpdates() {
    // Update order books every 2 seconds
    const interval = setInterval(async () => {
      if (!this.isRunning) return;

      try {
        await this.updateOrderBooks();
      } catch (error) {
        logger.error('Error updating order books:', error);
      }
    }, 2000);

    this.intervals.set('orderbooks', interval);
  }

  startTickerUpdates() {
    // Update tickers every 10 seconds
    const interval = setInterval(async () => {
      if (!this.isRunning) return;

      try {
        await this.updateTickers();
      } catch (error) {
        logger.error('Error updating tickers:', error);
      }
    }, 10000);

    this.intervals.set('tickers', interval);
  }

  async updatePrices() {
    try {
      // Get all active trading pairs
      const activePairs = await this.getActiveTradingPairs();

      for (const pair of activePairs) {
        const priceData = await this.calculatePriceData(pair);
        
        // Cache the price data
        this.priceCache.set(pair, priceData);

        // Store in Redis for persistence
        if (this.redis) {
          await this.redis.setEx(
            `price:${pair}`,
            300, // 5 minutes TTL
            JSON.stringify(priceData)
          );
        }

        // Broadcast to subscribers
        this.socketService.broadcastPriceUpdate(pair, priceData);
      }
    } catch (error) {
      logger.error('Error in updatePrices:', error);
    }
  }

  async updateOrderBooks() {
    try {
      // Get all active trading pairs
      const activePairs = await this.getActiveTradingPairs();

      for (const pair of activePairs) {
        const orderBookData = await this.getOrderBookData(pair);
        
        // Store in Redis for persistence
        if (this.redis) {
          await this.redis.setEx(
            `orderbook:${pair}`,
            60, // 1 minute TTL
            JSON.stringify(orderBookData)
          );
        }

        // Broadcast to subscribers
        this.socketService.broadcastOrderBookUpdate(pair, orderBookData);
      }
    } catch (error) {
      logger.error('Error in updateOrderBooks:', error);
    }
  }

  async updateTickers() {
    try {
      // Get all active trading pairs
      const activePairs = await this.getActiveTradingPairs();

      for (const pair of activePairs) {
        const tickerData = await this.calculateTickerData(pair);
        
        // Cache the ticker data
        this.tickerCache.set(pair, tickerData);

        // Store in Redis for persistence
        if (this.redis) {
          await this.redis.setEx(
            `ticker:${pair}`,
            300, // 5 minutes TTL
            JSON.stringify(tickerData)
          );
        }
      }

      // Broadcast all tickers
      const allTickers = Array.from(this.tickerCache.entries()).map(([pair, data]) => ({
        pair,
        ...data
      }));

      this.socketService.io.emit('tickers_update', {
        type: 'tickers_update',
        data: allTickers,
        timestamp: new Date().toISOString()
      });

    } catch (error) {
      logger.error('Error in updateTickers:', error);
    }
  }

  async getActiveTradingPairs() {
    try {
      // Get unique trading pairs from recent orders or trades
      const recentTrades = await Trade.aggregate([
        {
          $match: {
            executedAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } // Last 24 hours
          }
        },
        {
          $group: {
            _id: {
              baseSymbol: '$baseToken.symbol',
              quoteSymbol: '$quoteToken.symbol'
            }
          }
        },
        {
          $project: {
            pair: { $concat: ['$_id.baseSymbol', '/', '$_id.quoteSymbol'] }
          }
        }
      ]);

      const pairs = recentTrades.map(item => item.pair);
      
      // Add some default pairs if no recent activity
      if (pairs.length === 0) {
        pairs.push('ETH/USDT', 'BTC/USDT', 'BNB/USDT');
      }

      return pairs;
    } catch (error) {
      logger.error('Error getting active trading pairs:', error);
      return ['ETH/USDT', 'BTC/USDT', 'BNB/USDT']; // Fallback
    }
  }

  async calculatePriceData(pair) {
    try {
      const [baseSymbol, quoteSymbol] = pair.split('/');

      // Get latest trade for current price
      const latestTrade = await Trade.findOne({
        'baseToken.symbol': baseSymbol,
        'quoteToken.symbol': quoteSymbol,
        status: 'confirmed'
      }).sort({ executedAt: -1 });

      const currentPrice = latestTrade ? parseFloat(latestTrade.price) : 0;

      // Get 24h statistics
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const stats = await Trade.aggregate([
        {
          $match: {
            'baseToken.symbol': baseSymbol,
            'quoteToken.symbol': quoteSymbol,
            executedAt: { $gte: oneDayAgo },
            status: 'confirmed'
          }
        },
        {
          $group: {
            _id: null,
            volume: {
              $sum: {
                $multiply: [
                  { $toDouble: '$price' },
                  { $toDouble: '$quantity' }
                ]
              }
            },
            high: { $max: { $toDouble: '$price' } },
            low: { $min: { $toDouble: '$price' } },
            count: { $sum: 1 },
            firstPrice: { $first: { $toDouble: '$price' } },
            lastPrice: { $last: { $toDouble: '$price' } }
          }
        }
      ]);

      const stat = stats[0] || {
        volume: 0,
        high: currentPrice,
        low: currentPrice,
        count: 0,
        firstPrice: currentPrice,
        lastPrice: currentPrice
      };

      // Calculate price change
      const priceChange = currentPrice - stat.firstPrice;
      const priceChangePercent = stat.firstPrice > 0 
        ? ((priceChange / stat.firstPrice) * 100) 
        : 0;

      return {
        price: currentPrice.toString(),
        priceChange: priceChange.toString(),
        priceChangePercent: priceChangePercent.toFixed(2),
        high24h: stat.high.toString(),
        low24h: stat.low.toString(),
        volume24h: stat.volume.toString(),
        tradeCount24h: stat.count,
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      logger.error(`Error calculating price data for ${pair}:`, error);
      return {
        price: '0',
        priceChange: '0',
        priceChangePercent: '0',
        high24h: '0',
        low24h: '0',
        volume24h: '0',
        tradeCount24h: 0,
        timestamp: new Date().toISOString()
      };
    }
  }

  async getOrderBookData(pair) {
    try {
      const [baseSymbol, quoteSymbol] = pair.split('/');

      // Get open orders for this pair
      const orders = await Order.find({
        'baseToken.symbol': baseSymbol,
        'quoteToken.symbol': quoteSymbol,
        status: { $in: ['open', 'partially_filled'] }
      }).sort({ price: 1 });

      const bids = [];
      const asks = [];

      orders.forEach(order => {
        const price = parseFloat(order.price);
        const remainingQuantity = parseFloat(order.quantity) - parseFloat(order.filledQuantity || 0);
        
        if (remainingQuantity <= 0) return;

        const orderData = {
          price: price.toString(),
          quantity: remainingQuantity.toString(),
          total: (price * remainingQuantity).toString()
        };

        if (order.side === 'buy') {
          bids.push(orderData);
        } else {
          asks.push(orderData);
        }
      });

      // Sort bids by price descending (highest first)
      bids.sort((a, b) => parseFloat(b.price) - parseFloat(a.price));
      
      // Sort asks by price ascending (lowest first)
      asks.sort((a, b) => parseFloat(a.price) - parseFloat(b.price));

      return {
        bids: bids.slice(0, 20), // Top 20 bids
        asks: asks.slice(0, 20), // Top 20 asks
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      logger.error(`Error getting order book data for ${pair}:`, error);
      return {
        bids: [],
        asks: [],
        timestamp: new Date().toISOString()
      };
    }
  }

  async calculateTickerData(pair) {
    try {
      const priceData = await this.calculatePriceData(pair);
      const orderBookData = await this.getOrderBookData(pair);

      // Calculate spread
      const bestBid = orderBookData.bids[0]?.price || '0';
      const bestAsk = orderBookData.asks[0]?.price || '0';
      const spread = parseFloat(bestAsk) - parseFloat(bestBid);
      const spreadPercent = parseFloat(bestBid) > 0 
        ? ((spread / parseFloat(bestBid)) * 100) 
        : 0;

      return {
        ...priceData,
        bestBid,
        bestAsk,
        spread: spread.toString(),
        spreadPercent: spreadPercent.toFixed(4)
      };
    } catch (error) {
      logger.error(`Error calculating ticker data for ${pair}:`, error);
      return {
        price: '0',
        priceChange: '0',
        priceChangePercent: '0',
        high24h: '0',
        low24h: '0',
        volume24h: '0',
        tradeCount24h: 0,
        bestBid: '0',
        bestAsk: '0',
        spread: '0',
        spreadPercent: '0',
        timestamp: new Date().toISOString()
      };
    }
  }

  // Handle new trade event
  async onNewTrade(trade) {
    try {
      const pair = `${trade.baseToken.symbol}/${trade.quoteToken.symbol}`;
      
      // Update cached price data
      const priceData = await this.calculatePriceData(pair);
      this.priceCache.set(pair, priceData);

      // Broadcast trade update
      this.socketService.broadcastTradeUpdate(pair, {
        tradeId: trade.tradeId,
        price: trade.price,
        quantity: trade.quantity,
        side: trade.takerOrder.side,
        timestamp: trade.executedAt
      });

      // Trigger immediate price update broadcast
      this.socketService.broadcastPriceUpdate(pair, priceData);

    } catch (error) {
      logger.error('Error handling new trade:', error);
    }
  }

  // Handle order book change event
  async onOrderBookChange(pair) {
    try {
      const orderBookData = await this.getOrderBookData(pair);
      this.socketService.broadcastOrderBookUpdate(pair, orderBookData);
    } catch (error) {
      logger.error('Error handling order book change:', error);
    }
  }

  // Get cached price data
  getCachedPrice(pair) {
    return this.priceCache.get(pair);
  }

  // Get cached ticker data
  getCachedTicker(pair) {
    return this.tickerCache.get(pair);
  }

  // Get all cached tickers
  getAllCachedTickers() {
    return Array.from(this.tickerCache.entries()).map(([pair, data]) => ({
      pair,
      ...data
    }));
  }
}

module.exports = MarketDataService;
