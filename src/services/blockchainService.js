const { ethers } = require('ethers');
const Web3 = require('web3');
const logger = require('../utils/logger');

class BlockchainService {
  constructor() {
    this.providers = new Map();
    this.web3Instances = new Map();
    this.contracts = new Map();
    this.networkConfigs = {
      ethereum: {
        name: 'Ethereum Mainnet',
        chainId: 1,
        rpcUrl: process.env.ETHEREUM_RPC_URL || 'https://mainnet.infura.io/v3/YOUR_PROJECT_ID',
        explorerUrl: 'https://etherscan.io',
        nativeCurrency: {
          name: 'Ether',
          symbol: 'ETH',
          decimals: 18
        },
        tokens: {
          USDT: {
            address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
            decimals: 6,
            symbol: 'USDT',
            name: 'Tether USD'
          },
          USDC: {
            address: '0xA0b86a33E6441b8e776f89d2b5B977c737C0b8e8',
            decimals: 6,
            symbol: 'USDC',
            name: 'USD Coin'
          },
          WBTC: {
            address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
            decimals: 8,
            symbol: 'WBTC',
            name: 'Wrapped Bitcoin'
          }
        }
      },
      bsc: {
        name: 'Binance Smart Chain',
        chainId: 56,
        rpcUrl: process.env.BSC_RPC_URL || 'https://bsc-dataseed1.binance.org',
        explorerUrl: 'https://bscscan.com',
        nativeCurrency: {
          name: 'BNB',
          symbol: 'BNB',
          decimals: 18
        },
        tokens: {
          USDT: {
            address: '0x55d398326f99059fF775485246999027B3197955',
            decimals: 18,
            symbol: 'USDT',
            name: 'Tether USD'
          },
          USDC: {
            address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
            decimals: 18,
            symbol: 'USDC',
            name: 'USD Coin'
          },
          BTCB: {
            address: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c',
            decimals: 18,
            symbol: 'BTCB',
            name: 'Bitcoin BEP20'
          }
        }
      },
      polygon: {
        name: 'Polygon',
        chainId: 137,
        rpcUrl: process.env.POLYGON_RPC_URL || 'https://polygon-rpc.com',
        explorerUrl: 'https://polygonscan.com',
        nativeCurrency: {
          name: 'MATIC',
          symbol: 'MATIC',
          decimals: 18
        },
        tokens: {
          USDT: {
            address: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F',
            decimals: 6,
            symbol: 'USDT',
            name: 'Tether USD'
          },
          USDC: {
            address: '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174',
            decimals: 6,
            symbol: 'USDC',
            name: 'USD Coin'
          },
          WBTC: {
            address: '0x1BFD67037B42Cf73acF2047067bd4F2C47D9BfD6',
            decimals: 8,
            symbol: 'WBTC',
            name: 'Wrapped Bitcoin'
          }
        }
      }
    };
  }

  async initialize() {
    try {
      // Initialize providers for each network
      for (const [network, config] of Object.entries(this.networkConfigs)) {
        // Ethers.js provider
        const provider = new ethers.JsonRpcProvider(config.rpcUrl);
        this.providers.set(network, provider);

        // Web3 instance
        const web3 = new Web3(config.rpcUrl);
        this.web3Instances.set(network, web3);

        logger.info(`Initialized blockchain service for ${config.name}`);
      }

      // Load contract ABIs and addresses
      await this.loadContracts();

      logger.info('Blockchain service initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize blockchain service:', error);
      throw error;
    }
  }

  async loadContracts() {
    // ERC-20 Token ABI (simplified)
    const erc20Abi = [
      'function name() view returns (string)',
      'function symbol() view returns (string)',
      'function decimals() view returns (uint8)',
      'function totalSupply() view returns (uint256)',
      'function balanceOf(address owner) view returns (uint256)',
      'function transfer(address to, uint256 amount) returns (bool)',
      'function transferFrom(address from, address to, uint256 amount) returns (bool)',
      'function approve(address spender, uint256 amount) returns (bool)',
      'function allowance(address owner, address spender) view returns (uint256)',
      'event Transfer(address indexed from, address indexed to, uint256 value)',
      'event Approval(address indexed owner, address indexed spender, uint256 value)'
    ];

    this.contracts.set('erc20', { abi: erc20Abi });

    // DEX Router ABI (Uniswap V2 style - simplified)
    const dexRouterAbi = [
      'function swapExactTokensForTokens(uint amountIn, uint amountOutMin, address[] calldata path, address to, uint deadline) external returns (uint[] memory amounts)',
      'function swapTokensForExactTokens(uint amountOut, uint amountInMax, address[] calldata path, address to, uint deadline) external returns (uint[] memory amounts)',
      'function getAmountsOut(uint amountIn, address[] calldata path) external view returns (uint[] memory amounts)',
      'function getAmountsIn(uint amountOut, address[] calldata path) external view returns (uint[] memory amounts)'
    ];

    this.contracts.set('dexRouter', { abi: dexRouterAbi });
  }

  getProvider(network) {
    const provider = this.providers.get(network);
    if (!provider) {
      throw new Error(`Provider not found for network: ${network}`);
    }
    return provider;
  }

  getWeb3(network) {
    const web3 = this.web3Instances.get(network);
    if (!web3) {
      throw new Error(`Web3 instance not found for network: ${network}`);
    }
    return web3;
  }

  getContract(contractType, address, network) {
    const contractInfo = this.contracts.get(contractType);
    if (!contractInfo) {
      throw new Error(`Contract type not found: ${contractType}`);
    }

    const provider = this.getProvider(network);
    return new ethers.Contract(address, contractInfo.abi, provider);
  }

  // Get token information
  async getTokenInfo(tokenAddress, network) {
    try {
      const contract = this.getContract('erc20', tokenAddress, network);
      
      const [name, symbol, decimals, totalSupply] = await Promise.all([
        contract.name(),
        contract.symbol(),
        contract.decimals(),
        contract.totalSupply()
      ]);

      return {
        address: tokenAddress,
        name,
        symbol,
        decimals: Number(decimals),
        totalSupply: totalSupply.toString(),
        network
      };
    } catch (error) {
      logger.error(`Error getting token info for ${tokenAddress} on ${network}:`, error);
      throw error;
    }
  }

  // Get token balance for an address
  async getTokenBalance(tokenAddress, walletAddress, network) {
    try {
      if (tokenAddress === ethers.ZeroAddress || tokenAddress.toLowerCase() === '0x0000000000000000000000000000000000000000') {
        // Native token balance
        const provider = this.getProvider(network);
        const balance = await provider.getBalance(walletAddress);
        return balance.toString();
      } else {
        // ERC-20 token balance
        const contract = this.getContract('erc20', tokenAddress, network);
        const balance = await contract.balanceOf(walletAddress);
        return balance.toString();
      }
    } catch (error) {
      logger.error(`Error getting token balance for ${tokenAddress} on ${network}:`, error);
      throw error;
    }
  }

  // Get multiple token balances for an address
  async getWalletBalances(walletAddress, tokenAddresses, network) {
    try {
      const balances = await Promise.allSettled(
        tokenAddresses.map(async (tokenAddress) => {
          const balance = await this.getTokenBalance(tokenAddress, walletAddress, network);
          const tokenInfo = await this.getTokenInfo(tokenAddress, network);
          
          return {
            ...tokenInfo,
            balance,
            formattedBalance: ethers.formatUnits(balance, tokenInfo.decimals)
          };
        })
      );

      return balances
        .filter(result => result.status === 'fulfilled')
        .map(result => result.value);
    } catch (error) {
      logger.error(`Error getting wallet balances for ${walletAddress} on ${network}:`, error);
      throw error;
    }
  }

  // Estimate gas for a transaction
  async estimateGas(transaction, network) {
    try {
      const provider = this.getProvider(network);
      const gasEstimate = await provider.estimateGas(transaction);
      
      // Get current gas price
      const feeData = await provider.getFeeData();
      
      return {
        gasLimit: gasEstimate.toString(),
        gasPrice: feeData.gasPrice?.toString() || '0',
        maxFeePerGas: feeData.maxFeePerGas?.toString() || '0',
        maxPriorityFeePerGas: feeData.maxPriorityFeePerGas?.toString() || '0',
        estimatedCost: (gasEstimate * (feeData.gasPrice || 0n)).toString()
      };
    } catch (error) {
      logger.error(`Error estimating gas on ${network}:`, error);
      throw error;
    }
  }

  // Get transaction receipt
  async getTransactionReceipt(txHash, network) {
    try {
      const provider = this.getProvider(network);
      const receipt = await provider.getTransactionReceipt(txHash);
      
      if (!receipt) {
        return null;
      }

      return {
        transactionHash: receipt.hash,
        blockNumber: receipt.blockNumber,
        blockHash: receipt.blockHash,
        gasUsed: receipt.gasUsed.toString(),
        effectiveGasPrice: receipt.gasPrice?.toString() || '0',
        status: receipt.status === 1 ? 'success' : 'failed',
        from: receipt.from,
        to: receipt.to,
        logs: receipt.logs
      };
    } catch (error) {
      logger.error(`Error getting transaction receipt for ${txHash} on ${network}:`, error);
      throw error;
    }
  }

  // Wait for transaction confirmation
  async waitForTransaction(txHash, network, confirmations = 1) {
    try {
      const provider = this.getProvider(network);
      const receipt = await provider.waitForTransaction(txHash, confirmations);
      
      return this.getTransactionReceipt(txHash, network);
    } catch (error) {
      logger.error(`Error waiting for transaction ${txHash} on ${network}:`, error);
      throw error;
    }
  }

  // Validate wallet address
  isValidAddress(address) {
    try {
      return ethers.isAddress(address);
    } catch (error) {
      return false;
    }
  }

  // Get current block number
  async getCurrentBlock(network) {
    try {
      const provider = this.getProvider(network);
      return await provider.getBlockNumber();
    } catch (error) {
      logger.error(`Error getting current block for ${network}:`, error);
      throw error;
    }
  }

  // Get network information
  getNetworkInfo(network) {
    return this.networkConfigs[network] || null;
  }

  // Get all supported networks
  getSupportedNetworks() {
    return Object.keys(this.networkConfigs);
  }

  // Format token amount
  formatTokenAmount(amount, decimals) {
    return ethers.formatUnits(amount, decimals);
  }

  // Parse token amount
  parseTokenAmount(amount, decimals) {
    return ethers.parseUnits(amount, decimals);
  }

  // Get token price from DEX (simplified implementation)
  async getTokenPrice(tokenAddress, network, baseTokenAddress = null) {
    try {
      // This is a simplified implementation
      // In production, you would integrate with price oracles or DEX routers
      
      // For now, return mock data
      return {
        price: '1.0',
        baseToken: baseTokenAddress || this.networkConfigs[network].nativeCurrency.symbol,
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      logger.error(`Error getting token price for ${tokenAddress} on ${network}:`, error);
      throw error;
    }
  }

  // Monitor address for transactions
  async monitorAddress(address, network, callback) {
    try {
      const provider = this.getProvider(network);

      // Listen for incoming transactions
      provider.on('block', async (blockNumber) => {
        try {
          const block = await provider.getBlock(blockNumber, true);

          if (block && block.transactions) {
            for (const tx of block.transactions) {
              if (tx.to === address || tx.from === address) {
                callback({
                  type: 'transaction',
                  transaction: tx,
                  blockNumber,
                  network
                });
              }
            }
          }
        } catch (error) {
          logger.error(`Error processing block ${blockNumber} for address monitoring:`, error);
        }
      });

      logger.info(`Started monitoring address ${address} on ${network}`);
    } catch (error) {
      logger.error(`Error setting up address monitoring for ${address} on ${network}:`, error);
      throw error;
    }
  }

  // Get all token balances for an address
  async getAllTokenBalances(network, address) {
    try {
      const config = this.networkConfigs[network];
      if (!config) {
        throw new Error(`Network ${network} not supported`);
      }

      const balances = [];

      // Get native token balance
      const nativeBalance = await this.getBalance(address, network);
      balances.push({
        ...nativeBalance,
        isNative: true,
        tokenAddress: '0x0000000000000000000000000000000000000000'
      });

      // Get token balances
      if (config.tokens) {
        for (const [symbol, tokenConfig] of Object.entries(config.tokens)) {
          try {
            const tokenBalance = await this.getTokenBalance(tokenConfig.address, address, network);
            balances.push({
              ...tokenBalance,
              symbol,
              name: tokenConfig.name,
              isNative: false,
              tokenAddress: tokenConfig.address
            });
          } catch (error) {
            logger.warn(`Failed to get ${symbol} balance on ${network}:`, error);
          }
        }
      }

      return balances;
    } catch (error) {
      logger.error(`Error getting all token balances for ${address} on ${network}:`, error);
      throw error;
    }
  }

  // Get supported networks with token information
  getSupportedNetworks() {
    return Object.keys(this.networkConfigs).map(network => ({
      name: network,
      displayName: this.networkConfigs[network].name,
      chainId: this.networkConfigs[network].chainId,
      nativeCurrency: this.networkConfigs[network].nativeCurrency,
      explorerUrl: this.networkConfigs[network].explorerUrl,
      tokens: this.networkConfigs[network].tokens ? Object.keys(this.networkConfigs[network].tokens) : []
    }));
  }

  // Get network status
  async getNetworkStatus(network) {
    try {
      const provider = this.getProvider(network);
      const [blockNumber, feeData] = await Promise.all([
        provider.getBlockNumber(),
        provider.getFeeData()
      ]);

      return {
        network,
        status: 'online',
        blockNumber,
        gasPrice: feeData.gasPrice?.toString() || '0',
        gasPriceGwei: feeData.gasPrice ? ethers.formatUnits(feeData.gasPrice, 'gwei') : '0',
        maxFeePerGas: feeData.maxFeePerGas?.toString() || '0',
        maxPriorityFeePerGas: feeData.maxPriorityFeePerGas?.toString() || '0'
      };
    } catch (error) {
      logger.error(`Error getting network status for ${network}:`, error);
      return {
        network,
        status: 'offline',
        error: error.message
      };
    }
  }

  // Generate new wallet
  generateWallet() {
    try {
      const wallet = ethers.Wallet.createRandom();
      return {
        address: wallet.address,
        privateKey: wallet.privateKey,
        mnemonic: wallet.mnemonic?.phrase
      };
    } catch (error) {
      logger.error('Error generating wallet:', error);
      throw error;
    }
  }

  // Validate address format
  isValidAddress(address) {
    return ethers.isAddress(address);
  }
}

module.exports = BlockchainService;
