# DEX Trading Platform

A secure and efficient decentralized exchange (DEX) platform backend built with Node.js, Express, and MongoDB.

This platform provides comprehensive trading functionality, real-time market data, and blockchain integration.

## Features

### Core Trading Features
- **Order Management**: Market, limit, stop-loss, and stop-limit orders
- **Real-time Trading Engine**: High-performance order matching and execution
- **Order Book Management**: Live order book updates and depth charts
- **Trade History**: Comprehensive trade tracking and reporting
- **Portfolio Management**: Real-time balance and position tracking

### Security & Authentication
- **JWT Authentication**: Secure token-based authentication
- **Two-Factor Authentication (2FA)**: TOTP-based 2FA support
- **KYC/AML Verification**: Multi-level identity verification
- **API Key Management**: Secure programmatic access
- **Rate Limiting**: DDoS protection and abuse prevention

### Blockchain Integration
- **Multi-Chain Support**: Ethereum, BSC, and Polygon networks
- **Wallet Integration**: MetaMask and WalletConnect support
- **Token Management**: ERC-20 token support and balance tracking
- **Transaction Monitoring**: Real-time blockchain transaction tracking

### Real-time Features
- **WebSocket Support**: Live price feeds and order book updates
- **Market Data Streaming**: Real-time market statistics and charts
- **Trade Notifications**: Instant trade execution alerts
- **System Announcements**: Platform-wide notifications

### Monitoring & Analytics
- **Performance Monitoring**: Request tracking and response time analysis
- **Error Tracking**: Comprehensive error logging and alerting
- **Health Checks**: System health monitoring and status reporting
- **API Usage Analytics**: Detailed usage statistics and metrics

## Techstack

- **Runtime**: Node.js 18+
- **Framework**: Express.js
- **Database**: MongoDB with Mongoose ODM
- **Cache**: Redis for session management and caching
- **Real-time**: Socket.io for WebSocket connections
- **Blockchain**: Web3.js and Ethers.js for blockchain interaction
- **Authentication**: JWT with bcrypt password hashing
- **Validation**: Express-validator for input validation
- **Documentation**: Swagger/OpenAPI 3.0
- **Logging**: Winston for structured logging
- **Testing**: Jest for unit and integration testing

## Quick Start

### 1. Clone the Repository

```bash
git clone https://github.com/mexyusef/dex-trading-platform.git
cd dex-trading-platform
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Environment Configuration

Create a `.env` file in the root directory:

```env
# Server Configuration
NODE_ENV=development
PORT=3000
API_URL=http://localhost:3000

# Database Configuration
MONGODB_URI=mongodb://localhost:27017/dex-trading-platform
REDIS_URL=redis://localhost:6379

# JWT Configuration
JWT_SECRET=your-super-secret-jwt-key
JWT_EXPIRE=7d

# Email Configuration (for development)
FROM_EMAIL=noreply@dex-platform.com
SENDGRID_USERNAME=your-sendgrid-username
SENDGRID_PASSWORD=your-sendgrid-password

# Blockchain RPC URLs
ETHEREUM_RPC_URL=https://mainnet.infura.io/v3/YOUR_PROJECT_ID
BSC_RPC_URL=https://bsc-dataseed1.binance.org
POLYGON_RPC_URL=https://polygon-rpc.com

# Frontend URL (for CORS)
FRONTEND_URL=http://localhost:3000

# Logging
LOG_LEVEL=info
```

### 4. Start the Application

#### Development Mode
```bash
npm run dev
```

#### Production Mode
```bash
npm start
```

### 5. Access the Application

- **API Server**: http://localhost:3000
- **API Documentation**: http://localhost:3000/api-docs
- **Health Check**: http://localhost:3000/health

## 📚 API Documentation

The platform provides comprehensive API documentation using Swagger/OpenAPI 3.0. Once the server is running, you can access the interactive documentation at:

**http://localhost:3000/api-docs**

### Authentication

The API supports two authentication methods:

#### 1. JWT Bearer Token
```bash
curl -H "Authorization: Bearer YOUR_JWT_TOKEN" \
     http://localhost:3000/api/v1/trading/orders
```

#### 2. API Key (for programmatic access)
```bash
curl -H "X-API-Key: YOUR_API_KEY" \
     -H "X-API-Secret: YOUR_API_SECRET" \
     http://localhost:3000/api/v1/trading/orders
```

### Core Endpoints

#### Authentication
- `POST /api/v1/auth/register` - User registration
- `POST /api/v1/auth/login` - User login
- `GET /api/v1/auth/me` - Get current user profile
- `POST /api/v1/auth/logout` - User logout

#### Trading
- `POST /api/v1/trading/orders` - Place new order
- `GET /api/v1/trading/orders` - Get user orders
- `DELETE /api/v1/trading/orders/:orderId` - Cancel order
- `GET /api/v1/trading/trades` - Get trade history

#### Market Data
- `GET /api/v1/trading/orderbook/:base/:quote` - Get order book
- `GET /api/v1/trading/stats/:base/:quote` - Get market statistics
- `GET /api/v1/market/tickers` - Get all market tickers

#### Wallet
- `GET /api/v1/wallet/balances` - Get wallet balances
- `POST /api/v1/wallet/deposit` - Initiate deposit
- `POST /api/v1/wallet/withdraw` - Initiate withdrawal

## 🔌 WebSocket API

The platform provides real-time data through WebSocket connections:

### Connection
```javascript
const socket = io('http://localhost:3000');

// Authenticate
socket.emit('authenticate', {
  userId: 'user-id',
  token: 'jwt-token'
});

// Subscribe to trading pairs
socket.emit('subscribe', {
  pairs: ['ETH/USDT', 'BTC/USDT']
});
```

### Events
- `price_update` - Real-time price updates
- `orderbook_update` - Order book changes
- `trade_update` - New trade notifications
- `order_update` - Order status changes
- `notification` - System notifications

## 🧪 Testing

### Run All Tests
```bash
npm test
```

### Run Tests with Coverage
```bash
npm run test:coverage
```

### Run Tests in Watch Mode
```bash
npm run test:watch
```

## 🐳 Docker Deployment

### Build Docker Image
```bash
npm run docker:build
```

### Run with Docker Compose
```bash
docker-compose up -d
```

## 📊 Monitoring

### Health Check
```bash
curl http://localhost:3000/health
```

### System Metrics
The platform provides comprehensive monitoring through:
- Performance metrics tracking
- Error rate monitoring
- API usage analytics
- Real-time health checks

## 🔧 Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `NODE_ENV` | Environment mode | `development` |
| `PORT` | Server port | `3000` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://localhost:27017/dex-trading-platform` |
| `REDIS_URL` | Redis connection string | `redis://localhost:6379` |
| `JWT_SECRET` | JWT signing secret | Required |
| `JWT_EXPIRE` | JWT expiration time | `7d` |
| `LOG_LEVEL` | Logging level | `info` |

### Trading Engine Configuration

The trading engine can be configured through environment variables:
- Order matching frequency
- Fee structures
- Risk management parameters
- Performance optimization settings

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🆘 Support

For support and questions:
- Create an issue on GitHub
- Email: yusef314159@gmail.com
- Documentation: http://localhost:3000/api-docs

## 🚧 Roadmap

- [ ] Advanced order types (OCO, Iceberg)
- [ ] Margin trading support
- [ ] Mobile app integration
- [ ] Advanced charting features
- [ ] Institutional trading tools
- [ ] Cross-chain bridge integration
