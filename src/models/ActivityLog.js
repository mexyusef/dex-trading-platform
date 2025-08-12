const mongoose = require('mongoose');

const activityLogSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  action: {
    type: String,
    required: true,
    enum: [
      'login',
      'logout',
      'profile_updated',
      'password_changed',
      'wallet_address_added',
      'wallet_address_removed',
      'kyc_document_uploaded',
      'api_key_created',
      'api_key_revoked',
      '2fa_enabled',
      '2fa_disabled',
      'preferences_updated',
      'order_placed',
      'order_cancelled',
      'trade_executed',
      'deposit_initiated',
      'withdrawal_initiated',
      'security_alert'
    ]
  },
  details: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  ipAddress: {
    type: String,
    validate: {
      validator: function(ip) {
        // Basic IP validation (IPv4 and IPv6)
        const ipv4Regex = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
        const ipv6Regex = /^(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/;
        return ipv4Regex.test(ip) || ipv6Regex.test(ip);
      },
      message: 'Invalid IP address format'
    }
  },
  userAgent: {
    type: String,
    maxlength: 500
  },
  location: {
    country: String,
    city: String,
    coordinates: {
      latitude: Number,
      longitude: Number
    }
  },
  severity: {
    type: String,
    enum: ['low', 'medium', 'high', 'critical'],
    default: 'low'
  },
  category: {
    type: String,
    enum: ['authentication', 'profile', 'trading', 'wallet', 'security', 'api'],
    default: 'profile'
  }
}, {
  timestamps: true
});

// Index for user and timestamp for efficient querying
activityLogSchema.index({ userId: 1, createdAt: -1 });

// Index for action type
activityLogSchema.index({ action: 1 });

// Index for severity and category for security monitoring
activityLogSchema.index({ severity: 1, category: 1 });

// TTL index to automatically delete old logs after 1 year
activityLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

module.exports = mongoose.model('ActivityLog', activityLogSchema);
