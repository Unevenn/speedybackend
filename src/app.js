const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const path = require('path');
require('dotenv').config();

// Import middleware
const { corsOptions, helmetOptions, compressionOptions, morganFormat, morganOptions } = require('./middleware/security');
const { requestId, responseTime, apiVersion, deviceInfo, errorHandler, notFound, securityHeaders, maintenanceMode } = require('./middleware/security');
const { generalLimiter } = require('./middleware/rateLimiter');

// Import routes
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const matchRoutes = require('./routes/matches');
const chatRoutes = require('./routes/chat');
const notificationRoutes = require('./routes/notifications');
const quizRoutes = require('./routes/quiz');
const uploadRoutes = require('./routes/upload');
const adminRoutes = require('./routes/admin');
const spotifyRoutes = require('./routes/spotify');
const scenarioRoutes = require('./routes/admin/scenarios');
const interactionRoutes = require('./routes/interactions');
const rosetteRoutes = require('./routes/rosettes');

// Import services
const SocketManager = require('./middleware/socket');
const NotificationService = require('./services/notificationService');
const { notificationMiddleware } = require('./middleware/sendNotification');
const triggerService = require('./services/triggerService');
const SchedulerService = require('./services/schedulerService');
// Import Swagger
const { specs, swaggerUi } = require('./config/swagger');

class App {
  constructor() {
    this.app = express();
    this.server = http.createServer(this.app);
    this.port = process.env.PORT || 3000;
    this.connections = new Set();

    // Initialize services
    this.socketManager = null;
    this.notificationService = null;

    this.initializeMiddleware();
    this.initializeRoutes();
    this.initializeErrorHandling();
  }

  async initialize() {
    try {

      // Connect to MongoDB
      await this.connectToDatabase();

      // Initialize Socket.IO
      this.initializeSocket();

      // Initialize notification service
      this.initializeNotificationService();

      // Initialize trigger service
      await this.initializeTriggerService();
      SchedulerService.initScheduledTasks();
      console.log('Application initialized successfully');
    } catch (error) {
      console.error('Failed to initialize application:', error);
      process.exit(1);
    }
  }

  async connectToDatabase() {
    try {
      const toInt = (value, fallback) => {
        const n = Number(value);
        return Number.isFinite(n) ? n : fallback;
      };

      const mongoOptions = {
        maxPoolSize: toInt(process.env.MONGO_MAX_POOL_SIZE, 30),
        serverSelectionTimeoutMS: toInt(process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS, 10000),
        socketTimeoutMS: toInt(process.env.MONGO_SOCKET_TIMEOUT_MS, 60000),
        maxIdleTimeMS: toInt(process.env.MONGO_MAX_IDLE_TIME_MS, 60000),
        waitQueueTimeoutMS: toInt(process.env.MONGO_WAIT_QUEUE_TIMEOUT_MS, 10000),
        bufferCommands: false,
        autoIndex: false,
        dbName: 'speedy'
      };

      await mongoose.connect(process.env.MONGODB_URI, mongoOptions);
      console.log('Connected to MongoDB');

      // Handle MongoDB connection events
      mongoose.connection.on('error', (error) => {
        console.error('MongoDB connection error:', error);
      });

      mongoose.connection.on('disconnected', () => {
        console.warn('MongoDB disconnected');
      });

      mongoose.connection.on('reconnected', () => {
        console.log('MongoDB reconnected');
      });

    } catch (error) {
      console.error('MongoDB connection failed:', error);
      throw error;
    }
  }

  initializeMiddleware() {
    // Trust proxy for accurate IP addresses
    this.app.set('trust proxy', true);

    // Security middleware
    this.app.use(cors(corsOptions));


    this.app.use(securityHeaders);

    // Compression
    this.app.use(compression(compressionOptions));

    // Logging
    this.app.use(morgan(morganFormat, morganOptions));

    // Custom middleware
    this.app.use(requestId);
    this.app.use(responseTime);
    this.app.use(apiVersion);
    this.app.use(deviceInfo);
    this.app.use(maintenanceMode);

    // Body parsing - increased limits for large media uploads
    this.app.use(express.json({ limit: '500mb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '500mb' }));
    this.app.use(helmet(helmetOptions));
    // Rate limiting
    this.app.use(generalLimiter);

    // Notification middleware
    this.app.use(notificationMiddleware);

    // Static files
    this.app.use('/uploads', express.static(path.join(__dirname, '../uploads')));
    this.app.use(express.static(path.join(__dirname, '../public')));
  }

  initializeRoutes() {
    // Swagger documentation
    this.app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(specs, {
      explorer: true,
      customCss: '.swagger-ui .topbar { display: none }',
      customSiteTitle: 'Speedy API Documentation',
    }));



    // API routes
    this.app.use('/api/auth', authRoutes);
    this.app.use('/api/users', userRoutes);
    this.app.use('/api/matches', matchRoutes);
    this.app.use('/api/chat', chatRoutes);
    this.app.use('/api/notifications', notificationRoutes);
    this.app.use('/api/quiz', quizRoutes);
    this.app.use('/api/upload', uploadRoutes);
    this.app.use('/api/admin', adminRoutes);
    this.app.use('/api/spotify', spotifyRoutes);
    this.app.use('/api/admin/scenarios', scenarioRoutes);
    this.app.use('/api/interactions', interactionRoutes);
    this.app.use('/api/rosettes', rosetteRoutes);
    this.app.use('/api/admin/facebook-campaigns', require('./routes/admin/facebook-campaigns'));

    // Serve landing page at root
    this.app.get('/', (req, res) => {
      res.sendFile(path.join(__dirname, '../public/index.html'));
    });

    // API status endpoint
    this.app.get('/api/status', (req, res) => {
      res.json({
        message: 'Speedy API Server',
        version: process.env.npm_package_version || '1.0.0',
        environment: process.env.NODE_ENV || 'development',
        timestamp: new Date().toISOString(),
      });
    });

    // API documentation endpoint
    this.app.get('/api', (req, res) => {
      res.json({
        message: 'Speedy API',
        version: process.env.npm_package_version || '1.0.0',
        endpoints: {
          auth: '/api/auth',
          users: '/api/users',
          matches: '/api/matches',
          chat: '/api/chat',
          notifications: '/api/notifications',
          quiz: '/api/quiz',
          upload: '/api/upload',
          admin: '/api/admin',
          scenarios: '/api/scenarios',
          interactions: '/api/interactions',
        },
        documentation: process.env.API_DOCS_URL || '/api-docs',
      });
    });
  }

  initializeSocket() {

    this.socketManager = new SocketManager(this.server);

    // Make socket manager available to routes
    this.app.set('socketManager', this.socketManager);

    // Notification model'ine socketManager'ı set et
    const Notification = require('./models/Notification');
    Notification.setSocketManager(this.socketManager);

    console.log('Socket.IO initialized');
  }

  initializeNotificationService() {
    this.notificationService = new NotificationService(this.socketManager);

    // Make notification service available to routes
    this.app.set('notificationService', this.notificationService);

    console.log('Notification service initialized');
  }

  async initializeTriggerService() {
    try {
      // Start the trigger service
      await triggerService.start();

      // Restart any pending triggers from previous sessions
      await triggerService.restartPendingTriggers();

      console.log('✅ Trigger service initialized and pending triggers restarted');
    } catch (error) {
      console.error('❌ Failed to initialize trigger service:', error);
      // Don't fail the entire app if trigger service fails
    }
  }

  initializeErrorHandling() {
    // 404 handler
    this.app.use(notFound);

    // Global error handler
    this.app.use(errorHandler);

    // Handle uncaught exceptions
    process.on('uncaughtException', (error) => {
      console.error('Uncaught Exception:', error);
      this.gracefulShutdown('SIGTERM');
    });

    // Handle unhandled promise rejections
    process.on('unhandledRejection', (reason, promise) => {
      console.error('Unhandled Rejection at:', promise, 'reason:', reason);
      this.gracefulShutdown('SIGTERM');
    });

    // Handle process termination
    process.on('SIGTERM', () => this.gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => this.gracefulShutdown('SIGINT'));
  }

  async gracefulShutdown(signal) {
    console.log(`Received ${signal}. Starting graceful shutdown...`);

    // Stop accepting new connections
    try {
      for (const s of this.connections) {
        try { s.destroy(); } catch (e) { }
      }
    } catch (_) { }
    this.server.close(async () => {
      console.log('HTTP server closed');

      try {
        // Close Socket.IO connections
        if (this.socketManager) {
          this.socketManager.io.close();
          console.log('Socket.IO closed');
        }

        // Stop trigger service
        try {
          await triggerService.stop();
          console.log('Trigger service stopped');
        } catch (error) {
          console.error('Error stopping trigger service:', error);
        }

        // Close MongoDB connection
        await mongoose.connection.close();
        console.log('MongoDB connection closed');

        console.log('Graceful shutdown completed');
        process.exit(0);
      } catch (error) {
        console.error('Error during graceful shutdown:', error);
        process.exit(1);
      }
    });

    // Force shutdown after 30 seconds
    setTimeout(() => {
      console.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10000);
  }

  start() {
    // Set server timeout for large file uploads (5 minutes)
    this.server.timeout = 5 * 60 * 1000; // 5 minutes
    this.server.keepAliveTimeout = 5000;
    this.server.headersTimeout = 6000;

    this.server.on('connection', (socket) => {
      this.connections.add(socket);
      socket.on('close', () => {
        this.connections.delete(socket);
      });
    });

    this.server.listen(this.port, () => {
      console.log(`
🚀 Speedy API Server is running!
📍 Environment: ${process.env.NODE_ENV || 'development'}
🌐 Port: ${this.port}
📚 API Docs: http://speedylive.com/api
📖 Swagger Docs: http://speedylive.com/api-docs

      `);
      if (process.send) process.send('ready');
    });

    // Handle server errors
    this.server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        console.error(`Port ${this.port} is already in use`);
      } else {
        console.error('Server error:', error);
      }
      process.exit(1);
    });
  }

  // Get app instance for testing
  getApp() {
    return this.app;
  }

  // Get server instance
  getServer() {
    return this.server;
  }

  // Get socket manager
  getSocketManager() {
    return this.socketManager;
  }

  // Get notification service
  getNotificationService() {
    return this.notificationService;
  }
}

module.exports = App;
