const speakeasy = require('speakeasy');
const qrcode = require('qrcode');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const twilio = require('twilio');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');
const logger = require('../utils/logger');

class TwoFactorService {
  constructor() {
    this.emailTransporter = this.initializeEmailTransporter();
    this.smsClient = this.initializeSMSClient();
    this.backupCodes = new Map(); // In production, store in database
  }

  initializeEmailTransporter() {
    if (process.env.EMAIL_SERVICE && process.env.EMAIL_USER && process.env.EMAIL_PASS) {
      return nodemailer.createTransporter({
        service: process.env.EMAIL_SERVICE,
        auth: {
          user: process.env.EMAIL_USER,
          pass: process.env.EMAIL_PASS
        }
      });
    }
    return null;
  }

  initializeSMSClient() {
    if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
      return twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    }
    return null;
  }

  /**
   * Generate TOTP secret for authenticator apps
   */
  async generateTOTPSecret(userId, userEmail) {
    try {
      const secret = speakeasy.generateSecret({
        name: `DEX Trading Platform (${userEmail})`,
        issuer: 'DEX Trading Platform',
        length: 32
      });

      // Store secret temporarily (user needs to verify before enabling)
      await User.findByIdAndUpdate(userId, {
        twoFactorSecret: secret.base32,
        twoFactorEnabled: false,
        twoFactorMethod: 'totp'
      });

      // Generate QR code
      const qrCodeUrl = await qrcode.toDataURL(secret.otpauth_url);

      // Generate backup codes
      const backupCodes = this.generateBackupCodes();
      this.backupCodes.set(userId.toString(), backupCodes);

      logger.info(`TOTP secret generated for user: ${userEmail}`);

      return {
        secret: secret.base32,
        qrCode: qrCodeUrl,
        manualEntryKey: secret.base32,
        backupCodes
      };

    } catch (error) {
      logger.error('Error generating TOTP secret:', error);
      throw error;
    }
  }

  /**
   * Verify TOTP token and enable 2FA
   */
  async verifyAndEnableTOTP(userId, token) {
    try {
      const user = await User.findById(userId);
      if (!user || !user.twoFactorSecret) {
        throw new Error('2FA setup not initiated');
      }

      const verified = speakeasy.totp.verify({
        secret: user.twoFactorSecret,
        encoding: 'base32',
        token,
        window: 2 // Allow 2 time steps (60 seconds) tolerance
      });

      if (!verified) {
        throw new Error('Invalid 2FA token');
      }

      // Enable 2FA
      await User.findByIdAndUpdate(userId, {
        twoFactorEnabled: true,
        twoFactorVerifiedAt: new Date()
      });

      // Log activity
      await ActivityLog.create({
        userId,
        action: '2fa_enabled',
        details: { method: 'totp' },
        severity: 'medium',
        category: 'authentication'
      });

      logger.info(`2FA enabled for user: ${user.email}`);

      return {
        success: true,
        backupCodes: this.backupCodes.get(userId.toString()) || []
      };

    } catch (error) {
      logger.error('Error verifying TOTP:', error);
      throw error;
    }
  }

  /**
   * Verify TOTP token for authentication
   */
  async verifyTOTP(userId, token) {
    try {
      const user = await User.findById(userId);
      if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
        throw new Error('2FA not enabled');
      }

      // Check if it's a backup code
      if (await this.verifyBackupCode(userId, token)) {
        return { success: true, method: 'backup_code' };
      }

      // Verify TOTP token
      const verified = speakeasy.totp.verify({
        secret: user.twoFactorSecret,
        encoding: 'base32',
        token,
        window: 2
      });

      if (!verified) {
        // Log failed attempt
        await ActivityLog.create({
          userId,
          action: '2fa_failed',
          details: { method: 'totp', token: token.substring(0, 2) + '****' },
          severity: 'medium',
          category: 'authentication'
        });

        throw new Error('Invalid 2FA token');
      }

      return { success: true, method: 'totp' };

    } catch (error) {
      logger.error('Error verifying TOTP:', error);
      throw error;
    }
  }

  /**
   * Send SMS-based 2FA code
   */
  async sendSMSCode(userId, phoneNumber) {
    try {
      if (!this.smsClient) {
        throw new Error('SMS service not configured');
      }

      // Generate 6-digit code
      const code = crypto.randomInt(100000, 999999).toString();
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

      // Store code temporarily
      await User.findByIdAndUpdate(userId, {
        smsCode: code,
        smsCodeExpiresAt: expiresAt,
        twoFactorMethod: 'sms'
      });

      // Send SMS
      await this.smsClient.messages.create({
        body: `Your DEX Trading Platform verification code is: ${code}. Valid for 5 minutes.`,
        from: process.env.TWILIO_PHONE_NUMBER,
        to: phoneNumber
      });

      logger.info(`SMS 2FA code sent to user: ${userId}`);

      return { success: true, expiresAt };

    } catch (error) {
      logger.error('Error sending SMS code:', error);
      throw error;
    }
  }

  /**
   * Verify SMS code
   */
  async verifySMSCode(userId, code) {
    try {
      const user = await User.findById(userId);
      if (!user || !user.smsCode || !user.smsCodeExpiresAt) {
        throw new Error('No SMS code found');
      }

      if (new Date() > user.smsCodeExpiresAt) {
        throw new Error('SMS code expired');
      }

      if (user.smsCode !== code) {
        // Log failed attempt
        await ActivityLog.create({
          userId,
          action: '2fa_failed',
          details: { method: 'sms', code: code.substring(0, 2) + '****' },
          severity: 'medium',
          category: 'authentication'
        });

        throw new Error('Invalid SMS code');
      }

      // Clear SMS code
      await User.findByIdAndUpdate(userId, {
        $unset: { smsCode: 1, smsCodeExpiresAt: 1 }
      });

      return { success: true, method: 'sms' };

    } catch (error) {
      logger.error('Error verifying SMS code:', error);
      throw error;
    }
  }

  /**
   * Send email-based 2FA code
   */
  async sendEmailCode(userId, email) {
    try {
      if (!this.emailTransporter) {
        throw new Error('Email service not configured');
      }

      // Generate 6-digit code
      const code = crypto.randomInt(100000, 999999).toString();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

      // Store code temporarily
      await User.findByIdAndUpdate(userId, {
        emailCode: code,
        emailCodeExpiresAt: expiresAt,
        twoFactorMethod: 'email'
      });

      // Send email
      const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to: email,
        subject: 'DEX Trading Platform - Verification Code',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2>Verification Code</h2>
            <p>Your verification code is:</p>
            <div style="background: #f5f5f5; padding: 20px; text-align: center; font-size: 24px; font-weight: bold; letter-spacing: 5px; margin: 20px 0;">
              ${code}
            </div>
            <p>This code will expire in 10 minutes.</p>
            <p>If you didn't request this code, please ignore this email.</p>
          </div>
        `
      };

      await this.emailTransporter.sendMail(mailOptions);

      logger.info(`Email 2FA code sent to user: ${userId}`);

      return { success: true, expiresAt };

    } catch (error) {
      logger.error('Error sending email code:', error);
      throw error;
    }
  }

  /**
   * Verify email code
   */
  async verifyEmailCode(userId, code) {
    try {
      const user = await User.findById(userId);
      if (!user || !user.emailCode || !user.emailCodeExpiresAt) {
        throw new Error('No email code found');
      }

      if (new Date() > user.emailCodeExpiresAt) {
        throw new Error('Email code expired');
      }

      if (user.emailCode !== code) {
        // Log failed attempt
        await ActivityLog.create({
          userId,
          action: '2fa_failed',
          details: { method: 'email', code: code.substring(0, 2) + '****' },
          severity: 'medium',
          category: 'authentication'
        });

        throw new Error('Invalid email code');
      }

      // Clear email code
      await User.findByIdAndUpdate(userId, {
        $unset: { emailCode: 1, emailCodeExpiresAt: 1 }
      });

      return { success: true, method: 'email' };

    } catch (error) {
      logger.error('Error verifying email code:', error);
      throw error;
    }
  }

  /**
   * Generate backup codes
   */
  generateBackupCodes(count = 10) {
    const codes = [];
    for (let i = 0; i < count; i++) {
      const code = crypto.randomBytes(4).toString('hex').toUpperCase();
      codes.push(code);
    }
    return codes;
  }

  /**
   * Verify backup code
   */
  async verifyBackupCode(userId, code) {
    try {
      const userCodes = this.backupCodes.get(userId.toString()) || [];
      const codeIndex = userCodes.indexOf(code.toUpperCase());

      if (codeIndex === -1) {
        return false;
      }

      // Remove used backup code
      userCodes.splice(codeIndex, 1);
      this.backupCodes.set(userId.toString(), userCodes);

      // Log backup code usage
      await ActivityLog.create({
        userId,
        action: '2fa_backup_code_used',
        details: { remainingCodes: userCodes.length },
        severity: 'medium',
        category: 'authentication'
      });

      logger.info(`Backup code used for user: ${userId}, remaining: ${userCodes.length}`);

      return true;

    } catch (error) {
      logger.error('Error verifying backup code:', error);
      return false;
    }
  }

  /**
   * Disable 2FA
   */
  async disable2FA(userId, verificationToken) {
    try {
      const user = await User.findById(userId);
      if (!user || !user.twoFactorEnabled) {
        throw new Error('2FA is not enabled');
      }

      // Verify current 2FA token before disabling
      const verification = await this.verifyTOTP(userId, verificationToken);
      if (!verification.success) {
        throw new Error('Invalid verification token');
      }

      // Disable 2FA
      await User.findByIdAndUpdate(userId, {
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorMethod: null,
        twoFactorVerifiedAt: null
      });

      // Clear backup codes
      this.backupCodes.delete(userId.toString());

      // Log activity
      await ActivityLog.create({
        userId,
        action: '2fa_disabled',
        details: {},
        severity: 'high',
        category: 'authentication'
      });

      logger.info(`2FA disabled for user: ${user.email}`);

      return { success: true };

    } catch (error) {
      logger.error('Error disabling 2FA:', error);
      throw error;
    }
  }

  /**
   * Get 2FA status and methods
   */
  async get2FAStatus(userId) {
    try {
      const user = await User.findById(userId).select('twoFactorEnabled twoFactorMethod phone');
      
      const status = {
        enabled: user.twoFactorEnabled || false,
        method: user.twoFactorMethod || null,
        availableMethods: ['totp'],
        backupCodesRemaining: 0
      };

      // Add SMS if phone number is available
      if (user.phone && this.smsClient) {
        status.availableMethods.push('sms');
      }

      // Add email method
      if (this.emailTransporter) {
        status.availableMethods.push('email');
      }

      // Get backup codes count
      const userCodes = this.backupCodes.get(userId.toString()) || [];
      status.backupCodesRemaining = userCodes.length;

      return status;

    } catch (error) {
      logger.error('Error getting 2FA status:', error);
      throw error;
    }
  }

  /**
   * Regenerate backup codes
   */
  async regenerateBackupCodes(userId, verificationToken) {
    try {
      // Verify current 2FA token
      const verification = await this.verifyTOTP(userId, verificationToken);
      if (!verification.success) {
        throw new Error('Invalid verification token');
      }

      // Generate new backup codes
      const newCodes = this.generateBackupCodes();
      this.backupCodes.set(userId.toString(), newCodes);

      // Log activity
      await ActivityLog.create({
        userId,
        action: '2fa_backup_codes_regenerated',
        details: { count: newCodes.length },
        severity: 'medium',
        category: 'authentication'
      });

      logger.info(`Backup codes regenerated for user: ${userId}`);

      return { success: true, backupCodes: newCodes };

    } catch (error) {
      logger.error('Error regenerating backup codes:', error);
      throw error;
    }
  }
}

module.exports = new TwoFactorService();
