const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

// CORS configuration
const corsOptions = {
  // Allow specific origins for production
  origin: function (origin, callback) {
    // Allow requests with no origin (mobile apps, Postman, etc.)
    if (!origin) return callback(null, true);
    
    const allowedOrigins = [
      'https://speedylive.app',
      'https://admin.speedylive.app', // Admin panel origin
      'https://www.speedylive.app',
      'https://api.speedylive.app',
      'http://localhost:62232',
      'http://localhost:8080',
      'http://localhost:3000',
      'https://speedy.app',
      'https://www.speedy.app',
      'https://admin.speedy.app',
    ];

    // In development, allow all localhost origins
    if (process.env.NODE_ENV === 'development') {
      if (origin.includes('localhost') || origin.includes('127.0.0.1')) {
        return callback(null, true);
      }
    }

    // if (allowedOrigins.includes(origin)) {
      callback(null, true);
    // } else {
    //   console.log('CORS blocked origin:', origin);
    //   callback(new Error('Not allowed by CORS'));
    // }
  },
  credentials: false, // Disable credentials for better file upload compatibility
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: [
    'Origin',
    'X-Requested-With',
    'Content-Type',
    'Accept',
    'Authorization',
    'Cache-Control',
    'Pragma',
    'X-Device-ID',
    'X-Platform',
    'X-App-Version',
  ],
  exposedHeaders: [
    'X-Total-Count',
    'X-Page-Count',
    'X-Current-Page',
    'X-Rate-Limit-Remaining',
    'X-Rate-Limit-Reset',
  ],
  maxAge: 86400, // 24 hours
};
// Helmet security configuration
const helmetOptions = {
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdn.tailwindcss.com', 'https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'https://cdnjs.cloudflare.com'],
      imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
      scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdn.tailwindcss.com', 'https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net'],
      connectSrc: ["'self'", 'https://api.cloudinary.com', 'https://api.spotify.com', 'https://accounts.spotify.com', 'https://speedylive.app', 'https://api.speedylive.app', 'wss:', 'ws:'],
      mediaSrc: ["'self'", 'https:', 'blob:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
    },
  },
  crossOriginEmbedderPolicy: false, // Disable for file uploads
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true,
  },
};

// Compression configuration
const compressionOptions = {
  level: 6,
  threshold: 1024, // Only compress responses larger than 1KB
  filter: (req, res) => {
    // Don't compress if the request includes a cache-control no-transform directive
    if (req.headers['cache-control'] && req.headers['cache-control'].includes('no-transform')) {
      return false;
    }
    
    // Compress all responses by default
    return compression.filter(req, res);
  },
};

// Morgan logging configuration
const morganFormat = process.env.NODE_ENV === 'production' 
  ? 'combined' 
  : 'dev';

const morganOptions = {
  skip: (req, res) => {
    // Skip logging for health checks and static files in production
    if (process.env.NODE_ENV === 'production') {
      return req.url === '/health' || req.url.startsWith('/uploads/');
    }
    return false;
  },
  stream: {
    write: (message) => {
      // Use your logger here instead of console.log
    
    },
  },
};

// Request ID middleware
const requestId = (req, res, next) => {
  req.id = req.headers['x-request-id'] || 
           `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  
  // Only set header if headers haven't been sent yet
  if (!res.headersSent) {
    res.setHeader('X-Request-ID', req.id);
  }
  next();
};

// Response time middleware
const responseTime = (req, res, next) => {
  const start = Date.now();
  
  // Use res.on('finish') event to log response time
  res.on('finish', () => {
    const duration = Date.now() - start;
    
    // Log slow requests
    if (duration > 1000) {
      console.warn(`Slow request: ${req.method} ${req.url} - ${duration}ms`);
    }
    
    // Log all requests in development
    if (process.env.NODE_ENV === 'development') {
      console.log(`${req.method} ${req.url} - ${duration}ms`);
    }
  });
  
  next();
};



// API version middleware
const apiVersion = (req, res, next) => {
  // Extract API version from header or URL
  const versionFromHeader = req.headers['api-version'];
  const versionFromUrl = req.url.match(/^\/api\/v(\d+)\//);
  
  req.apiVersion = versionFromHeader || 
                   (versionFromUrl ? versionFromUrl[1] : '1');
  
  // Only set header if headers haven't been sent yet
  if (!res.headersSent) {
    res.setHeader('API-Version', req.apiVersion);
  }
  next();
};

// Device info middleware
const deviceInfo = (req, res, next) => {
  req.device = {
    id: req.headers['x-device-id'],
    platform: req.headers['x-platform'],
    version: req.headers['x-app-version'],
    userAgent: req.headers['user-agent'],
    ip: req.ip || req.connection.remoteAddress,
  };
  next();
};

// Error handling middleware
const errorHandler = (err, req, res, next) => {
  // Log error
  console.error(`Error ${req.id}:`, err);

  // Check if headers have already been sent
  if (res.headersSent) {
    console.error('Headers already sent, cannot send error response');
    return next(err);
  }

  // Default error response
  let status = err.status || err.statusCode || 500;
  let message = err.message || 'Internal Server Error';
  let errors = err.errors || null;

  // Handle specific error types
  if (err.name === 'ValidationError') {
    status = 400;
    message = 'Validation Error';
    errors = Object.values(err.errors).map(e => ({
      field: e.path,
      message: e.message,
    }));
  } else if (err.name === 'CastError') {
    status = 400;
    message = 'Invalid ID format';
  } else if (err.code === 11000) {
    status = 409;
    message = 'Duplicate entry';
    const field = Object.keys(err.keyPattern)[0];
    errors = [{ field, message: `${field} already exists` }];
  } else if (err.name === 'JsonWebTokenError') {
    status = 401;
    message = 'Invalid token';
  } else if (err.name === 'TokenExpiredError') {
    status = 401;
    message = 'Token expired';
  } else if (err.name === 'MulterError') {
    status = 400;
    message = 'File upload error';
  } else if (err.code === 'ERR_HTTP_HEADERS_SENT') {
    // Handle the specific headers already sent error
    console.error('Attempted to send response after headers were sent');
    return; // Don't try to send another response
  }

  // Don't expose internal errors in production
  if (process.env.NODE_ENV === 'production' && status === 500) {
    message = 'Internal Server Error';
    errors = null;
  }

  // Final check before sending response
  try {
    res.status(status).json({
      success: false,
      message,
      errors,
      requestId: req.id,
      timestamp: new Date().toISOString(),
    });
  } catch (responseError) {
    console.error('Error sending error response:', responseError);
  }
};

// 404 handler
const notFound = (req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found',
    path: req.originalUrl,
    method: req.method,
    timestamp: new Date().toISOString(),
  });
};

// Security headers middleware
const securityHeaders = (req, res, next) => {
  // Only set headers if they haven't been sent yet
  if (!res.headersSent) {
    // Remove powered by header
    res.removeHeader('X-Powered-By');
    
    // Add custom security headers
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  }
  
  next();
};

// Rate limiting for different endpoints
const createRateLimit = (windowMs, max, message) => {
  return rateLimit({
    windowMs,
    max,
    message: {
      success: false,
      message,
      retryAfter: Math.ceil(windowMs / 1000),
    },
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => {
      // Skip rate limiting for admin users in development
      if (process.env.NODE_ENV === 'development' && req.user?.role === 'admin') {
        return true;
      }
      return false;
    },
  });
};

// Different rate limits for different endpoints
const rateLimits = {
  general: createRateLimit(15 * 60 * 1000, 200, 'Too many requests'), // 100 requests per 15 minutes
  auth: createRateLimit(15 * 60 * 1000, 10, 'Too many authentication attempts'), // 10 requests per 15 minutes
  upload: createRateLimit(60 * 60 * 1000, 20, 'Too many upload attempts'), // 20 uploads per hour
  strict: createRateLimit(15 * 60 * 1000, 5, 'Too many requests to this endpoint'), // 5 requests per 15 minutes
};

// Maintenance mode middleware
const maintenanceMode = (req, res, next) => {
  if (process.env.MAINTENANCE_MODE === 'true') {
    // Allow admin access during maintenance
    if (req.user?.role === 'admin') {
      return next();
    }
    
    return res.status(503).json({
      success: false,
      message: 'Service temporarily unavailable for maintenance',
      estimatedDowntime: process.env.MAINTENANCE_ESTIMATED_DOWNTIME || 'Unknown',
    });
  }
  next();
};

module.exports = {
  corsOptions,
  helmetOptions,
  compressionOptions,
  morganFormat,
  morganOptions,
  requestId,
  responseTime,
  apiVersion,
  deviceInfo,
  errorHandler,
  notFound,
  securityHeaders,
  maintenanceMode,
};