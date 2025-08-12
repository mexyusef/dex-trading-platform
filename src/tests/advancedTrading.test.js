const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const Order = require('../models/Order');
const advancedTradingEngine = require('../services/advancedTradingEngine');

describe('Advanced Trading Features', () => {
  let authToken;
  let testUser;

  beforeAll(async () => {
    // Create test user
    testUser = await User.create({
      email: 'trader@test.com',
      password: 'password123',
      firstName: 'Test',
      lastName: 'Trader',
      isEmailVerified: true,
      kycStatus: 'approved',
      tradingEnabled: true
    });

    // Get auth token
    const loginResponse = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: 'trader@test.com',
        password: 'password123'
      });

    authToken = loginResponse.body.token;
  });

  afterAll(async () => {
    // Clean up
    await User.deleteMany({});
    await Order.deleteMany({});
    advancedTradingEngine.stopPriceMonitoring();
  });

  describe('Stop-Loss Orders', () => {
    test('should place a stop-loss order successfully', async () => {
      const orderData = {
        pair: 'ETH/USDT',
        side: 'SELL',
        type: 'STOP_LOSS',
        quantity: '1.0',
        stopPrice: '1950.00'
      };

      const response = await request(app)
        .post('/api/v1/trading/advanced-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send(orderData);

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.order.type).toBe('STOP_LOSS');
      expect(response.body.data.order.status).toBe('PENDING_TRIGGER');
    });

    test('should reject stop-loss order without stop price', async () => {
      const orderData = {
        pair: 'ETH/USDT',
        side: 'SELL',
        type: 'STOP_LOSS',
        quantity: '1.0'
        // Missing stopPrice
      };

      const response = await request(app)
        .post('/api/v1/trading/advanced-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send(orderData);

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Stop price is required');
    });
  });

  describe('Take-Profit Orders', () => {
    test('should place a take-profit order successfully', async () => {
      const orderData = {
        pair: 'ETH/USDT',
        side: 'SELL',
        type: 'TAKE_PROFIT',
        quantity: '1.0',
        stopPrice: '2100.00'
      };

      const response = await request(app)
        .post('/api/v1/trading/advanced-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send(orderData);

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.order.type).toBe('TAKE_PROFIT');
    });
  });

  describe('Trailing Stop Orders', () => {
    test('should place a trailing stop order successfully', async () => {
      const orderData = {
        pair: 'ETH/USDT',
        side: 'SELL',
        type: 'TRAILING_STOP',
        quantity: '1.0',
        trailingAmount: '50.00'
      };

      const response = await request(app)
        .post('/api/v1/trading/advanced-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send(orderData);

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.order.type).toBe('TRAILING_STOP');
    });

    test('should reject trailing stop order without trailing amount', async () => {
      const orderData = {
        pair: 'ETH/USDT',
        side: 'SELL',
        type: 'TRAILING_STOP',
        quantity: '1.0'
        // Missing trailingAmount
      };

      const response = await request(app)
        .post('/api/v1/trading/advanced-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send(orderData);

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Trailing amount is required');
    });
  });

  describe('OCO Orders', () => {
    test('should place an OCO order successfully', async () => {
      const orderData = {
        pair: 'ETH/USDT',
        side: 'SELL',
        type: 'OCO',
        quantity: '1.0',
        price: '2100.00',
        stopPrice: '1950.00'
      };

      const response = await request(app)
        .post('/api/v1/trading/advanced-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send(orderData);

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.order.type).toBe('OCO');
    });

    test('should reject OCO order without both prices', async () => {
      const orderData = {
        pair: 'ETH/USDT',
        side: 'SELL',
        type: 'OCO',
        quantity: '1.0',
        price: '2100.00'
        // Missing stopPrice
      };

      const response = await request(app)
        .post('/api/v1/trading/advanced-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send(orderData);

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Both stop price and limit price are required');
    });
  });

  describe('Order Modification', () => {
    let testOrder;

    beforeEach(async () => {
      // Create a test order
      testOrder = await Order.create({
        user: testUser._id,
        orderId: `TEST_${Date.now()}`,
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
        type: 'stop_loss',
        quantity: '1.0',
        stopPrice: '1950.00',
        status: 'pending_trigger',
        network: 'ethereum'
      });
    });

    test('should modify order quantity successfully', async () => {
      const modifications = {
        quantity: '2.0'
      };

      const response = await request(app)
        .put(`/api/v1/trading/orders/${testOrder._id}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(modifications);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.order.quantity).toBe('2.0');
    });

    test('should modify stop price successfully', async () => {
      const modifications = {
        stopPrice: '1900.00'
      };

      const response = await request(app)
        .put(`/api/v1/trading/orders/${testOrder._id}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(modifications);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
    });

    test('should reject modification of invalid fields', async () => {
      const modifications = {
        side: 'BUY' // Cannot modify side
      };

      const response = await request(app)
        .put(`/api/v1/trading/orders/${testOrder._id}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(modifications);

      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
    });
  });

  describe('Order Types Information', () => {
    test('should get order types information', async () => {
      const response = await request(app)
        .get('/api/v1/trading/order-types')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.orderTypes).toHaveProperty('MARKET');
      expect(response.body.data.orderTypes).toHaveProperty('LIMIT');
      expect(response.body.data.orderTypes).toHaveProperty('STOP_LOSS');
      expect(response.body.data.orderTypes).toHaveProperty('TAKE_PROFIT');
      expect(response.body.data.orderTypes).toHaveProperty('TRAILING_STOP');
      expect(response.body.data.orderTypes).toHaveProperty('OCO');
    });
  });

  describe('Advanced Trading Engine', () => {
    test('should trigger stop-loss order when price condition is met', async () => {
      const orderData = {
        userId: testUser._id,
        pair: 'ETH/USDT',
        side: 'SELL',
        type: 'STOP_LOSS',
        quantity: '1.0',
        stopPrice: '2000.00'
      };

      const order = await advancedTradingEngine.placeAdvancedOrder(orderData);
      expect(order.status).toBe('PENDING_TRIGGER');

      // Simulate price drop that should trigger the stop-loss
      const shouldTrigger = advancedTradingEngine.shouldTriggerStopOrder(order, 1990);
      expect(shouldTrigger).toBe(true);
    });

    test('should update trailing stop price correctly', async () => {
      const orderData = {
        userId: testUser._id,
        pair: 'ETH/USDT',
        side: 'SELL',
        type: 'TRAILING_STOP',
        quantity: '1.0',
        trailingAmount: '50.00'
      };

      const order = await advancedTradingEngine.placeAdvancedOrder(orderData);
      
      // Initial trailing stop should be set
      expect(order.trailingStopPrice).toBeDefined();
    });
  });

  describe('Authorization and Validation', () => {
    test('should reject advanced order without authentication', async () => {
      const orderData = {
        pair: 'ETH/USDT',
        side: 'SELL',
        type: 'STOP_LOSS',
        quantity: '1.0',
        stopPrice: '1950.00'
      };

      const response = await request(app)
        .post('/api/v1/trading/advanced-orders')
        .send(orderData);

      expect(response.status).toBe(401);
    });

    test('should reject invalid order type', async () => {
      const orderData = {
        pair: 'ETH/USDT',
        side: 'SELL',
        type: 'INVALID_TYPE',
        quantity: '1.0',
        stopPrice: '1950.00'
      };

      const response = await request(app)
        .post('/api/v1/trading/advanced-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send(orderData);

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('Invalid advanced order type');
    });
  });
});
