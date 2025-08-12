console.log('Starting debug...');

try {
  console.log('Loading express...');
  const express = require('express');
  console.log('Express loaded');

  console.log('Loading dotenv...');
  require('dotenv').config();
  console.log('Dotenv loaded');

  console.log('Loading logger...');
  const logger = require('./src/utils/logger');
  console.log('Logger loaded');

  console.log('Loading database config...');
  const connectDB = require('./src/config/database');
  console.log('Database config loaded');

  console.log('Loading redis module...');
  const redis = require('redis');
  console.log('Redis module loaded');

  console.log('Loading redis config...');
  const { connectRedis } = require('./src/config/redis');
  console.log('Redis config loaded');

  console.log('All imports successful!');

  const app = express();
  
  app.get('/test', (req, res) => {
    res.json({ message: 'Debug successful' });
  });

  const PORT = 3002;
  app.listen(PORT, () => {
    console.log(`Debug server running on port ${PORT}`);
  });

} catch (error) {
  console.error('Error during import:', error);
}
