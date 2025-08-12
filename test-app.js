const express = require('express');
require('dotenv').config();

const app = express();

console.log('Starting test app...');

// Test basic express setup
app.get('/test', (req, res) => {
  res.json({ message: 'Test successful' });
});

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`Test server running on port ${PORT}`);
});
