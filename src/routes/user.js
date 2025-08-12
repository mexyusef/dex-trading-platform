const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const {
  validateWalletAddress,
  validateKYCDocument,
  validateApiKeyCreation,
  validate2FA
} = require('../middleware/validation');
const userController = require('../controllers/userController');

const router = express.Router();

/**
 * @swagger
 * components:
 *   schemas:
 *     WalletAddress:
 *       type: object
 *       required:
 *         - network
 *         - address
 *       properties:
 *         network:
 *           type: string
 *           enum: [ethereum, bsc, polygon]
 *         address:
 *           type: string
 *           pattern: '^0x[a-fA-F0-9]{40}$'
 *     KYCDocument:
 *       type: object
 *       required:
 *         - type
 *         - url
 *       properties:
 *         type:
 *           type: string
 *           enum: [passport, drivers_license, national_id, proof_of_address]
 *         url:
 *           type: string
 *           format: uri
 *     ApiKey:
 *       type: object
 *       required:
 *         - name
 *         - permissions
 *       properties:
 *         name:
 *           type: string
 *         permissions:
 *           type: array
 *           items:
 *             type: string
 *             enum: [read, trade, withdraw]
 */

/**
 * @swagger
 * /api/v1/users/profile:
 *   put:
 *     summary: Update user profile
 *     tags: [User Management]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *     responses:
 *       200:
 *         description: Profile updated successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.put('/profile', protect, userController.updateProfile);

/**
 * @swagger
 * /api/v1/users/wallet-address:
 *   post:
 *     summary: Add wallet address
 *     tags: [User Management]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/WalletAddress'
 *     responses:
 *       200:
 *         description: Wallet address added successfully
 *       400:
 *         description: Validation error
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.post('/wallet-address', protect, validateWalletAddress, userController.addWalletAddress);

/**
 * @swagger
 * /api/v1/users/wallet-address/{addressId}:
 *   delete:
 *     summary: Remove wallet address
 *     tags: [User Management]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: addressId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Wallet address removed successfully
 *       401:
 *         description: Not authenticated
 *       404:
 *         description: Wallet address not found
 *       500:
 *         description: Server error
 */
router.delete('/wallet-address/:addressId', protect, userController.removeWalletAddress);

/**
 * @swagger
 * /api/v1/users/kyc/document:
 *   post:
 *     summary: Upload KYC document
 *     tags: [KYC]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/KYCDocument'
 *     responses:
 *       200:
 *         description: KYC document uploaded successfully
 *       400:
 *         description: Validation error
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.post('/kyc/document', protect, validateKYCDocument, userController.uploadKYCDocument);

/**
 * @swagger
 * /api/v1/users/kyc/status:
 *   get:
 *     summary: Get KYC status
 *     tags: [KYC]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: KYC status retrieved successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.get('/kyc/status', protect, userController.getKYCStatus);

/**
 * @swagger
 * /api/v1/users/api-keys:
 *   post:
 *     summary: Create API key
 *     tags: [API Keys]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ApiKey'
 *     responses:
 *       201:
 *         description: API key created successfully
 *       400:
 *         description: Validation error
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.post('/api-keys', protect, validateApiKeyCreation, userController.createApiKey);

/**
 * @swagger
 * /api/v1/users/api-keys:
 *   get:
 *     summary: Get user API keys
 *     tags: [API Keys]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: API keys retrieved successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.get('/api-keys', protect, userController.getApiKeys);

/**
 * @swagger
 * /api/v1/users/api-keys/{keyId}:
 *   delete:
 *     summary: Revoke API key
 *     tags: [API Keys]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: keyId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: API key revoked successfully
 *       401:
 *         description: Not authenticated
 *       404:
 *         description: API key not found
 *       500:
 *         description: Server error
 */
router.delete('/api-keys/:keyId', protect, userController.revokeApiKey);

/**
 * @swagger
 * /api/v1/users/2fa/enable:
 *   post:
 *     summary: Enable 2FA
 *     tags: [Two-Factor Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: 2FA setup initiated
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.post('/2fa/enable', protect, userController.enable2FA);

/**
 * @swagger
 * /api/v1/users/2fa/verify:
 *   post:
 *     summary: Verify 2FA setup
 *     tags: [Two-Factor Authentication]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - token
 *             properties:
 *               token:
 *                 type: string
 *                 pattern: '^[0-9]{6}$'
 *     responses:
 *       200:
 *         description: 2FA verified and enabled
 *       400:
 *         description: Invalid token
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.post('/2fa/verify', protect, validate2FA, userController.verify2FA);

/**
 * @swagger
 * /api/v1/users/2fa/disable:
 *   post:
 *     summary: Disable 2FA
 *     tags: [Two-Factor Authentication]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - token
 *             properties:
 *               token:
 *                 type: string
 *                 pattern: '^[0-9]{6}$'
 *     responses:
 *       200:
 *         description: 2FA disabled successfully
 *       400:
 *         description: Invalid token
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.post('/2fa/disable', protect, validate2FA, userController.disable2FA);

/**
 * @swagger
 * /api/v1/users/preferences:
 *   put:
 *     summary: Update user preferences
 *     tags: [User Management]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               currency:
 *                 type: string
 *               language:
 *                 type: string
 *               notifications:
 *                 type: object
 *                 properties:
 *                   email:
 *                     type: boolean
 *                   push:
 *                     type: boolean
 *                   sms:
 *                     type: boolean
 *     responses:
 *       200:
 *         description: Preferences updated successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.put('/preferences', protect, userController.updatePreferences);

/**
 * @swagger
 * /api/v1/users/activity:
 *   get:
 *     summary: Get user activity log
 *     tags: [User Management]
 *     security:
 *       - bearerAuth: []
 *     parameters:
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
 *         description: Activity log retrieved successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.get('/activity', protect, userController.getActivityLog);

/**
 * @swagger
 * /api/v1/users/2fa/status:
 *   get:
 *     summary: Get 2FA status and available methods
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: 2FA status retrieved successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.get('/2fa/status', protect, userController.get2FAStatus);

/**
 * @swagger
 * /api/v1/users/2fa/sms/send:
 *   post:
 *     summary: Send SMS 2FA code
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - phoneNumber
 *             properties:
 *               phoneNumber:
 *                 type: string
 *                 example: "+1234567890"
 *     responses:
 *       200:
 *         description: SMS code sent successfully
 *       400:
 *         description: Invalid phone number
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.post('/2fa/sms/send', protect, userController.sendSMS2FA);

/**
 * @swagger
 * /api/v1/users/2fa/sms/verify:
 *   post:
 *     summary: Verify SMS 2FA code
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - code
 *             properties:
 *               code:
 *                 type: string
 *                 example: "123456"
 *     responses:
 *       200:
 *         description: SMS code verified successfully
 *       400:
 *         description: Invalid or expired code
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.post('/2fa/sms/verify', protect, userController.verifySMS2FA);

/**
 * @swagger
 * /api/v1/users/2fa/email/send:
 *   post:
 *     summary: Send email 2FA code
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Email code sent successfully
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.post('/2fa/email/send', protect, userController.sendEmail2FA);

/**
 * @swagger
 * /api/v1/users/2fa/email/verify:
 *   post:
 *     summary: Verify email 2FA code
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - code
 *             properties:
 *               code:
 *                 type: string
 *                 example: "123456"
 *     responses:
 *       200:
 *         description: Email code verified successfully
 *       400:
 *         description: Invalid or expired code
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.post('/2fa/email/verify', protect, userController.verifyEmail2FA);

/**
 * @swagger
 * /api/v1/users/2fa/backup-codes/regenerate:
 *   post:
 *     summary: Regenerate backup codes
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - token
 *             properties:
 *               token:
 *                 type: string
 *                 example: "123456"
 *     responses:
 *       200:
 *         description: Backup codes regenerated successfully
 *       400:
 *         description: Invalid 2FA token
 *       401:
 *         description: Not authenticated
 *       500:
 *         description: Server error
 */
router.post('/2fa/backup-codes/regenerate', protect, validate2FA, userController.regenerateBackupCodes);

module.exports = router;
