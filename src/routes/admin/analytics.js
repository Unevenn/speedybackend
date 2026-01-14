const express = require('express');
const User = require('../../models/User');
const Match = require('../../models/Match');
const Message = require('../../models/Message');
const { protectAdminRoute } = require('../../middleware/adminAuth');
// const { rateLimiter } = require('../../middleware/rateLimiter'); // Rate limiter removed for admin routes
const { asyncHandler } = require('../../utils/asyncHandler');

const router = express.Router();

// Apply admin protection to all routes
router.use(protectAdminRoute);

// Rate limiting for admin endpoints - REMOVED
// const adminLimiter = rateLimiter({
//     windowMs: 15 * 60 * 1000, // 15 minutes
//     max: 100 // 100 requests per window
// });

// @route   GET /api/admin/analytics
// @desc    Get analytics data
// @access  Private (Admin only)
router.get('/', asyncHandler(async (req, res) => {
    const { period = '30d' } = req.query;
    
    let dateFilter;
    switch (period) {
        case '7d':
            dateFilter = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
            break;
        case '30d':
            dateFilter = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
            break;
        case '90d':
            dateFilter = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
            break;
        case '1y':
            dateFilter = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
            break;
        default:
            dateFilter = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    }

    const [
        userAnalytics,
        matchAnalytics,
        messageAnalytics,
        engagementAnalytics,
    ] = await Promise.all([
        // User analytics
        User.aggregate([
            { $match: { createdAt: { $gte: dateFilter } } },
            {
                $group: {
                    _id: {
                        $dateToString: { format: '%Y-%m-%d', date: '$createdAt' },
                    },
                    newUsers: { $sum: 1 },
                    verifiedUsers: {
                        $sum: { $cond: [{ $eq: ['$isVerified', true] }, 1, 0] },
                    },
                },
            },
            { $sort: { _id: 1 } },
        ]),

        // Match analytics
        Match.aggregate([
            { $match: { createdAt: { $gte: dateFilter } } },
            {
                $group: {
                    _id: {
                        $dateToString: { format: '%Y-%m-%d', date: '$createdAt' },
                    },
                    totalMatches: { $sum: 1 },
                    successfulMatches: {
                        $sum: { $cond: [{ $eq: ['$isMatched', true] }, 1, 0] },
                    },
                },
            },
            { $sort: { _id: 1 } },
        ]),

        // Message analytics
        Message.aggregate([
            { $match: { createdAt: { $gte: dateFilter } } },
            {
                $group: {
                    _id: {
                        $dateToString: { format: '%Y-%m-%d', date: '$createdAt' },
                    },
                    totalMessages: { $sum: 1 },
                    uniqueSenders: { $addToSet: '$senderId' },
                },
            },
            {
                $project: {
                    _id: 1,
                    totalMessages: 1,
                    uniqueSenders: { $size: '$uniqueSenders' },
                },
            },
            { $sort: { _id: 1 } },
        ]),

        // Engagement analytics
        User.aggregate([
            {
                $match: {
                    lastActiveAt: { $gte: dateFilter },
                },
            },
            {
                $group: {
                    _id: {
                        $dateToString: { format: '%Y-%m-%d', date: '$lastActiveAt' },
                    },
                    activeUsers: { $sum: 1 },
                    avgSessionDuration: { $avg: '$sessionDuration' },
                },
            },
            { $sort: { _id: 1 } },
        ]),
    ]);

    res.status(200).json({
        status: 'success',
        data: {
            period,
            userAnalytics,
            matchAnalytics,
            messageAnalytics,
            engagementAnalytics,
        },
    });
}));

// @route   GET /api/admin/analytics/summary
// @desc    Get analytics summary
// @access  Private (Admin only)
router.get('/summary', asyncHandler(async (req, res) => {
    const now = new Date();
    const lastWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const lastMonth = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
        totalUsers,
        weeklyNewUsers,
        monthlyNewUsers,
        totalMatches,
        weeklyMatches,
        monthlyMatches,
        totalMessages,
        weeklyMessages,
        monthlyMessages,
        activeUsers,
    ] = await Promise.all([
        User.countDocuments(),
        User.countDocuments({ createdAt: { $gte: lastWeek } }),
        User.countDocuments({ createdAt: { $gte: lastMonth } }),
        Match.countDocuments(),
        Match.countDocuments({ createdAt: { $gte: lastWeek } }),
        Match.countDocuments({ createdAt: { $gte: lastMonth } }),
        Message.countDocuments(),
        Message.countDocuments({ createdAt: { $gte: lastWeek } }),
        Message.countDocuments({ createdAt: { $gte: lastMonth } }),
        User.countDocuments({ lastActiveAt: { $gte: lastWeek } }),
    ]);

    res.status(200).json({
        status: 'success',
        data: {
            users: {
                total: totalUsers,
                weekly: weeklyNewUsers,
                monthly: monthlyNewUsers,
                active: activeUsers,
            },
            matches: {
                total: totalMatches,
                weekly: weeklyMatches,
                monthly: monthlyMatches,
            },
            messages: {
                total: totalMessages,
                weekly: weeklyMessages,
                monthly: monthlyMessages,
            },
            engagement: {
                activeUserRate: totalUsers > 0 ? (activeUsers / totalUsers * 100).toFixed(2) : 0,
                weeklyGrowthRate: totalUsers > weeklyNewUsers ? ((weeklyNewUsers / (totalUsers - weeklyNewUsers)) * 100).toFixed(2) : 0,
                monthlyGrowthRate: totalUsers > monthlyNewUsers ? ((monthlyNewUsers / (totalUsers - monthlyNewUsers)) * 100).toFixed(2) : 0,
            },
        },
    });
}));

module.exports = router;