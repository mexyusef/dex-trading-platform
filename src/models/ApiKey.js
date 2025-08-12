const mongoose = require('mongoose');

const apiKeySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  name: {
    type: String,
    required: true,
    maxlength: 100,
    trim: true
  },
  apiKey: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  apiSecret: {
    type: String,
    required: true // This will be hashed
  },
  permissions: [{
    type: String,
    enum: ['read', 'trade', 'withdraw'],
    required: true
  }],
  isActive: {
    type: Boolean,
    default: true
  },
  lastUsedAt: {
    type: Date
  },
  revokedAt: {
    type: Date
  },
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) // 1 year from creation
  },
  ipWhitelist: [{
    type: String,
    validate: {
      validator: function(ip) {
        // Basic IP validation (IPv4)
        return /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/.test(ip);
      },
      message: 'Invalid IP address format'
    }
  }],
  rateLimitTier: {
    type: String,
    enum: ['basic', 'premium', 'enterprise'],
    default: 'basic'
  }
}, {
  timestamps: true
});

// Index for expiration
apiKeySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Compound index for user and active status
apiKeySchema.index({ userId: 1, isActive: 1 });

module.exports = mongoose.model('ApiKey', apiKeySchema);
