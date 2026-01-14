const express = require('express');
const jwt = require('jsonwebtoken');
const { asyncHandler } = require('../../utils/asyncHandler');
const Admin = require('../../models/Admin');
// const { adminLimiter } = require('../../middleware/rateLimiter'); // Rate limiter removed for admin routes
const { protectAdminRoute } = require('../../middleware/adminAuth');
const { body, validationResult } = require('express-validator');

// Validation middleware for admin login
const validateAdminLogin = [
  body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Please provide a valid email'),
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
];

const router = express.Router();

// @route   POST /api/admin/auth/login
// @desc    Admin login
// @access  Public
router.post('/login', validateAdminLogin, asyncHandler(async (req, res) => {
  // Check for validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array()
    });
  }

  const { email, password } = req.body;

  try {
    // Find admin by email
    const admin = await Admin.findByEmail(email);
    
    if (!admin) {
      return res.status(401).json({
        success: false,
        message: 'Invalid admin credentials'
      });
    }



    // Check if admin account is locked
    if (admin.isLocked) {
      return res.status(423).json({
        success: false,
        message: 'Account is temporarily locked due to multiple failed login attempts. Please try again later.'
      });
    }

    // Check password
    const isPasswordValid = await admin.comparePassword(password);
    
    if (!isPasswordValid) {
      // Increment login attempts
      await admin.incLoginAttempts();
      
      return res.status(401).json({
        success: false,
        message: 'Invalid admin credentials'
      });
    }

    // Reset login attempts on successful login
    await admin.resetLoginAttempts();

    // Generate JWT token
    const token = jwt.sign(
      { id: admin._id, type: 'admin' },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    res.status(200).json({
      success: true,
      message: 'Admin login successful',
      data: {
        token,
        admin: {
          id: admin._id,
          email: admin.email,
          name: admin.name,
          role: admin.role,
          permissions: admin.permissions,
          lastLogin: admin.lastLogin
        }
      }
    });
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error during login'
    });
  }
}));

// @route   GET /api/admin/auth/profile
// @desc    Get admin profile (for token validation)
// @access  Private (Admin only)
router.get('/profile', protectAdminRoute, asyncHandler(async (req, res) => {
  try {
    const admin = await Admin.findById(req.admin.id).select('-password');
    
    if (!admin) {
      return res.status(404).json({
        success: false,
        message: 'Admin not found'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Admin profile retrieved successfully',
      data: {
        id: admin._id,
        email: admin.email,
        name: admin.name,
        role: admin.role,
        permissions: admin.permissions,
        lastLogin: admin.lastLogin,
        isActive: admin.isActive
      }
    });
  } catch (error) {
    console.error('Get admin profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error while fetching profile'
    });
  }
}));

// @route   GET /api/admin/auth/dashboard-stats
// @desc    Get dashboard statistics
// @access  Private (Admin only)
router.get('/dashboard-stats', protectAdminRoute, asyncHandler(async (req, res) => {
  try {
    const User = require('../../models/User');
    const Match = require('../../models/Match');
    
    // Get total users count
    const totalUsers = await User.countDocuments();
    
    // Get active users count (users who logged in within last 30 days)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const activeUsers = await User.countDocuments({
      lastLogin: { $gte: thirtyDaysAgo }
    });
    
    // Get total matches count
    const totalMatches = await Match.countDocuments();
    
    // Get today's signups
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    
    const todaySignups = await User.countDocuments({
      createdAt: {
        $gte: today,
        $lt: tomorrow
      }
    });
    
    res.json({
      success: true,
      data: {
        totalUsers,
        activeUsers,
        totalMatches,
        todaySignups
      }
    });
  } catch (error) {
    console.error('Dashboard stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch dashboard statistics'
    });
  }
}));

// @route   GET /api/admin/auth/recent-activity
// @desc    Get recent activity for dashboard
// @access  Private (Admin only)
router.get('/recent-activity', protectAdminRoute, asyncHandler(async (req, res) => {
  try {
    const User = require('../../models/User');
    const Match = require('../../models/Match');
    const Message = require('../../models/Message');
    
    const activities = [];
    
    // Get recent user signups (last 10)
    const recentUsers = await User.find({})
      .sort({ createdAt: -1 })
      .limit(5)
      .select('name createdAt');
    
    recentUsers.forEach(user => {
      activities.push({
        type: 'user_signup',
        description: `New user ${user.name} signed up`,
        createdAt: user.createdAt
      });
    });
    
    // Get recent matches (last 5)
    const recentMatches = await Match.find({})
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('user1 user2', 'name')
      .select('user1 user2 createdAt');
    
    recentMatches.forEach(match => {
      if (match.user1 && match.user2) {
        activities.push({
          type: 'match_created',
          description: `${match.user1.name} and ${match.user2.name} matched`,
          createdAt: match.createdAt
        });
      }
    });
    
    // Sort all activities by date
    activities.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    
    res.json({
      success: true,
      data: activities.slice(0, 10) // Return top 10 activities
    });
  } catch (error) {
    console.error('Recent activity error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch recent activity'
    });
  }
}));

module.exports = router;