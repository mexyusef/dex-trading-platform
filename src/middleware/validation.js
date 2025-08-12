const { body, param, query, validationResult } = require('express-validator');
const logger = require('../utils/logger');

// Middleware to handle validation errors
const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    const errorMessages = errors.array().map(error => ({
      field: error.path,
      message: error.msg,
      value: error.value
    }));

    logger.warn('Validation errors:', { 
      url: req.url, 
      method: req.method, 
      errors: errorMessages 
    });

    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: errorMessages
    });
  }
  
  next();
};

// User registration validation
const validateUserRegistration = [
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Please provide a valid email address'),
  
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character'),
  
  body('firstName')
    .trim()
    .isLength({ min: 1, max: 50 })
    .withMessage('First name must be between 1 and 50 characters')
    .matches(/^[a-zA-Z\s]+$/)
    .withMessage('First name can only contain letters and spaces'),
  
  body('lastName')
    .trim()
    .isLength({ min: 1, max: 50 })
    .withMessage('Last name must be between 1 and 50 characters')
    .matches(/^[a-zA-Z\s]+$/)
    .withMessage('Last name can only contain letters and spaces'),
  
  handleValidationErrors
];

// User login validation
const validateUserLogin = [
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Please provide a valid email address'),
  
  body('password')
    .notEmpty()
    .withMessage('Password is required'),
  
  handleValidationErrors
];

// Order creation validation
const validateOrderCreation = [
  body('baseToken.symbol')
    .notEmpty()
    .isAlpha()
    .toUpperCase()
    .withMessage('Base token symbol is required and must be alphabetic'),
  
  body('baseToken.address')
    .matches(/^0x[a-fA-F0-9]{40}$/)
    .withMessage('Base token address must be a valid Ethereum address'),
  
  body('quoteToken.symbol')
    .notEmpty()
    .isAlpha()
    .toUpperCase()
    .withMessage('Quote token symbol is required and must be alphabetic'),
  
  body('quoteToken.address')
    .matches(/^0x[a-fA-F0-9]{40}$/)
    .withMessage('Quote token address must be a valid Ethereum address'),
  
  body('side')
    .isIn(['buy', 'sell'])
    .withMessage('Side must be either "buy" or "sell"'),
  
  body('type')
    .isIn(['market', 'limit', 'stop_loss', 'stop_limit'])
    .withMessage('Order type must be one of: market, limit, stop_loss, stop_limit'),
  
  body('quantity')
    .isNumeric()
    .custom((value) => {
      if (parseFloat(value) <= 0) {
        throw new Error('Quantity must be greater than 0');
      }
      return true;
    }),
  
  body('price')
    .optional()
    .isNumeric()
    .custom((value, { req }) => {
      if (['limit', 'stop_limit'].includes(req.body.type) && (!value || parseFloat(value) <= 0)) {
        throw new Error('Price is required and must be greater than 0 for limit orders');
      }
      return true;
    }),
  
  body('stopPrice')
    .optional()
    .isNumeric()
    .custom((value, { req }) => {
      if (['stop_loss', 'stop_limit'].includes(req.body.type) && (!value || parseFloat(value) <= 0)) {
        throw new Error('Stop price is required and must be greater than 0 for stop orders');
      }
      return true;
    }),
  
  body('timeInForce')
    .optional()
    .isIn(['GTC', 'IOC', 'FOK'])
    .withMessage('Time in force must be one of: GTC, IOC, FOK'),
  
  body('network')
    .isIn(['ethereum', 'bsc', 'polygon'])
    .withMessage('Network must be one of: ethereum, bsc, polygon'),
  
  handleValidationErrors
];

// Wallet address validation
const validateWalletAddress = [
  body('network')
    .isIn(['ethereum', 'bsc', 'polygon'])
    .withMessage('Network must be one of: ethereum, bsc, polygon'),
  
  body('address')
    .matches(/^0x[a-fA-F0-9]{40}$/)
    .withMessage('Address must be a valid Ethereum address'),
  
  handleValidationErrors
];

// Pagination validation
const validatePagination = [
  query('page')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Page must be a positive integer'),
  
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be between 1 and 100'),
  
  handleValidationErrors
];

// Trading pair validation
const validateTradingPair = [
  param('baseSymbol')
    .isAlpha()
    .toUpperCase()
    .withMessage('Base symbol must be alphabetic'),
  
  param('quoteSymbol')
    .isAlpha()
    .toUpperCase()
    .withMessage('Quote symbol must be alphabetic'),
  
  handleValidationErrors
];

// Date range validation
const validateDateRange = [
  query('startDate')
    .optional()
    .isISO8601()
    .withMessage('Start date must be a valid ISO 8601 date'),
  
  query('endDate')
    .optional()
    .isISO8601()
    .withMessage('End date must be a valid ISO 8601 date')
    .custom((value, { req }) => {
      if (req.query.startDate && value && new Date(value) <= new Date(req.query.startDate)) {
        throw new Error('End date must be after start date');
      }
      return true;
    }),
  
  handleValidationErrors
];

// Order ID validation
const validateOrderId = [
  param('orderId')
    .notEmpty()
    .isAlphanumeric()
    .withMessage('Order ID must be alphanumeric'),
  
  handleValidationErrors
];

// KYC document validation
const validateKYCDocument = [
  body('type')
    .isIn(['passport', 'drivers_license', 'national_id', 'proof_of_address'])
    .withMessage('Document type must be one of: passport, drivers_license, national_id, proof_of_address'),
  
  body('url')
    .isURL()
    .withMessage('Document URL must be a valid URL'),
  
  handleValidationErrors
];

// API key creation validation
const validateApiKeyCreation = [
  body('name')
    .trim()
    .isLength({ min: 1, max: 50 })
    .withMessage('API key name must be between 1 and 50 characters'),
  
  body('permissions')
    .isArray({ min: 1 })
    .withMessage('At least one permission must be specified')
    .custom((permissions) => {
      const validPermissions = ['read', 'trade', 'withdraw'];
      const invalidPermissions = permissions.filter(p => !validPermissions.includes(p));
      if (invalidPermissions.length > 0) {
        throw new Error(`Invalid permissions: ${invalidPermissions.join(', ')}`);
      }
      return true;
    }),
  
  handleValidationErrors
];

// 2FA validation
const validate2FA = [
  body('token')
    .isLength({ min: 6, max: 6 })
    .isNumeric()
    .withMessage('2FA token must be a 6-digit number'),
  
  handleValidationErrors
];

module.exports = {
  handleValidationErrors,
  validateUserRegistration,
  validateUserLogin,
  validateOrderCreation,
  validateWalletAddress,
  validatePagination,
  validateTradingPair,
  validateDateRange,
  validateOrderId,
  validateKYCDocument,
  validateApiKeyCreation,
  validate2FA
};
