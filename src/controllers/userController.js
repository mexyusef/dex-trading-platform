const User = require('../models/User');
const WalletAddress = require('../models/WalletAddress');
const ApiKey = require('../models/ApiKey');
const ActivityLog = require('../models/ActivityLog');
const logger = require('../utils/logger');
const kycAmlService = require('../services/kycAmlService');
const twoFactorService = require('../services/twoFactorService');
const crypto = require('crypto');

// @desc    Update user profile
// @route   PUT /api/v1/users/profile
// @access  Private
const updateProfile = async (req, res) => {
  try {
    const { firstName, lastName, phone, dateOfBirth } = req.body;
    const userId = req.user._id;

    const updateData = {};
    if (firstName) updateData.firstName = firstName;
    if (lastName) updateData.lastName = lastName;
    if (phone) updateData.phone = phone;
    if (dateOfBirth) updateData.dateOfBirth = new Date(dateOfBirth);

    const user = await User.findByIdAndUpdate(
      userId,
      updateData,
      { new: true, runValidators: true }
    ).select('-password -twoFactorSecret');

    // Log activity
    await ActivityLog.create({
      userId,
      action: 'profile_updated',
      details: { updatedFields: Object.keys(updateData) },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent')
    });

    logger.info(`Profile updated for user ${req.user.email}`);

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: { user }
    });

  } catch (error) {
    logger.error('Error updating profile:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update profile'
    });
  }
};

// @desc    Add wallet address
// @route   POST /api/v1/users/wallet-address
// @access  Private
const addWalletAddress = async (req, res) => {
  try {
    const { network, address } = req.body;
    const userId = req.user._id;

    // Check if address already exists for this user
    const existingAddress = await WalletAddress.findOne({ userId, address });
    if (existingAddress) {
      return res.status(400).json({
        success: false,
        error: 'Wallet address already added'
      });
    }

    const walletAddress = await WalletAddress.create({
      userId,
      network,
      address,
      isVerified: false
    });

    // Log activity
    await ActivityLog.create({
      userId,
      action: 'wallet_address_added',
      details: { network, address },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent')
    });

    logger.info(`Wallet address added for user ${req.user.email}: ${address}`);

    res.status(201).json({
      success: true,
      message: 'Wallet address added successfully',
      data: { walletAddress }
    });

  } catch (error) {
    logger.error('Error adding wallet address:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to add wallet address'
    });
  }
};

// @desc    Remove wallet address
// @route   DELETE /api/v1/users/wallet-address/:addressId
// @access  Private
const removeWalletAddress = async (req, res) => {
  try {
    const { addressId } = req.params;
    const userId = req.user._id;

    const walletAddress = await WalletAddress.findOneAndDelete({
      _id: addressId,
      userId
    });

    if (!walletAddress) {
      return res.status(404).json({
        success: false,
        error: 'Wallet address not found'
      });
    }

    // Log activity
    await ActivityLog.create({
      userId,
      action: 'wallet_address_removed',
      details: { network: walletAddress.network, address: walletAddress.address },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent')
    });

    logger.info(`Wallet address removed for user ${req.user.email}: ${walletAddress.address}`);

    res.status(200).json({
      success: true,
      message: 'Wallet address removed successfully'
    });

  } catch (error) {
    logger.error('Error removing wallet address:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to remove wallet address'
    });
  }
};

// @desc    Upload KYC document
// @route   POST /api/v1/users/kyc/document
// @access  Private
const uploadKYCDocument = async (req, res) => {
  try {
    const { type, url } = req.body;
    const userId = req.user._id;

    // Validate document type
    const validTypes = ['passport', 'drivers_license', 'national_id', 'proof_of_address'];
    if (!validTypes.includes(type)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid document type'
      });
    }

    // Update user's KYC documents
    const user = await User.findById(userId);
    if (!user.kycDocuments) {
      user.kycDocuments = [];
    }

    // Remove existing document of the same type
    user.kycDocuments = user.kycDocuments.filter(doc => doc.type !== type);

    // Add new document
    const document = {
      type,
      url,
      status: 'pending',
      uploadedAt: new Date()
    };

    user.kycDocuments.push(document);

    // Update KYC status to pending if not already approved
    if (user.kycStatus !== 'approved') {
      user.kycStatus = 'pending';
    }

    await user.save();

    // Trigger automated KYC verification if all required documents are uploaded
    const requiredDocs = ['passport', 'proof_of_address'];
    const uploadedTypes = user.kycDocuments.map(doc => doc.type);
    const hasAllRequired = requiredDocs.every(type => uploadedTypes.includes(type));

    if (hasAllRequired) {
      try {
        // Perform automated KYC verification
        const verificationResult = await kycAmlService.performKYCVerification(userId, user.kycDocuments);

        // Update user with verification result
        await User.findByIdAndUpdate(userId, {
          kycStatus: verificationResult.status,
          riskScore: verificationResult.riskScore,
          kycLevel: kycAmlService.determineKYCLevel(verificationResult)
        });

        logger.info(`Automated KYC verification completed for user ${req.user.email}: ${verificationResult.status}`);
      } catch (verificationError) {
        logger.error('Error in automated KYC verification:', verificationError);
        // Continue with document upload even if verification fails
      }
    }

    // Log activity
    await ActivityLog.create({
      userId,
      action: 'kyc_document_uploaded',
      details: { type, hasAllRequired },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent')
    });

    logger.info(`KYC document uploaded for user ${req.user.email}: ${type}`);

    res.status(200).json({
      success: true,
      message: 'KYC document uploaded successfully',
      data: {
        kycStatus: user.kycStatus,
        documents: user.kycDocuments,
        autoVerificationTriggered: hasAllRequired
      }
    });

  } catch (error) {
    logger.error('Error uploading KYC document:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to upload KYC document'
    });
  }
};

// @desc    Get KYC status
// @route   GET /api/v1/users/kyc/status
// @access  Private
const getKYCStatus = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .select('kycStatus kycDocuments kycLevel');

    res.status(200).json({
      success: true,
      data: {
        kycStatus: user.kycStatus,
        kycLevel: user.kycLevel,
        documents: user.kycDocuments || [],
        requiredDocuments: ['passport', 'proof_of_address']
      }
    });

  } catch (error) {
    logger.error('Error getting KYC status:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get KYC status'
    });
  }
};

// @desc    Create API key
// @route   POST /api/v1/users/api-keys
// @access  Private
const createApiKey = async (req, res) => {
  try {
    const { name, permissions } = req.body;
    const userId = req.user._id;

    // Generate API key and secret
    const apiKey = crypto.randomBytes(32).toString('hex');
    const apiSecret = crypto.randomBytes(32).toString('hex');

    const newApiKey = await ApiKey.create({
      userId,
      name,
      apiKey,
      apiSecret: crypto.createHash('sha256').update(apiSecret).digest('hex'),
      permissions,
      isActive: true
    });

    // Log activity
    await ActivityLog.create({
      userId,
      action: 'api_key_created',
      details: { name, permissions },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent')
    });

    logger.info(`API key created for user ${req.user.email}: ${name}`);

    res.status(201).json({
      success: true,
      message: 'API key created successfully',
      data: {
        apiKey,
        apiSecret, // Only returned once during creation
        name,
        permissions,
        createdAt: newApiKey.createdAt
      }
    });

  } catch (error) {
    logger.error('Error creating API key:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create API key'
    });
  }
};

// @desc    Get user API keys
// @route   GET /api/v1/users/api-keys
// @access  Private
const getApiKeys = async (req, res) => {
  try {
    const userId = req.user._id;

    const apiKeys = await ApiKey.find({ userId })
      .select('-apiSecret')
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      data: { apiKeys }
    });

  } catch (error) {
    logger.error('Error getting API keys:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get API keys'
    });
  }
};

// @desc    Revoke API key
// @route   DELETE /api/v1/users/api-keys/:keyId
// @access  Private
const revokeApiKey = async (req, res) => {
  try {
    const { keyId } = req.params;
    const userId = req.user._id;

    const apiKey = await ApiKey.findOneAndUpdate(
      { _id: keyId, userId },
      { isActive: false, revokedAt: new Date() },
      { new: true }
    );

    if (!apiKey) {
      return res.status(404).json({
        success: false,
        error: 'API key not found'
      });
    }

    // Log activity
    await ActivityLog.create({
      userId,
      action: 'api_key_revoked',
      details: { name: apiKey.name },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent')
    });

    logger.info(`API key revoked for user ${req.user.email}: ${apiKey.name}`);

    res.status(200).json({
      success: true,
      message: 'API key revoked successfully'
    });

  } catch (error) {
    logger.error('Error revoking API key:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to revoke API key'
    });
  }
};

// @desc    Enable 2FA
// @route   POST /api/v1/users/2fa/enable
// @access  Private
const enable2FA = async (req, res) => {
  try {
    const userId = req.user._id;
    const userEmail = req.user.email;

    const result = await twoFactorService.generateTOTPSecret(userId, userEmail);

    res.status(200).json({
      success: true,
      message: '2FA setup initiated',
      data: {
        secret: result.secret,
        qrCode: result.qrCode,
        manualEntryKey: result.manualEntryKey,
        backupCodes: result.backupCodes
      }
    });

  } catch (error) {
    logger.error('Error enabling 2FA:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to enable 2FA'
    });
  }
};

// @desc    Verify 2FA setup
// @route   POST /api/v1/users/2fa/verify
// @access  Private
const verify2FA = async (req, res) => {
  try {
    const { token } = req.body;
    const userId = req.user._id;

    const result = await twoFactorService.verifyAndEnableTOTP(userId, token);

    res.status(200).json({
      success: true,
      message: '2FA verified and enabled successfully',
      data: {
        backupCodes: result.backupCodes
      }
    });

  } catch (error) {
    logger.error('Error verifying 2FA:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to verify 2FA'
    });
  }
};

// @desc    Disable 2FA
// @route   POST /api/v1/users/2fa/disable
// @access  Private
const disable2FA = async (req, res) => {
  try {
    const { token } = req.body;
    const userId = req.user._id;

    await twoFactorService.disable2FA(userId, token);

    res.status(200).json({
      success: true,
      message: '2FA disabled successfully'
    });

  } catch (error) {
    logger.error('Error disabling 2FA:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to disable 2FA'
    });
  }
};

// @desc    Update user preferences
// @route   PUT /api/v1/users/preferences
// @access  Private
const updatePreferences = async (req, res) => {
  try {
    const { currency, language, notifications } = req.body;
    const userId = req.user._id;

    const updateData = {};
    if (currency) updateData['preferences.currency'] = currency;
    if (language) updateData['preferences.language'] = language;
    if (notifications) updateData['preferences.notifications'] = notifications;

    const user = await User.findByIdAndUpdate(
      userId,
      updateData,
      { new: true, runValidators: true }
    ).select('preferences');

    // Log activity
    await ActivityLog.create({
      userId,
      action: 'preferences_updated',
      details: { updatedFields: Object.keys(updateData) },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent')
    });

    logger.info(`Preferences updated for user ${req.user.email}`);

    res.status(200).json({
      success: true,
      message: 'Preferences updated successfully',
      data: { preferences: user.preferences }
    });

  } catch (error) {
    logger.error('Error updating preferences:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update preferences'
    });
  }
};

// @desc    Get user activity log
// @route   GET /api/v1/users/activity
// @access  Private
const getActivityLog = async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const userId = req.user._id;

    const pageNum = parseInt(page);
    const limitNum = Math.min(parseInt(limit), 100);
    const skip = (pageNum - 1) * limitNum;

    const activities = await ActivityLog.find({ userId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .select('-userId');

    const total = await ActivityLog.countDocuments({ userId });

    res.status(200).json({
      success: true,
      data: {
        activities,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          pages: Math.ceil(total / limitNum)
        }
      }
    });

  } catch (error) {
    logger.error('Error getting activity log:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get activity log'
    });
  }
};

// @desc    Get 2FA status and available methods
// @route   GET /api/v1/users/2fa/status
// @access  Private
const get2FAStatus = async (req, res) => {
  try {
    const userId = req.user._id;
    const status = await twoFactorService.get2FAStatus(userId);

    res.status(200).json({
      success: true,
      data: status
    });

  } catch (error) {
    logger.error('Error getting 2FA status:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get 2FA status'
    });
  }
};

// @desc    Send SMS 2FA code
// @route   POST /api/v1/users/2fa/sms/send
// @access  Private
const sendSMS2FA = async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    const userId = req.user._id;

    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        error: 'Phone number is required'
      });
    }

    const result = await twoFactorService.sendSMSCode(userId, phoneNumber);

    res.status(200).json({
      success: true,
      message: 'SMS code sent successfully',
      data: {
        expiresAt: result.expiresAt
      }
    });

  } catch (error) {
    logger.error('Error sending SMS 2FA:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to send SMS code'
    });
  }
};

// @desc    Verify SMS 2FA code
// @route   POST /api/v1/users/2fa/sms/verify
// @access  Private
const verifySMS2FA = async (req, res) => {
  try {
    const { code } = req.body;
    const userId = req.user._id;

    const result = await twoFactorService.verifySMSCode(userId, code);

    res.status(200).json({
      success: true,
      message: 'SMS code verified successfully',
      data: result
    });

  } catch (error) {
    logger.error('Error verifying SMS 2FA:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to verify SMS code'
    });
  }
};

// @desc    Send email 2FA code
// @route   POST /api/v1/users/2fa/email/send
// @access  Private
const sendEmail2FA = async (req, res) => {
  try {
    const userId = req.user._id;
    const email = req.user.email;

    const result = await twoFactorService.sendEmailCode(userId, email);

    res.status(200).json({
      success: true,
      message: 'Email code sent successfully',
      data: {
        expiresAt: result.expiresAt
      }
    });

  } catch (error) {
    logger.error('Error sending email 2FA:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to send email code'
    });
  }
};

// @desc    Verify email 2FA code
// @route   POST /api/v1/users/2fa/email/verify
// @access  Private
const verifyEmail2FA = async (req, res) => {
  try {
    const { code } = req.body;
    const userId = req.user._id;

    const result = await twoFactorService.verifyEmailCode(userId, code);

    res.status(200).json({
      success: true,
      message: 'Email code verified successfully',
      data: result
    });

  } catch (error) {
    logger.error('Error verifying email 2FA:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to verify email code'
    });
  }
};

// @desc    Regenerate backup codes
// @route   POST /api/v1/users/2fa/backup-codes/regenerate
// @access  Private
const regenerateBackupCodes = async (req, res) => {
  try {
    const { token } = req.body;
    const userId = req.user._id;

    const result = await twoFactorService.regenerateBackupCodes(userId, token);

    res.status(200).json({
      success: true,
      message: 'Backup codes regenerated successfully',
      data: {
        backupCodes: result.backupCodes
      }
    });

  } catch (error) {
    logger.error('Error regenerating backup codes:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to regenerate backup codes'
    });
  }
};

module.exports = {
  updateProfile,
  addWalletAddress,
  removeWalletAddress,
  uploadKYCDocument,
  getKYCStatus,
  createApiKey,
  getApiKeys,
  revokeApiKey,
  enable2FA,
  verify2FA,
  disable2FA,
  updatePreferences,
  getActivityLog,
  get2FAStatus,
  sendSMS2FA,
  verifySMS2FA,
  sendEmail2FA,
  verifyEmail2FA,
  regenerateBackupCodes
};
