const express = require('express');
const { protect, requireKYC } = require('../middleware/auth');
const { validateWalletAddress } = require('../middleware/validation');
const walletController = require('../controllers/walletController');

const router = express.Router();

/**
 * @swagger
 * /api/v1/wallet/balances:
 *   get:
 *     summary: Get user wallet balances
 *     tags: [Wallet]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: network
 *         schema:
 *           type: string
 *           enum: [ethereum, bsc, polygon]
 *         description: Filter by network
 *     responses:
 *       200:
 *         description: Wallet balances retrieved successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.get('/balances', protect, walletController.getBalances);

/**
 * @swagger
 * /api/v1/wallet/transactions:
 *   get:
 *     summary: Get wallet transaction history
 *     tags: [Wallet]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: network
 *         schema:
 *           type: string
 *           enum: [ethereum, bsc, polygon]
 *         description: Filter by network
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *           enum: [deposit, withdraw, trade]
 *         description: Transaction type
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           minimum: 1
 *         description: Page number
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *         description: Number of items per page
 *     responses:
 *       200:
 *         description: Transaction history retrieved successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.get('/transactions', protect, walletController.getTransactions);

/**
 * @swagger
 * /api/v1/wallet/deposit:
 *   post:
 *     summary: Initiate deposit
 *     tags: [Wallet]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - network
 *               - tokenAddress
 *               - amount
 *             properties:
 *               network:
 *                 type: string
 *                 enum: [ethereum, bsc, polygon]
 *               tokenAddress:
 *                 type: string
 *               amount:
 *                 type: string
 *     responses:
 *       200:
 *         description: Deposit initiated successfully
 *       401:
 *         description: Not authenticated
 *       403:
 *         description: Insufficient KYC verification
 *       500:
 *         description: Server error
 */
router.post('/deposit', protect, requireKYC(1), walletController.deposit);

/**
 * @swagger
 * /api/v1/wallet/withdraw:
 *   post:
 *     summary: Initiate withdrawal
 *     tags: [Wallet]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - network
 *               - tokenAddress
 *               - amount
 *               - toAddress
 *             properties:
 *               network:
 *                 type: string
 *                 enum: [ethereum, bsc, polygon]
 *               tokenAddress:
 *                 type: string
 *               amount:
 *                 type: string
 *               toAddress:
 *                 type: string
 *     responses:
 *       200:
 *         description: Withdrawal initiated successfully
 *       401:
 *         description: Not authenticated
 *       403:
 *         description: Insufficient KYC verification
 *       500:
 *         description: Server error
 */
router.post('/withdraw', protect, requireKYC(2), walletController.withdraw);

/**
 * @swagger
 * /api/v1/wallet/deposit-address:
 *   get:
 *     summary: Get deposit address for user
 *     tags: [Wallet]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: network
 *         required: true
 *         schema:
 *           type: string
 *           enum: [ethereum, bsc, polygon]
 *         description: Network to get deposit address for
 *     responses:
 *       200:
 *         description: Deposit address retrieved successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.get('/deposit-address', protect, walletController.getDepositAddress);

/**
 * @swagger
 * /api/v1/wallet/estimate-gas:
 *   post:
 *     summary: Estimate gas for transaction
 *     tags: [Wallet]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - network
 *               - type
 *             properties:
 *               network:
 *                 type: string
 *                 enum: [ethereum, bsc, polygon]
 *               type:
 *                 type: string
 *                 enum: [deposit, withdraw, trade]
 *               tokenAddress:
 *                 type: string
 *               amount:
 *                 type: string
 *     responses:
 *       200:
 *         description: Gas estimation retrieved successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.post('/estimate-gas', protect, walletController.estimateGas);

module.exports = router;
