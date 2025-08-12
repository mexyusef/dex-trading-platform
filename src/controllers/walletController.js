const User = require('../models/User');
const WalletAddress = require('../models/WalletAddress');
const Transaction = require('../models/Transaction');
const logger = require('../utils/logger');
const BlockchainService = require('../services/blockchainService');

// Initialize blockchain service
const blockchainService = new BlockchainService();
blockchainService.initialize();

// @desc    Get user wallet balances
// @route   GET /api/v1/wallet/balances
// @access  Private
const getBalances = async (req, res) => {
  try {
    const { network } = req.query;
    const userId = req.user._id;

    // Get user's wallet addresses
    const query = { userId };
    if (network) {
      query.network = network.toLowerCase();
    }

    const walletAddresses = await WalletAddress.find(query);

    if (walletAddresses.length === 0) {
      return res.status(200).json({
        success: true,
        data: {
          balances: [],
          message: 'No wallet addresses found'
        }
      });
    }

    const balances = [];

    // Get balances for each wallet address
    for (const wallet of walletAddresses) {
      try {
        const allBalances = await blockchainService.getAllTokenBalances(wallet.network, wallet.address);

        for (const balance of allBalances) {
          balances.push({
            network: wallet.network,
            address: wallet.address,
            ...balance
          });
        }

      } catch (error) {
        logger.error(`Error getting balance for ${wallet.address} on ${wallet.network}:`, error);
        // Continue with other wallets even if one fails
      }
    }

    res.status(200).json({
      success: true,
      data: { balances }
    });

  } catch (error) {
    logger.error('Error getting wallet balances:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get wallet balances'
    });
  }
};

// @desc    Get wallet transaction history
// @route   GET /api/v1/wallet/transactions
// @access  Private
const getTransactions = async (req, res) => {
  try {
    const { network, type, page = 1, limit = 20 } = req.query;
    const userId = req.user._id;

    const pageNum = parseInt(page);
    const limitNum = Math.min(parseInt(limit), 100);
    const skip = (pageNum - 1) * limitNum;

    // Build query
    const query = { userId };
    if (network) query.network = network.toLowerCase();
    if (type) query.type = type;

    const transactions = await Transaction.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum);

    const total = await Transaction.countDocuments(query);

    res.status(200).json({
      success: true,
      data: {
        transactions: transactions.map(tx => ({
          id: tx._id,
          txHash: tx.txHash,
          network: tx.network,
          type: tx.type,
          amount: tx.amount.toString(),
          token: tx.token,
          fromAddress: tx.fromAddress,
          toAddress: tx.toAddress,
          status: tx.status,
          gasUsed: tx.gasUsed?.toString(),
          gasFee: tx.gasFee?.toString(),
          createdAt: tx.createdAt,
          confirmedAt: tx.confirmedAt
        })),
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          pages: Math.ceil(total / limitNum)
        }
      }
    });

  } catch (error) {
    logger.error('Error getting wallet transactions:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get wallet transactions'
    });
  }
};

// @desc    Initiate deposit
// @route   POST /api/v1/wallet/deposit
// @access  Private
const deposit = async (req, res) => {
  try {
    const { network, tokenAddress, amount } = req.body;
    const userId = req.user._id;

    // Validate network
    const networkConfig = NETWORKS[network.toLowerCase()];
    if (!networkConfig) {
      return res.status(400).json({
        success: false,
        error: 'Unsupported network'
      });
    }

    // Get user's deposit address for this network
    const walletAddress = await WalletAddress.findOne({
      userId,
      network: network.toLowerCase(),
      isVerified: true
    });

    if (!walletAddress) {
      return res.status(400).json({
        success: false,
        error: 'No verified wallet address found for this network'
      });
    }

    // Create pending deposit transaction
    const transaction = await Transaction.create({
      userId,
      network: network.toLowerCase(),
      type: 'deposit',
      amount,
      token: tokenAddress === '0x0000000000000000000000000000000000000000' ? networkConfig.nativeCurrency : 'TOKEN',
      toAddress: walletAddress.address,
      status: 'pending'
    });

    logger.info(`Deposit initiated for user ${req.user.email}: ${amount} on ${network}`);

    res.status(200).json({
      success: true,
      message: 'Deposit initiated successfully',
      data: {
        transactionId: transaction._id,
        depositAddress: walletAddress.address,
        network: network.toLowerCase(),
        amount,
        status: 'pending'
      }
    });

  } catch (error) {
    logger.error('Error initiating deposit:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to initiate deposit'
    });
  }
};

// @desc    Initiate withdrawal
// @route   POST /api/v1/wallet/withdraw
// @access  Private
const withdraw = async (req, res) => {
  try {
    const { network, tokenAddress, amount, toAddress } = req.body;
    const userId = req.user._id;

    // Validate network
    const networkConfig = NETWORKS[network.toLowerCase()];
    if (!networkConfig) {
      return res.status(400).json({
        success: false,
        error: 'Unsupported network'
      });
    }

    // Validate withdrawal address format
    if (!ethers.isAddress(toAddress)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid withdrawal address'
      });
    }

    // Check if user has sufficient balance (this would be implemented with actual balance checking)
    // For now, we'll create a pending withdrawal

    // Create pending withdrawal transaction
    const transaction = await Transaction.create({
      userId,
      network: network.toLowerCase(),
      type: 'withdraw',
      amount,
      token: tokenAddress === '0x0000000000000000000000000000000000000000' ? networkConfig.nativeCurrency : 'TOKEN',
      toAddress,
      status: 'pending'
    });

    logger.info(`Withdrawal initiated for user ${req.user.email}: ${amount} to ${toAddress} on ${network}`);

    res.status(200).json({
      success: true,
      message: 'Withdrawal initiated successfully',
      data: {
        transactionId: transaction._id,
        toAddress,
        network: network.toLowerCase(),
        amount,
        status: 'pending'
      }
    });

  } catch (error) {
    logger.error('Error initiating withdrawal:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to initiate withdrawal'
    });
  }
};

// @desc    Get deposit address for user
// @route   GET /api/v1/wallet/deposit-address
// @access  Private
const getDepositAddress = async (req, res) => {
  try {
    const { network } = req.query;
    const userId = req.user._id;

    if (!network) {
      return res.status(400).json({
        success: false,
        error: 'Network parameter is required'
      });
    }

    // Validate network
    const supportedNetworks = blockchainService.getSupportedNetworks();
    const networkExists = supportedNetworks.some(n => n.name === network.toLowerCase());

    if (!networkExists) {
      return res.status(400).json({
        success: false,
        error: 'Unsupported network'
      });
    }

    // Get or create deposit address for this network
    let walletAddress = await WalletAddress.findOne({
      userId,
      network: network.toLowerCase()
    });

    if (!walletAddress) {
      // Generate new wallet address
      const wallet = blockchainService.generateWallet();

      walletAddress = await WalletAddress.create({
        userId,
        network: network.toLowerCase(),
        address: wallet.address,
        isVerified: true // Auto-verify generated addresses
      });
    }

    res.status(200).json({
      success: true,
      data: {
        network: network.toLowerCase(),
        address: walletAddress.address,
        qrCode: `ethereum:${walletAddress.address}` // Standard format for QR codes
      }
    });

  } catch (error) {
    logger.error('Error getting deposit address:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get deposit address'
    });
  }
};

// @desc    Estimate gas for transaction
// @route   POST /api/v1/wallet/estimate-gas
// @access  Private
const estimateGas = async (req, res) => {
  try {
    const { network, type, tokenAddress, amount } = req.body;

    try {
      // Create a sample transaction for gas estimation
      const transaction = {
        to: '0x0000000000000000000000000000000000000001', // Sample address
        value: tokenAddress === '0x0000000000000000000000000000000000000000' ?
               ethers.parseEther(amount || '0.01') : 0,
        data: tokenAddress !== '0x0000000000000000000000000000000000000000' ?
              '0xa9059cbb' + '0'.repeat(64) : '0x' // ERC-20 transfer function signature
      };

      const gasEstimate = await blockchainService.estimateGas(network.toLowerCase(), transaction);

      res.status(200).json({
        success: true,
        data: {
          network: network.toLowerCase(),
          ...gasEstimate
        }
      });

    } catch (error) {
      logger.error('Error during gas estimation:', error);

      // Return default estimates if estimation fails
      res.status(200).json({
        success: true,
        data: {
          network: network.toLowerCase(),
          gasLimit: '21000',
          gasPrice: '20000000000', // 20 gwei
          estimatedCost: '420000000000000', // 21000 * 20 gwei
          estimatedCostEth: '0.00042',
          note: 'Default estimates - actual costs may vary'
        }
      });
    }

  } catch (error) {
    logger.error('Error estimating gas:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to estimate gas'
    });
  }
};

module.exports = {
  getBalances,
  getTransactions,
  deposit,
  withdraw,
  getDepositAddress,
  estimateGas
};
