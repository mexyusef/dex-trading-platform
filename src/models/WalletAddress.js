const mongoose = require('mongoose');

const walletAddressSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  network: {
    type: String,
    required: true,
    enum: ['ethereum', 'bsc', 'polygon'],
    lowercase: true
  },
  address: {
    type: String,
    required: true,
    match: /^0x[a-fA-F0-9]{40}$/,
    index: true
  },
  isVerified: {
    type: Boolean,
    default: false
  },
  verificationTxHash: {
    type: String,
    match: /^0x[a-fA-F0-9]{64}$/
  },
  label: {
    type: String,
    maxlength: 50
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

// Compound index for user and network
walletAddressSchema.index({ userId: 1, network: 1 });

// Unique index for address per user
walletAddressSchema.index({ userId: 1, address: 1 }, { unique: true });

module.exports = mongoose.model('WalletAddress', walletAddressSchema);
