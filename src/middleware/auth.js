const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { asyncMiddleware } = require('../utils/asyncHandler');

const auth = asyncMiddleware(async (req, res, next) => {
  try {
    // Get token from header
    const authHeader = req.header('Authorization');
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'No token provided, authorization denied',
      });
    }

    const token = authHeader.substring(7); // Remove 'Bearer ' prefix

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'No token provided, authorization denied',
      });
    }

    try {
      // Verify token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      
      // Get user from database
      const user = await User.findById(decoded.userId).select('-password');
      
      if (!user) {
        return res.status(401).json({
          success: false,
          message: 'Token is not valid - user not found',
        });
      }

  
      // Check if user is suspended
      if (user.suspendedUntil && user.suspendedUntil > new Date()) {
        return res.status(401).json({
          success: false,
          message: 'Account is temporarily suspended',
          data: {
            suspendedUntil: user.suspendedUntil,
          },
        });
      }

      // Update last active timestamp
      user.lastActiveAt = new Date();
      await user.save({ validateBeforeSave: false });

      // Add user to request object
      req.user = user;
      next();
    } catch (jwtError) {
      if (jwtError.name === 'TokenExpiredError') {
        return res.status(401).json({
          success: false,
          message: 'Token has expired',
          code: 'TOKEN_EXPIRED',
        });
      } else if (jwtError.name === 'JsonWebTokenError') {
        return res.status(401).json({
          success: false,
          message: 'Invalid token',
          code: 'INVALID_TOKEN',
        });
      } else {
        throw jwtError;
      }
    }
  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during authentication',
    });
  }
});

// Optional auth middleware - doesn't fail if no token provided
const optionalAuth = asyncMiddleware(async (req, res, next) => {
  try {
    const authHeader = req.header('Authorization');
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next();
    }

    const token = authHeader.substring(7);
    
    if (!token) {
      return next();
    }

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.userId).select('-password');
      
      if (user && user.isActive) {
        // Update last active timestamp
        user.lastActiveAt = new Date();
        await user.save({ validateBeforeSave: false });
        req.user = user;
      }
    } catch (jwtError) {
      // Silently fail for optional auth
      console.log('Optional auth failed:', jwtError.message);
    }
    
    next();
  } catch (error) {
    console.error('Optional auth middleware error:', error);
    next(); // Continue even if there's an error
  }
});

// Admin role check middleware
const adminAuth = asyncMiddleware(async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
      });
    }

    if (req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Admin access required',
      });
    }

    next();
  } catch (error) {
    console.error('Admin auth middleware error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during admin authentication',
    });
  }
});

// Moderator role check middleware
const moderatorAuth = asyncMiddleware(async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
      });
    }

    if (!['admin', 'moderator'].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Moderator access required',
      });
    }

    next();
  } catch (error) {
    console.error('Moderator auth middleware error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during moderator authentication',
    });
  }
});

// Premium user check middleware
const premiumAuth = asyncMiddleware(async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
      });
    }

    if (!req.user.premium.isActive || req.user.premium.expiresAt < new Date()) {
      return res.status(403).json({
        success: false,
        message: 'Premium subscription required',
        data: {
          isPremium: false,
          expiresAt: req.user.premium.expiresAt,
        },
      });
    }

    next();
  } catch (error) {
    console.error('Premium auth middleware error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during premium authentication',
    });
  }
});

// Verified user check middleware
const verifiedAuth = asyncMiddleware(async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
      });
    }

    if (!req.user.isVerified) {
      return res.status(403).json({
        success: false,
        message: 'Account verification required',
        data: {
          isVerified: false,
        },
      });
    }

    next();
  } catch (error) {
    console.error('Verified auth middleware error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during verification check',
    });
  }
});

// Profile completion check middleware
const profileCompleteAuth = asyncMiddleware(async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
      });
    }

    if (!req.user.profile.isComplete) {
      return res.status(403).json({
        success: false,
        message: 'Profile completion required',
        data: {
          isComplete: false,
          completedSteps: req.user.profile.setupSteps,
        },
      });
    }

    next();
  } catch (error) {
    console.error('Profile complete auth middleware error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during profile completion check',
    });
  }
});

module.exports = {
  auth,
  optionalAuth,
  adminAuth,
  moderatorAuth,
  premiumAuth,
  verifiedAuth,
  profileCompleteAuth,
};