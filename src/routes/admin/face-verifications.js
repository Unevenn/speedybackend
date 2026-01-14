const express = require('express');
const FaceVerification = require('../../models/FaceVerification');
const User = require('../../models/User');
const { protectAdminRoute } = require('../../middleware/adminAuth');
const { validateInput } = require('../../middleware/validation');
const { asyncHandler } = require('../../utils/asyncHandler');

const router = express.Router();

// Apply admin protection to all routes
router.use(protectAdminRoute);

// @route   GET /api/admin/face-verifications
// @desc    Get all face verifications with pagination and filtering
// @access  Private (Admin only)
router.get('/', asyncHandler(async (req, res) => {
    const {
        page = 1,
        limit = 20,
        status,
        userId,
        startDate,
        endDate,
        sortBy = 'createdAt',
        sortOrder = 'desc'
    } = req.query;

    const query = {};

    // Filter by status
    if (status && status !== 'all') {
        query.status = status;
    }

    // Filter by userId
    if (userId) {
        query.userId = userId;
    }

    // Filter by date range
    if (startDate || endDate) {
        query.createdAt = {};
        if (startDate) query.createdAt.$gte = new Date(startDate);
        if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const sortOptions = {};
    sortOptions[sortBy] = sortOrder === 'desc' ? -1 : 1;

    const [verifications, total] = await Promise.all([
        FaceVerification.find(query)
            .populate('userId', 'name email profileImages')
            .sort(sortOptions)
            .skip(skip)
            .limit(parseInt(limit))
            .lean(),
        FaceVerification.countDocuments(query)
    ]);

    res.status(200).json({
        status: 'success',
        data: {
            verifications,
            pagination: {
                total,
                page: parseInt(page),
                limit: parseInt(limit),
                pages: Math.ceil(total / parseInt(limit))
            }
        }
    });
}));

// @route   GET /api/admin/face-verifications/:id
// @desc    Get face verification by ID
// @access  Private (Admin only)
router.get('/:id', asyncHandler(async (req, res) => {
    const verification = await FaceVerification.findById(req.params.id)
        .populate('userId', 'name email profileImages')
        .lean();

    if (!verification) {
        return res.status(404).json({
            status: 'error',
            message: 'Face verification not found'
        });
    }

    res.status(200).json({
        status: 'success',
        data: { verification }
    });
}));

// @route   PUT /api/admin/face-verifications/:id
// @desc    Update face verification status (Manual Review)
// @access  Private (Admin only)
router.put('/:id', validateInput({
    status: { 
        type: 'string', 
        enum: ['approved', 'rejected', 'pending'], 
        required: true 
    },
    notes: { type: 'string' }
}), asyncHandler(async (req, res) => {
    const { status, notes } = req.body;
    
    const verification = await FaceVerification.findById(req.params.id);

    if (!verification) {
        return res.status(404).json({
            status: 'error',
            message: 'Face verification not found'
        });
    }

    // Update verification
    verification.status = status;
    verification.isSuccessful = status === 'approved';
    if (notes) verification.notes = notes;
    
    // Add manual review metadata if not present or update it
    // Note: The schema doesn't explicitly have a 'manualReview' field but 'notes' is there.
    // We can add detailed info to notes or use aiAnalysis field if we want to store structured data, 
    // but let's stick to the schema we saw earlier.
    
    await verification.save();

    // If approved, we should probably update the user's verification status too
    if (status === 'approved') {
        await User.findByIdAndUpdate(verification.userId, {
            isVerified: true,
            verifiedAt: new Date()
        });
    }

    res.status(200).json({
        status: 'success',
        message: `Verification ${status}`,
        data: { verification }
    });
}));

module.exports = router;
