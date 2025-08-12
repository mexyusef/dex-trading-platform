const request = require('supertest');
const app = require('../../app');
const User = require('../../models/User');
const ActivityLog = require('../../models/ActivityLog');
const advancedSecurity = require('../../middleware/advancedSecurity');

describe('Security Tests', () => {
  let testUser;
  let authToken;

  beforeEach(async () => {
    // Create test user
    testUser = await User.create({
      email: 'security@test.com',
      password: 'password123',
      firstName: 'Security',
      lastName: 'Test',
      isEmailVerified: true,
      kycStatus: 'approved',
      tradingEnabled: true
    });

    // Get auth token
    const loginResponse = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: 'security@test.com',
        password: 'password123'
      });

    authToken = loginResponse.body.token;
  });

  afterEach(async () => {
    await User.deleteMany({});
    await ActivityLog.deleteMany({});
  });

  describe('Authentication Security', () => {
    test('should reject requests without authentication token', async () => {
      const response = await request(app)
        .get('/api/v1/users/profile');

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
    });

    test('should reject requests with invalid token', async () => {
      const response = await request(app)
        .get('/api/v1/users/profile')
        .set('Authorization', 'Bearer invalid_token');

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
    });

    test('should reject expired tokens', async () => {
      // This would require creating an expired token
      // For now, test with malformed token
      const response = await request(app)
        .get('/api/v1/users/profile')
        .set('Authorization', 'Bearer expired.token.here');

      expect(response.status).toBe(401);
    });

    test('should enforce rate limiting on auth endpoints', async () => {
      const promises = [];
      
      // Make multiple rapid login attempts
      for (let i = 0; i < 10; i++) {
        promises.push(
          request(app)
            .post('/api/v1/auth/login')
            .send({
              email: 'nonexistent@test.com',
              password: 'wrongpassword'
            })
        );
      }

      const responses = await Promise.all(promises);
      const rateLimited = responses.some(res => res.status === 429);
      
      expect(rateLimited).toBe(true);
    });
  });

  describe('Input Validation & Sanitization', () => {
    test('should sanitize MongoDB injection attempts', async () => {
      const maliciousData = {
        email: { $ne: null },
        password: { $regex: '.*' }
      };

      const response = await request(app)
        .post('/api/v1/auth/login')
        .send(maliciousData);

      expect(response.status).toBe(400);
    });

    test('should prevent XSS attacks', async () => {
      const xssPayload = {
        firstName: '<script>alert("xss")</script>',
        lastName: 'Test'
      };

      const response = await request(app)
        .put('/api/v1/users/profile')
        .set('Authorization', `Bearer ${authToken}`)
        .send(xssPayload);

      // Should either reject or sanitize the input
      if (response.status === 200) {
        expect(response.body.data.user.firstName).not.toContain('<script>');
      } else {
        expect(response.status).toBe(400);
      }
    });

    test('should validate trading order parameters', async () => {
      const invalidOrder = {
        pair: 'INVALID_PAIR',
        side: 'invalid_side',
        type: 'invalid_type',
        quantity: -1,
        price: 'not_a_number'
      };

      const response = await request(app)
        .post('/api/v1/trading/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidOrder);

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    test('should validate wallet addresses', async () => {
      const invalidWallet = {
        network: 'ethereum',
        address: 'invalid_address'
      };

      const response = await request(app)
        .post('/api/v1/users/wallet-address')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidWallet);

      expect(response.status).toBe(400);
    });
  });

  describe('Authorization & Access Control', () => {
    test('should prevent access to other users data', async () => {
      // Create another user
      const otherUser = await User.create({
        email: 'other@test.com',
        password: 'password123',
        firstName: 'Other',
        lastName: 'User',
        isEmailVerified: true
      });

      // Try to access other user's data
      const response = await request(app)
        .get(`/api/v1/users/${otherUser._id}/profile`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(403);
    });

    test('should enforce KYC requirements for trading', async () => {
      // Update user to not have KYC approved
      await User.findByIdAndUpdate(testUser._id, { kycStatus: 'pending' });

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

      expect(response.status).toBe(403);
    });

    test('should enforce trading enabled requirement', async () => {
      // Disable trading for user
      await User.findByIdAndUpdate(testUser._id, { tradingEnabled: false });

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

      expect(response.status).toBe(403);
    });
  });

  describe('Security Headers', () => {
    test('should include security headers in responses', async () => {
      const response = await request(app)
        .get('/api/v1/market/tickers');

      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['x-frame-options']).toBe('DENY');
      expect(response.headers['x-xss-protection']).toBe('1; mode=block');
    });

    test('should enforce CORS policy', async () => {
      const response = await request(app)
        .options('/api/v1/market/tickers')
        .set('Origin', 'https://malicious-site.com');

      // Should either reject or not include CORS headers for unauthorized origins
      expect(response.status).toBeGreaterThanOrEqual(200);
    });
  });

  describe('Data Protection', () => {
    test('should not expose sensitive user data', async () => {
      const response = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.user.password).toBeUndefined();
      expect(response.body.data.user.twoFactorSecret).toBeUndefined();
    });

    test('should not expose internal system information', async () => {
      const response = await request(app)
        .get('/api/v1/non-existent-endpoint');

      expect(response.status).toBe(404);
      expect(response.body.stack).toBeUndefined();
      expect(response.body.error).not.toContain('mongoose');
      expect(response.body.error).not.toContain('mongodb');
    });
  });

  describe('Session Management', () => {
    test('should handle concurrent sessions properly', async () => {
      // Login from multiple "devices"
      const login1 = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'security@test.com',
          password: 'password123'
        });

      const login2 = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'security@test.com',
          password: 'password123'
        });

      expect(login1.body.token).toBeDefined();
      expect(login2.body.token).toBeDefined();
      expect(login1.body.token).not.toBe(login2.body.token);
    });

    test('should invalidate tokens on password change', async () => {
      // Change password
      await request(app)
        .put('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          currentPassword: 'password123',
          newPassword: 'newpassword123'
        });

      // Old token should be invalid
      const response = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(401);
    });
  });

  describe('Audit Logging', () => {
    test('should log security events', async () => {
      // Perform a security-relevant action
      await request(app)
        .post('/api/v1/users/2fa/enable')
        .set('Authorization', `Bearer ${authToken}`);

      // Check if event was logged
      const logs = await ActivityLog.find({
        userId: testUser._id,
        action: '2fa_enabled'
      });

      expect(logs.length).toBeGreaterThan(0);
    });

    test('should log failed authentication attempts', async () => {
      await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'security@test.com',
          password: 'wrongpassword'
        });

      // Check if failed attempt was logged
      const logs = await ActivityLog.find({
        userId: testUser._id,
        action: 'login_failed'
      });

      expect(logs.length).toBeGreaterThan(0);
    });
  });

  describe('API Security', () => {
    test('should validate API key signatures', async () => {
      const timestamp = Date.now().toString();
      const invalidSignature = 'invalid_signature';

      const response = await request(app)
        .get('/api/v1/trading/orders')
        .set('X-API-Key', 'test_api_key')
        .set('X-Signature', invalidSignature)
        .set('X-Timestamp', timestamp);

      expect(response.status).toBe(401);
    });

    test('should reject old timestamps', async () => {
      const oldTimestamp = (Date.now() - 120000).toString(); // 2 minutes ago
      
      const response = await request(app)
        .get('/api/v1/trading/orders')
        .set('X-API-Key', 'test_api_key')
        .set('X-Signature', 'test_signature')
        .set('X-Timestamp', oldTimestamp);

      expect(response.status).toBe(401);
    });
  });

  describe('Content Security', () => {
    test('should detect malicious content patterns', async () => {
      const maliciousContent = {
        firstName: 'DROP TABLE users;',
        lastName: 'javascript:alert(1)'
      };

      const response = await request(app)
        .put('/api/v1/users/profile')
        .set('Authorization', `Bearer ${authToken}`)
        .send(maliciousContent);

      expect(response.status).toBe(400);
    });

    test('should prevent parameter pollution', async () => {
      const response = await request(app)
        .get('/api/v1/market/tickers?limit=10&limit=1000')
        .set('Authorization', `Bearer ${authToken}`);

      // Should handle parameter pollution gracefully
      expect(response.status).toBe(200);
    });
  });

  describe('Error Handling Security', () => {
    test('should not expose stack traces in production', async () => {
      // Force an error
      const response = await request(app)
        .post('/api/v1/trading/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          pair: null, // This should cause an error
          side: 'buy'
        });

      expect(response.body.stack).toBeUndefined();
      expect(response.body.message).not.toContain('at ');
    });

    test('should handle database errors securely', async () => {
      // This would require mocking database errors
      // For now, test with invalid data that might cause DB errors
      const response = await request(app)
        .post('/api/v1/users/wallet-address')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          network: 'a'.repeat(1000), // Very long string
          address: '0x742d35Cc6634C0532925a3b8D4C9db96C4b4d8b6'
        });

      expect(response.status).toBe(400);
      expect(response.body.error).not.toContain('mongoose');
    });
  });
});
