const express = require('express');
const User = require('../../models/User');
const Report = require('../../models/Report');
const Notification = require('../../models/Notification');
const { protectAdminRoute } = require('../../middleware/adminAuth');
const { validateInput } = require('../../middleware/validation');
const { asyncHandler } = require('../../utils/asyncHandler');

const router = express.Router();

// Apply admin protection to all routes
router.use(protectAdminRoute);

// @route   GET /api/admin/reports
// @desc    Get user reports
// @access  Private (Admin only)
router.get('/', asyncHandler(async (req, res) => {
    const { page = 1, limit = 20, status = 'pending' } = req.query;

    const query = {};
    if (status && status !== 'all') {
        query.status = status;
    }

    const reports = await Report.find(query)
        .populate('reporterId', 'name email profileImages')
        .populate('reportedUserId', 'name email profileImages')
        .sort({ createdAt: -1 })
        .skip((parseInt(page) - 1) * parseInt(limit))
        .limit(parseInt(limit));

    const total = await Report.countDocuments(query);

    res.status(200).json({
        status: 'success',
        data: {
            reports,
            pagination: {
                total,
                page: parseInt(page),
                limit: parseInt(limit),
                pages: Math.ceil(total / parseInt(limit)),
            },
        },
    });
}));

// @route   PUT /api/admin/reports/:reportId/resolve
// @desc    Resolve user report
// @access  Private (Admin only)
router.put('/:reportId/resolve', validateInput({
    action: { 
        type: 'string', 
        enum: ['dismiss', 'warn', 'suspend', 'ban', 'remove_profile'], 
        required: true 
    },
    reason: { type: 'string', required: true },
}), asyncHandler(async (req, res) => {
    const { action, reason } = req.body;
    const { reportId } = req.params;

    const report = await Report.findById(reportId);

    if (!report) {
        return res.status(404).json({
            status: 'error',
            message: 'Report not found'
        });
    }

    // Update report status
    report.status = action === 'dismiss' ? 'dismissed' : 'resolved';
    report.reviewedBy = req.user.id;
    report.reviewedAt = new Date();
    report.reviewNotes = reason;
    
    // Map action to schema enum if needed, or store directly if it matches
    // Schema has: 'none', 'warning', 'temporary_ban', 'permanent_ban', 'profile_removal'
    // Input has: 'dismiss', 'warn', 'suspend', 'ban', 'remove_profile'
    
    let actionTaken = 'none';
    if (action === 'warn') actionTaken = 'warning';
    if (action === 'suspend') actionTaken = 'temporary_ban';
    if (action === 'ban') actionTaken = 'permanent_ban';
    if (action === 'remove_profile') actionTaken = 'profile_removal';
    
    report.actionTaken = actionTaken;
    
    await report.save();

    // Apply action on the reported user
    if (action !== 'dismiss') {
        const userId = report.reportedUserId;
        const user = await User.findById(userId);
        
        if (user) {
            if (action === 'suspend' || action === 'ban') {
                await User.findByIdAndUpdate(userId, {
                    isActive: false,
                    suspendedUntil: action === 'suspend' ? 
                        new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) : // 7 days for suspension
                        null, // Permanent for ban
                });
            }
            
            // Send notification to user
            await Notification.create({
                userId: userId,
                title: `Account Action: ${action === 'suspend' ? 'Suspended' : (action === 'ban' ? 'Banned' : 'Warning')}`,
                message: reason,
                type: 'system',
                priority: 'high',
            });
        }
    }

    res.status(200).json({
        status: 'success',
        message: 'Report resolved successfully',
        data: { action, reason }
    });
}));

module.exports = router;
