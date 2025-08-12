const TradingEngine = require('../src/services/tradingEngine');
const Order = require('../src/models/Order');
const Trade = require('../src/models/Trade');
const User = require('../src/models/User');

describe('Trading Engine', () => {
  let tradingEngine;
  let testUser;

  beforeEach(async () => {
    tradingEngine = new TradingEngine();
    
    // Create test user
    testUser = new User({
      email: 'trader@example.com',
      password: 'Password123!',
      firstName: 'Test',
      lastName: 'Trader',
      isEmailVerified: true,
      kycStatus: 'approved',
      kycLevel: 2,
      tradingEnabled: true
    });
    await testUser.save();
  });

  describe('Order Processing', () => {
    it('should create a limit order successfully', async () => {
      const orderData = {
        user: testUser._id,
        baseToken: {
          symbol: 'ETH',
          address: '0x0000000000000000000000000000000000000000',
          decimals: 18
        },
        quoteToken: {
          symbol: 'USDT',
          address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
          decimals: 6
        },
        side: 'buy',
        type: 'limit',
        quantity: '1.0',
        price: '2000.00',
        network: 'ethereum'
      };

      const order = await tradingEngine.processOrder(orderData);

      expect(order).toBeTruthy();
      expect(order.orderId).toBeDefined();
      expect(order.side).toBe('buy');
      expect(order.type).toBe('limit');
      expect(order.quantity).toBe('1.0');
      expect(order.price).toBe('2000.00');
      expect(order.status).toBe('open');
    });

    it('should execute market order against existing limit orders', async () => {
      // Create a sell limit order first
      const sellOrderData = {
        user: testUser._id,
        baseToken: {
          symbol: 'ETH',
          address: '0x0000000000000000000000000000000000000000',
          decimals: 18
        },
        quoteToken: {
          symbol: 'USDT',
          address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
          decimals: 6
        },
        side: 'sell',
        type: 'limit',
        quantity: '1.0',
        price: '2000.00',
        network: 'ethereum'
      };

      await tradingEngine.processOrder(sellOrderData);

      // Create a market buy order
      const buyOrderData = {
        user: testUser._id,
        baseToken: {
          symbol: 'ETH',
          address: '0x0000000000000000000000000000000000000000',
          decimals: 18
        },
        quoteToken: {
          symbol: 'USDT',
          address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
          decimals: 6
        },
        side: 'buy',
        type: 'market',
        quantity: '0.5',
        network: 'ethereum'
      };

      const marketOrder = await tradingEngine.processOrder(buyOrderData);

      expect(marketOrder.status).toBe('filled');
      expect(parseFloat(marketOrder.filledQuantity)).toBe(0.5);

      // Check if trade was created
      const trades = await Trade.find({
        $or: [
          { 'makerOrder.orderId': marketOrder.orderId },
          { 'takerOrder.orderId': marketOrder.orderId }
        ]
      });

      expect(trades.length).toBe(1);
      expect(trades[0].quantity).toBe('0.5');
      expect(trades[0].price).toBe('2000.00');
    });

    it('should partially fill large market order', async () => {
      // Create multiple small sell orders
      const sellOrders = [
        { quantity: '0.3', price: '2000.00' },
        { quantity: '0.4', price: '2010.00' },
        { quantity: '0.5', price: '2020.00' }
      ];

      for (const sellOrder of sellOrders) {
        const orderData = {
          user: testUser._id,
          baseToken: {
            symbol: 'ETH',
            address: '0x0000000000000000000000000000000000000000',
            decimals: 18
          },
          quoteToken: {
            symbol: 'USDT',
            address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
            decimals: 6
          },
          side: 'sell',
          type: 'limit',
          quantity: sellOrder.quantity,
          price: sellOrder.price,
          network: 'ethereum'
        };

        await tradingEngine.processOrder(orderData);
      }

      // Create large market buy order
      const buyOrderData = {
        user: testUser._id,
        baseToken: {
          symbol: 'ETH',
          address: '0x0000000000000000000000000000000000000000',
          decimals: 18
        },
        quoteToken: {
          symbol: 'USDT',
          address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
          decimals: 6
        },
        side: 'buy',
        type: 'market',
        quantity: '1.0',
        network: 'ethereum'
      };

      const marketOrder = await tradingEngine.processOrder(buyOrderData);

      expect(marketOrder.status).toBe('partially_filled');
      expect(parseFloat(marketOrder.filledQuantity)).toBe(0.7); // 0.3 + 0.4
    });
  });

  describe('Order Book Management', () => {
    beforeEach(async () => {
      // Create some test orders
      const orders = [
        { side: 'buy', price: '1990.00', quantity: '0.5' },
        { side: 'buy', price: '1995.00', quantity: '0.3' },
        { side: 'sell', price: '2005.00', quantity: '0.4' },
        { side: 'sell', price: '2010.00', quantity: '0.6' }
      ];

      for (const orderData of orders) {
        const order = {
          user: testUser._id,
          baseToken: {
            symbol: 'ETH',
            address: '0x0000000000000000000000000000000000000000',
            decimals: 18
          },
          quoteToken: {
            symbol: 'USDT',
            address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
            decimals: 6
          },
          side: orderData.side,
          type: 'limit',
          quantity: orderData.quantity,
          price: orderData.price,
          network: 'ethereum'
        };

        await tradingEngine.processOrder(order);
      }
    });

    it('should return correct order book data', async () => {
      const orderBook = tradingEngine.getOrderBookData('ETH/USDT');

      expect(orderBook.bids.length).toBeGreaterThan(0);
      expect(orderBook.asks.length).toBeGreaterThan(0);

      // Check if bids are sorted by price descending
      for (let i = 1; i < orderBook.bids.length; i++) {
        expect(parseFloat(orderBook.bids[i-1].price)).toBeGreaterThanOrEqual(
          parseFloat(orderBook.bids[i].price)
        );
      }

      // Check if asks are sorted by price ascending
      for (let i = 1; i < orderBook.asks.length; i++) {
        expect(parseFloat(orderBook.asks[i-1].price)).toBeLessThanOrEqual(
          parseFloat(orderBook.asks[i].price)
        );
      }
    });

    it('should calculate market statistics correctly', async () => {
      // Create some trades first
      const trade = new Trade({
        baseToken: { symbol: 'ETH', address: '0x0000000000000000000000000000000000000000' },
        quoteToken: { symbol: 'USDT', address: '0xdAC17F958D2ee523a2206206994597C13D831ec7' },
        price: '2000.00',
        quantity: '1.0',
        makerOrder: {
          orderId: 'SELL_123',
          user: testUser._id,
          side: 'sell'
        },
        takerOrder: {
          orderId: 'BUY_456',
          user: testUser._id,
          side: 'buy'
        },
        makerFee: { amount: '2.0', token: 'USDT' },
        takerFee: { amount: '4.0', token: 'USDT' },
        network: 'ethereum',
        txHash: '0x123456789abcdef',
        blockNumber: 12345,
        status: 'confirmed'
      });

      await trade.save();

      const stats = await tradingEngine.getMarketStats('ETH/USDT');

      expect(stats).toBeTruthy();
      expect(stats.lastPrice).toBe('2000.00');
      expect(parseFloat(stats.volume)).toBeGreaterThan(0);
    });
  });

  describe('Order Cancellation', () => {
    let testOrder;

    beforeEach(async () => {
      const orderData = {
        user: testUser._id,
        baseToken: {
          symbol: 'ETH',
          address: '0x0000000000000000000000000000000000000000',
          decimals: 18
        },
        quoteToken: {
          symbol: 'USDT',
          address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
          decimals: 6
        },
        side: 'buy',
        type: 'limit',
        quantity: '1.0',
        price: '2000.00',
        network: 'ethereum'
      };

      testOrder = await tradingEngine.processOrder(orderData);
    });

    it('should cancel open order successfully', async () => {
      const cancelledOrder = await tradingEngine.cancelOrder(testOrder.orderId, testUser._id);

      expect(cancelledOrder.status).toBe('cancelled');
      expect(cancelledOrder.cancellationReason).toBe('user_cancelled');

      // Verify order is removed from order book
      const orderBook = tradingEngine.getOrderBookData('ETH/USDT');
      const orderInBook = orderBook.bids.find(bid => 
        bid.orderId === testOrder.orderId
      );
      expect(orderInBook).toBeUndefined();
    });

    it('should not cancel order for wrong user', async () => {
      const anotherUser = new User({
        email: 'another@example.com',
        password: 'Password123!',
        firstName: 'Another',
        lastName: 'User'
      });
      await anotherUser.save();

      await expect(
        tradingEngine.cancelOrder(testOrder.orderId, anotherUser._id)
      ).rejects.toThrow('Order not found');
    });

    it('should not cancel non-existent order', async () => {
      await expect(
        tradingEngine.cancelOrder('NON_EXISTENT_ORDER', testUser._id)
      ).rejects.toThrow('Order not found');
    });
  });

  describe('Fee Calculation', () => {
    it('should calculate fees correctly', async () => {
      const value = 1000; // $1000 trade
      const feeRate = '0.001'; // 0.1%

      const fee = tradingEngine.calculateFee(value, feeRate);

      expect(parseFloat(fee)).toBe(1.0); // $1 fee
    });
  });
});
