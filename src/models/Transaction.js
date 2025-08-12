const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  txHash: {
    type: String,
    match: /^0x[a-fA-F0-9]{64}$/,
    unique: true,
    sparse: true, // Allow null values but ensure uniqueness when present
    index: true
  },
  network: {
    type: String,
    required: true,
    enum: ['ethereum', 'bsc', 'polygon'],
    lowercase: true
  },
  type: {
    type: String,
    required: true,
    enum: ['deposit', 'withdraw', 'trade', 'fee']
  },
  amount: {
    type: mongoose.Schema.Types.Decimal128,
    required: true,
    min: 0
  },
  token: {
    type: String,
    required: true,
    uppercase: true
  },
  tokenAddress: {
    type: String,
    match: /^0x[a-fA-F0-9]{40}$/
  },
  fromAddress: {
    type: String,
    match: /^0x[a-fA-F0-9]{40}$/
  },
  toAddress: {
    type: String,
    match: /^0x[a-fA-F0-9]{40}$/
  },
  status: {
    type: String,
    required: true,
    enum: ['pending', 'confirmed', 'failed', 'cancelled'],
    default: 'pending'
  },
  blockNumber: {
    type: Number,
    min: 0
  },
  blockHash: {
    type: String,
    match: /^0x[a-fA-F0-9]{64}$/
  },
  gasUsed: {
    type: mongoose.Schema.Types.Decimal128,
    min: 0
  },
  gasFee: {
    type: mongoose.Schema.Types.Decimal128,
    min: 0
  },
  gasPrice: {
    type: mongoose.Schema.Types.Decimal128,
    min: 0
  },
  nonce: {
    type: Number,
    min: 0
  },
  confirmations: {
    type: Number,
    default: 0,
    min: 0
  },
  requiredConfirmations: {
    type: Number,
    default: 12,
    min: 1
  },
  orderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order'
  },
  tradeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Trade'
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  confirmedAt: {
    type: Date
  },
  failureReason: {
    type: String,
    maxlength: 500
  }
}, {
  timestamps: true
});

// Compound indexes for efficient querying
transactionSchema.index({ userId: 1, createdAt: -1 });
transactionSchema.index({ userId: 1, network: 1, type: 1 });
transactionSchema.index({ userId: 1, status: 1 });

// Index for blockchain data
transactionSchema.index({ network: 1, blockNumber: 1 });
transactionSchema.index({ status: 1, createdAt: 1 });

// Virtual for checking if transaction is confirmed
transactionSchema.virtual('isConfirmed').get(function() {
  return this.confirmations >= this.requiredConfirmations;
});

// Method to update confirmation status
transactionSchema.methods.updateConfirmations = function(currentBlockNumber) {
  if (this.blockNumber && currentBlockNumber) {
    this.confirmations = Math.max(0, currentBlockNumber - this.blockNumber + 1);
    
    if (this.confirmations >= this.requiredConfirmations && this.status === 'pending') {
      this.status = 'confirmed';
      this.confirmedAt = new Date();
    }
  }
  return this.save();
};

module.exports = mongoose.model('Transaction', transactionSchema);
