const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  orderId: {
    type: String,
    unique: true,
    required: true
  },
  
  // Trading pair information
  baseToken: {
    symbol: {
      type: String,
      required: true,
      uppercase: true
    },
    address: {
      type: String,
      required: true
    },
    decimals: {
      type: Number,
      required: true,
      default: 18
    }
  },
  quoteToken: {
    symbol: {
      type: String,
      required: true,
      uppercase: true
    },
    address: {
      type: String,
      required: true
    },
    decimals: {
      type: Number,
      required: true,
      default: 18
    }
  },
  
  // Order details
  side: {
    type: String,
    enum: ['buy', 'sell'],
    required: true
  },
  type: {
    type: String,
    enum: ['market', 'limit', 'stop_loss', 'stop_limit', 'take_profit', 'trailing_stop', 'oco'],
    required: true
  },
  
  // Quantities and prices
  quantity: {
    type: String, // Use string to avoid precision issues
    required: true
  },
  price: {
    type: String, // Use string to avoid precision issues
    required: function() {
      return this.type === 'limit' || this.type === 'stop_limit';
    }
  },
  stopPrice: {
    type: String,
    required: function() {
      return this.type === 'stop_loss' || this.type === 'stop_limit' || this.type === 'take_profit' || this.type === 'oco';
    }
  },

  // Advanced order fields
  trailingAmount: {
    type: String,
    required: function() {
      return this.type === 'trailing_stop';
    }
  },
  trailingStopPrice: {
    type: String
  },
  triggerPrice: {
    type: String
  },
  linkedOrderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order'
  },
  reduceOnly: {
    type: Boolean,
    default: false
  },
  postOnly: {
    type: Boolean,
    default: false
  },
  
  // Execution details
  filledQuantity: {
    type: String,
    default: '0'
  },
  averagePrice: {
    type: String,
    default: '0'
  },
  
  // Order status
  status: {
    type: String,
    enum: ['pending', 'open', 'partially_filled', 'filled', 'cancelled', 'rejected', 'expired', 'pending_trigger', 'triggered'],
    default: 'pending',
    index: true
  },
  
  // Time constraints
  timeInForce: {
    type: String,
    enum: ['GTC', 'IOC', 'FOK'], // Good Till Cancelled, Immediate or Cancel, Fill or Kill
    default: 'GTC'
  },
  expiresAt: {
    type: Date,
    index: true
  },
  
  // Fees
  makerFee: {
    type: String,
    default: '0.001' // 0.1%
  },
  takerFee: {
    type: String,
    default: '0.002' // 0.2%
  },
  feesPaid: {
    type: String,
    default: '0'
  },
  
  // Blockchain information
  network: {
    type: String,
    enum: ['ethereum', 'bsc', 'polygon'],
    required: true
  },
  txHash: String,
  blockNumber: Number,
  gasUsed: String,
  gasPrice: String,
  
  // Order book position
  orderBookPosition: Number,
  
  // Metadata
  clientOrderId: String, // For API users
  source: {
    type: String,
    enum: ['web', 'mobile', 'api'],
    default: 'web'
  },
  
  // Execution history
  fills: [{
    quantity: String,
    price: String,
    fee: String,
    timestamp: {
      type: Date,
      default: Date.now
    },
    txHash: String,
    counterpartyOrderId: String
  }],
  
  // Cancellation reason
  cancellationReason: {
    type: String,
    enum: ['user_cancelled', 'expired', 'insufficient_balance', 'system_cancelled']
  },
  
  // Risk management
  riskScore: {
    type: Number,
    min: 0,
    max: 100,
    default: 0
  },

  // Advanced order timestamps
  triggeredAt: Date,
  cancelledAt: Date,
  expiredAt: Date
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes for performance
orderSchema.index({ user: 1, status: 1 });
orderSchema.index({ 'baseToken.symbol': 1, 'quoteToken.symbol': 1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ side: 1, price: 1 });
orderSchema.index({ expiresAt: 1 }, { sparse: true });
orderSchema.index({ orderId: 1 }, { unique: true });

// Virtual for trading pair
orderSchema.virtual('pair').get(function() {
  return `${this.baseToken.symbol}/${this.quoteToken.symbol}`;
});

// Virtual for remaining quantity
orderSchema.virtual('remainingQuantity').get(function() {
  const quantity = parseFloat(this.quantity);
  const filled = parseFloat(this.filledQuantity);
  return (quantity - filled).toString();
});

// Virtual for fill percentage
orderSchema.virtual('fillPercentage').get(function() {
  const quantity = parseFloat(this.quantity);
  const filled = parseFloat(this.filledQuantity);
  return quantity > 0 ? (filled / quantity) * 100 : 0;
});

// Virtual for total value
orderSchema.virtual('totalValue').get(function() {
  if (this.type === 'market') {
    return parseFloat(this.filledQuantity) * parseFloat(this.averagePrice || 0);
  }
  return parseFloat(this.quantity) * parseFloat(this.price || 0);
});

// Pre-save middleware to generate order ID
orderSchema.pre('save', function(next) {
  if (!this.orderId) {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substr(2, 5);
    this.orderId = `${this.side.toUpperCase()}_${timestamp}_${random}`.toUpperCase();
  }
  next();
});

// Method to check if order can be cancelled
orderSchema.methods.canBeCancelled = function() {
  return ['pending', 'open', 'partially_filled'].includes(this.status);
};

// Method to check if order is active
orderSchema.methods.isActive = function() {
  return ['pending', 'open', 'partially_filled'].includes(this.status);
};

// Method to calculate remaining quantity
orderSchema.methods.getRemainingQuantity = function() {
  const quantity = parseFloat(this.quantity);
  const filled = parseFloat(this.filledQuantity);
  return Math.max(0, quantity - filled);
};

// Static method to find active orders for a user
orderSchema.statics.findActiveOrders = function(userId, pair = null) {
  const query = {
    user: userId,
    status: { $in: ['pending', 'open', 'partially_filled'] }
  };
  
  if (pair) {
    const [base, quote] = pair.split('/');
    query['baseToken.symbol'] = base;
    query['quoteToken.symbol'] = quote;
  }
  
  return this.find(query).sort({ createdAt: -1 });
};

// Static method to find orders by trading pair
orderSchema.statics.findByPair = function(baseSymbol, quoteSymbol, options = {}) {
  const query = {
    'baseToken.symbol': baseSymbol.toUpperCase(),
    'quoteToken.symbol': quoteSymbol.toUpperCase(),
    ...options
  };
  
  return this.find(query).sort({ createdAt: -1 });
};

module.exports = mongoose.model('Order', orderSchema);
