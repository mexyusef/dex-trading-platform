const request = require('supertest');
const app = require('../../app');
const User = require('../../models/User');
const Order = require('../../models/Order');
const WalletAddress = require('../../models/WalletAddress');
const mongoose = require('mongoose');

describe('DEX Platform API Integration Tests', () => {
  let authToken;
  let testUser;
  let testUserId;

  beforeAll(async () => {
    // Connect to test database
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGODB_TEST_URI || 'mongodb://localhost:27017/dex-test');
    }
  });

  afterAll(async () => {
    // Clean up test data
    await User.deleteMany({});
    await Order.deleteMany({});
    await WalletAddress.deleteMany({});
    await mongoose.connection.close();
  });

  beforeEach(async () => {
    // Create test user
    testUser = await User.create({
      email: 'test@example.com',
      password: 'password123',
      firstName: 'Test',
      lastName: 'User',
      isEmailVerified: true,
      kycStatus: 'approved',
      tradingEnabled: true
    });
    testUserId = testUser._id.toString();

    // Get auth token
    const loginResponse = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: 'test@example.com',
        password: 'password123'
      });

    authToken = loginResponse.body.token;
  });

  afterEach(async () => {
    // Clean up after each test
    await User.deleteMany({});
    await Order.deleteMany({});
    await WalletAddress.deleteMany({});
  });

  describe('Authentication Endpoints', () => {
    test('POST /api/v1/auth/register - should register new user', async () => {
      const userData = {
        email: 'newuser@example.com',
        password: 'password123',
        firstName: 'New',
        lastName: 'User'
      };

      const response = await request(app)
        .post('/api/v1/auth/register')
        .send(userData);

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.user.email).toBe(userData.email);
      expect(response.body.token).toBeDefined();
    });

    test('POST /api/v1/auth/login - should login user', async () => {
      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'test@example.com',
          password: 'password123'
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.token).toBeDefined();
    });

    test('GET /api/v1/auth/me - should get current user', async () => {
      const response = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.user.email).toBe('test@example.com');
    });
  });

  describe('Trading Endpoints', () => {
    test('POST /api/v1/trading/orders - should place market order', async () => {
      const orderData = {
        pair: 'ETH/USDT',
        side: 'buy',
        type: 'market',
        quantity: '1.0'
      };

      const response = await request(app)
        .post('/api/v1/trading/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send(orderData);

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.order.side).toBe('buy');
      expect(response.body.data.order.type).toBe('market');
    });

    test('POST /api/v1/trading/advanced-orders - should place stop-loss order', async () => {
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
    });

    test('GET /api/v1/trading/orders - should get user orders', async () => {
      // First create an order
      await Order.create({
        user: testUserId,
        orderId: 'TEST_ORDER_1',
        baseToken: { symbol: 'ETH', address: '0x0', decimals: 18 },
        quoteToken: { symbol: 'USDT', address: '0x1', decimals: 6 },
        side: 'buy',
        type: 'market',
        quantity: '1.0',
        status: 'filled',
        network: 'ethereum'
      });

      const response = await request(app)
        .get('/api/v1/trading/orders')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.orders).toHaveLength(1);
    });
  });

  describe('User Management Endpoints', () => {
    test('PUT /api/v1/users/profile - should update user profile', async () => {
      const updateData = {
        firstName: 'Updated',
        lastName: 'Name'
      };

      const response = await request(app)
        .put('/api/v1/users/profile')
        .set('Authorization', `Bearer ${authToken}`)
        .send(updateData);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.user.firstName).toBe('Updated');
    });

    test('POST /api/v1/users/wallet-address - should add wallet address', async () => {
      const walletData = {
        network: 'ethereum',
        address: '0x742d35Cc6634C0532925a3b8D4C9db96C4b4d8b6'
      };

      const response = await request(app)
        .post('/api/v1/users/wallet-address')
        .set('Authorization', `Bearer ${authToken}`)
        .send(walletData);

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.walletAddress.address).toBe(walletData.address);
    });

    test('POST /api/v1/users/2fa/enable - should initiate 2FA setup', async () => {
      const response = await request(app)
        .post('/api/v1/users/2fa/enable')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.secret).toBeDefined();
      expect(response.body.data.qrCode).toBeDefined();
    });
  });

  describe('Wallet Endpoints', () => {
    beforeEach(async () => {
      // Add a test wallet address
      await WalletAddress.create({
        userId: testUserId,
        network: 'ethereum',
        address: '0x742d35Cc6634C0532925a3b8D4C9db96C4b4d8b6',
        isVerified: true
      });
    });

    test('GET /api/v1/wallet/balances - should get wallet balances', async () => {
      const response = await request(app)
        .get('/api/v1/wallet/balances')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.balances).toBeDefined();
    });

    test('GET /api/v1/wallet/deposit-address - should get deposit address', async () => {
      const response = await request(app)
        .get('/api/v1/wallet/deposit-address?network=ethereum')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.address).toBeDefined();
    });

    test('POST /api/v1/wallet/estimate-gas - should estimate gas', async () => {
      const gasData = {
        network: 'ethereum',
        type: 'withdraw',
        tokenAddress: '0x0000000000000000000000000000000000000000',
        amount: '0.1'
      };

      const response = await request(app)
        .post('/api/v1/wallet/estimate-gas')
        .set('Authorization', `Bearer ${authToken}`)
        .send(gasData);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.gasLimit).toBeDefined();
    });
  });

  describe('Market Data Endpoints', () => {
    test('GET /api/v1/market/tickers - should get market tickers', async () => {
      const response = await request(app)
        .get('/api/v1/market/tickers');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.tickers).toBeDefined();
    });

    test('GET /api/v1/market/candles/ETH/USDT - should get candlestick data', async () => {
      const response = await request(app)
        .get('/api/v1/market/candles/ETH/USDT?interval=1h&limit=50');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.candles).toBeDefined();
    });

    test('GET /api/v1/market/tokens - should get supported tokens', async () => {
      const response = await request(app)
        .get('/api/v1/market/tokens');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.tokens).toBeDefined();
    });
  });

  describe('Error Handling', () => {
    test('should return 401 for unauthorized requests', async () => {
      const response = await request(app)
        .get('/api/v1/users/profile');

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
    });

    test('should return 400 for invalid data', async () => {
      const response = await request(app)
        .post('/api/v1/trading/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          pair: 'INVALID',
          side: 'invalid_side'
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    test('should return 404 for non-existent endpoints', async () => {
      const response = await request(app)
        .get('/api/v1/non-existent-endpoint')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(404);
    });
  });

  describe('Rate Limiting', () => {
    test('should enforce rate limits on auth endpoints', async () => {
      const promises = [];
      
      // Make multiple rapid requests
      for (let i = 0; i < 10; i++) {
        promises.push(
          request(app)
            .post('/api/v1/auth/login')
            .send({
              email: 'wrong@example.com',
              password: 'wrongpassword'
            })
        );
      }

      const responses = await Promise.all(promises);
      
      // At least one should be rate limited
      const rateLimited = responses.some(res => res.status === 429);
      expect(rateLimited).toBe(true);
    });
  });
});
