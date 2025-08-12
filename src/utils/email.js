const nodemailer = require('nodemailer');
const logger = require('./logger');

// Email templates
const templates = {
  emailVerification: (data) => ({
    subject: 'Verify Your Email - DEX Trading Platform',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2>Welcome to DEX Trading Platform!</h2>
        <p>Hello ${data.name},</p>
        <p>Thank you for registering with our platform. Please verify your email address by clicking the button below:</p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="${data.verificationUrl}" 
             style="background-color: #007bff; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block;">
            Verify Email Address
          </a>
        </div>
        <p>If the button doesn't work, you can copy and paste this link into your browser:</p>
        <p><a href="${data.verificationUrl}">${data.verificationUrl}</a></p>
        <p>This link will expire in 24 hours.</p>
        <p>If you didn't create an account with us, please ignore this email.</p>
        <hr>
        <p style="color: #666; font-size: 12px;">
          DEX Trading Platform<br>
          This is an automated message, please do not reply.
        </p>
      </div>
    `
  }),

  passwordReset: (data) => ({
    subject: 'Password Reset - DEX Trading Platform',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2>Password Reset Request</h2>
        <p>Hello ${data.name},</p>
        <p>We received a request to reset your password. Click the button below to create a new password:</p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="${data.resetUrl}" 
             style="background-color: #dc3545; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block;">
            Reset Password
          </a>
        </div>
        <p>If the button doesn't work, you can copy and paste this link into your browser:</p>
        <p><a href="${data.resetUrl}">${data.resetUrl}</a></p>
        <p>This link will expire in 10 minutes.</p>
        <p>If you didn't request a password reset, please ignore this email or contact support if you have concerns.</p>
        <hr>
        <p style="color: #666; font-size: 12px;">
          DEX Trading Platform<br>
          This is an automated message, please do not reply.
        </p>
      </div>
    `
  }),

  tradeNotification: (data) => ({
    subject: `Trade Executed - ${data.pair}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2>Trade Executed</h2>
        <p>Hello ${data.name},</p>
        <p>Your trade has been executed successfully:</p>
        <div style="background-color: #f8f9fa; padding: 20px; border-radius: 4px; margin: 20px 0;">
          <p><strong>Trading Pair:</strong> ${data.pair}</p>
          <p><strong>Side:</strong> ${data.side.toUpperCase()}</p>
          <p><strong>Quantity:</strong> ${data.quantity}</p>
          <p><strong>Price:</strong> ${data.price}</p>
          <p><strong>Total Value:</strong> ${data.totalValue}</p>
          <p><strong>Fee:</strong> ${data.fee}</p>
          <p><strong>Trade ID:</strong> ${data.tradeId}</p>
        </div>
        <p>You can view your complete trading history in your account dashboard.</p>
        <hr>
        <p style="color: #666; font-size: 12px;">
          DEX Trading Platform<br>
          This is an automated message, please do not reply.
        </p>
      </div>
    `
  })
};

class EmailService {
  constructor() {
    this.transporter = null;
    this.isConfigured = false;
  }

  async initialize() {
    try {
      // Configure transporter based on environment
      if (process.env.NODE_ENV === 'production') {
        // Production email configuration (e.g., SendGrid, AWS SES)
        this.transporter = nodemailer.createTransporter({
          service: 'SendGrid',
          auth: {
            user: process.env.SENDGRID_USERNAME,
            pass: process.env.SENDGRID_PASSWORD
          }
        });
      } else {
        // Development configuration (Ethereal for testing)
        const testAccount = await nodemailer.createTestAccount();
        
        this.transporter = nodemailer.createTransporter({
          host: 'smtp.ethereal.email',
          port: 587,
          secure: false,
          auth: {
            user: testAccount.user,
            pass: testAccount.pass
          }
        });
      }

      // Verify connection
      await this.transporter.verify();
      this.isConfigured = true;
      
      logger.info('Email service initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize email service:', error);
      this.isConfigured = false;
    }
  }

  async sendEmail({ email, subject, template, data }) {
    if (!this.isConfigured) {
      logger.warn('Email service not configured, skipping email send');
      return false;
    }

    try {
      let emailContent;
      
      if (template && templates[template]) {
        emailContent = templates[template](data);
        subject = emailContent.subject;
      } else {
        emailContent = { html: data.html || data.text };
      }

      const mailOptions = {
        from: process.env.FROM_EMAIL || 'noreply@dex-platform.com',
        to: email,
        subject,
        html: emailContent.html,
        text: emailContent.text
      };

      const info = await this.transporter.sendMail(mailOptions);
      
      if (process.env.NODE_ENV !== 'production') {
        logger.info(`Email sent: ${nodemailer.getTestMessageUrl(info)}`);
      } else {
        logger.info(`Email sent to ${email}: ${info.messageId}`);
      }

      return true;
    } catch (error) {
      logger.error('Error sending email:', error);
      return false;
    }
  }
}

// Create singleton instance
const emailService = new EmailService();

// Initialize on module load
emailService.initialize();

// Export the sendEmail function
const sendEmail = (options) => emailService.sendEmail(options);

module.exports = { sendEmail, EmailService };
