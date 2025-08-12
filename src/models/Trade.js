const mongoose = require('mongoose');

const tradeSchema = new mongoose.Schema({
  tradeId: {
    type: String,
    unique: true,
    required: true
  },
  
  // Trading pair
  baseToken: {
    symbol: {
      type: String,
      required: true,
      uppercase: true
    },
    address: {
      type: String,
      required: true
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
    }
  },
  
  // Trade details
  price: {
    type: String,
    required: true
  },
  quantity: {
    type: String,
    required: true
  },
  
  // Orders involved in the trade
  makerOrder: {
    orderId: {
      type: String,
      required: true
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    side: {
      type: String,
      enum: ['buy', 'sell'],
      required: true
    }
  },
  takerOrder: {
    orderId: {
      type: String,
      required: true
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    side: {
      type: String,
      enum: ['buy', 'sell'],
      required: true
    }
  },
  
  // Fees
  makerFee: {
    amount: {
      type: String,
      required: true
    },
    token: {
      type: String,
      required: true
    }
  },
  takerFee: {
    amount: {
      type: String,
      required: true
    },
    token: {
      type: String,
      required: true
    }
  },
  
  // Blockchain information
  network: {
    type: String,
    enum: ['ethereum', 'bsc', 'polygon'],
    required: true
  },
  txHash: {
    type: String,
    required: true,
    unique: true
  },
  blockNumber: {
    type: Number,
    required: true
  },
  blockHash: String,
  gasUsed: String,
  gasPrice: String,
  
  // Settlement status
  status: {
    type: String,
    enum: ['pending', 'confirmed', 'failed'],
    default: 'pending'
  },
  
  // Metadata
  executedAt: {
    type: Date,
    default: Date.now,
    index: true
  },
  confirmedAt: Date,
  
  // Market data at time of trade
  marketData: {
    volume24h: String,
    priceChange24h: String,
    high24h: String,
    low24h: String
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes for performance
tradeSchema.index({ 'baseToken.symbol': 1, 'quoteToken.symbol': 1, executedAt: -1 });
tradeSchema.index({ 'makerOrder.user': 1, executedAt: -1 });
tradeSchema.index({ 'takerOrder.user': 1, executedAt: -1 });
tradeSchema.index({ txHash: 1 }, { unique: true });
tradeSchema.index({ executedAt: -1 });
tradeSchema.index({ status: 1 });

// Virtual for trading pair
tradeSchema.virtual('pair').get(function() {
  return `${this.baseToken.symbol}/${this.quoteToken.symbol}`;
});

// Virtual for total value
tradeSchema.virtual('totalValue').get(function() {
  return (parseFloat(this.price) * parseFloat(this.quantity)).toString();
});

// Virtual for buyer and seller
tradeSchema.virtual('buyer').get(function() {
  return this.makerOrder.side === 'buy' ? this.makerOrder.user : this.takerOrder.user;
});

tradeSchema.virtual('seller').get(function() {
  return this.makerOrder.side === 'sell' ? this.makerOrder.user : this.takerOrder.user;
});

// Pre-save middleware to generate trade ID
tradeSchema.pre('save', function(next) {
  if (!this.tradeId) {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substr(2, 5);
    this.tradeId = `TRD_${timestamp}_${random}`.toUpperCase();
  }
  next();
});

// Static method to get trade history for a user
tradeSchema.statics.getUserTradeHistory = function(userId, options = {}) {
  const {
    pair,
    startDate,
    endDate,
    limit = 50,
    skip = 0
  } = options;
  
  const query = {
    $or: [
      { 'makerOrder.user': userId },
      { 'takerOrder.user': userId }
    ]
  };
  
  if (pair) {
    const [base, quote] = pair.split('/');
    query['baseToken.symbol'] = base.toUpperCase();
    query['quoteToken.symbol'] = quote.toUpperCase();
  }
  
  if (startDate || endDate) {
    query.executedAt = {};
    if (startDate) query.executedAt.$gte = new Date(startDate);
    if (endDate) query.executedAt.$lte = new Date(endDate);
  }
  
  return this.find(query)
    .sort({ executedAt: -1 })
    .limit(limit)
    .skip(skip)
    .populate('makerOrder.user', 'email firstName lastName')
    .populate('takerOrder.user', 'email firstName lastName');
};

// Static method to get trade history for a trading pair
tradeSchema.statics.getPairTradeHistory = function(baseSymbol, quoteSymbol, options = {}) {
  const {
    startDate,
    endDate,
    limit = 100,
    skip = 0
  } = options;
  
  const query = {
    'baseToken.symbol': baseSymbol.toUpperCase(),
    'quoteToken.symbol': quoteSymbol.toUpperCase()
  };
  
  if (startDate || endDate) {
    query.executedAt = {};
    if (startDate) query.executedAt.$gte = new Date(startDate);
    if (endDate) query.executedAt.$lte = new Date(endDate);
  }
  
  return this.find(query)
    .sort({ executedAt: -1 })
    .limit(limit)
    .skip(skip);
};

// Static method to calculate volume for a trading pair
tradeSchema.statics.calculateVolume = function(baseSymbol, quoteSymbol, timeframe = '24h') {
  const now = new Date();
  let startDate;
  
  switch (timeframe) {
    case '1h':
      startDate = new Date(now.getTime() - 60 * 60 * 1000);
      break;
    case '24h':
      startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      break;
    case '7d':
      startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      break;
    default:
      startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  }
  
  return this.aggregate([
    {
      $match: {
        'baseToken.symbol': baseSymbol.toUpperCase(),
        'quoteToken.symbol': quoteSymbol.toUpperCase(),
        executedAt: { $gte: startDate },
        status: 'confirmed'
      }
    },
    {
      $group: {
        _id: null,
        totalVolume: {
          $sum: {
            $multiply: [
              { $toDouble: '$price' },
              { $toDouble: '$quantity' }
            ]
          }
        },
        tradeCount: { $sum: 1 },
        avgPrice: { $avg: { $toDouble: '$price' } },
        minPrice: { $min: { $toDouble: '$price' } },
        maxPrice: { $max: { $toDouble: '$price' } }
      }
    }
  ]);
};

module.exports = mongoose.model('Trade', tradeSchema);
