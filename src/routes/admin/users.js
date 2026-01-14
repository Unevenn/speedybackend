const express = require('express');
const mongoose = require('mongoose');
const User = require('../../models/User');
const Match = require('../../models/Match');
const Message = require('../../models/Message');
const Notification = require('../../models/Notification');
const VerifiedProfileImage = require('../../models/VerifiedProfileImage');
const QuizResponse = require('../../models/QuizResponse');
const CreditLog = require('../../models/CreditLog');
const { protectAdminRoute } = require('../../middleware/adminAuth');
const { validateInput, Joi } = require('../../middleware/validation');
const { sendPushToUser } = require('../../middleware/sendNotification');
const { getLocalizedText, getUserLocale } = require('../../utils/localization');
// const { rateLimiter } = require('../../middleware/rateLimiter'); // Rate limiter removed for admin routes
const { asyncHandler } = require('../../utils/asyncHandler');
const triggerService = require('../../services/triggerService');

const router = express.Router();

// Apply admin protection to all routes
router.use(protectAdminRoute);

// Rate limiting for admin endpoints - REMOVED
// const adminLimiter = rateLimiter({
//     windowMs: 15 * 60 * 1000, // 15 minutes
//     max: 100 // 100 requests per window
// });

const { assignPremiumRosette } = require('../../utils/levelSystem');

// @route   POST /api/admin/users/:userId/grant-premium
// @desc    Grant premium status to user and schedule scenarios
// @access  Private (Admin only)
router.post('/:userId/grant-premium', asyncHandler(async (req, res) => {
    const { userId } = req.params;
    const user = await User.findById(userId);

    if (!user) {
        return res.status(404).json({
            status: 'error',
            message: 'User not found'
        });
    }

    // Grant premium
    user.subscribeStatus = 'admin_premium';
    await user.save({ validateBeforeSave: false });

    // Schedule scenarios
    try {
        await triggerService.schedulePremiumScenarios(user._id);
        await assignPremiumRosette(user._id);
    } catch (error) {
        console.error('Error scheduling scenarios or assigning rosette:', error);
    }

    res.status(200).json({
        status: 'success',
        message: 'Premium granted and scenarios scheduled',
        data: {
            user: {
                _id: user._id,
                subscribeStatus: user.subscribeStatus,
                credit: user.credit
            }
        }
    });
}));

// @route   GET /api/admin/users/statistics
// @desc    Get user statistics
// @access  Private (Admin only)
router.get('/statistics', asyncHandler(async (req, res) => {
    const [totalUsers, maleUsers, femaleUsers] = await Promise.all([
        User.countDocuments({ other: false }),
        User.countDocuments({ gender: 'male', other: false }),
        User.countDocuments({ gender: 'female', other: false })
    ]);
    var data = {
        totalUsers,
        maleUsers,
        femaleUsers
    }
    console.log(data)
    res.status(200).json({
        status: 'success',
        data: data
    });
}));

// @route   GET /api/admin/users/profile-images
// @desc    Get only profileImages arrays of the most recently registered users
// @access  Private (Admin only)
router.get('/profile-images', asyncHandler(async (req, res) => {
    const skip = parseInt(req.query.skip) || 0;
    const limit = parseInt(req.query.limit) || 10;
    // includeGoogle: default true. If 'false', filter out googleusercontent images.
    const includeGoogle = req.query.includeGoogle !== 'false';
    // onlyUnverified: default false. If 'true', exclude URLs marked verified.
    const onlyUnverified = req.query.onlyUnverified === 'true';
    // onlyVerified: default false. If 'true', include ONLY URLs marked verified.
    const onlyVerified = req.query.onlyVerified === 'true';

    const users = await User.find({ other: false })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select('profileImages');

    // Flatten to return ONLY the profileImages array as requested
    let images = users.flatMap(u => Array.isArray(u.profileImages) ? u.profileImages : []);

    // Optionally filter out Google-hosted images
    let filtered = includeGoogle
        ? images.filter((url) => typeof url === 'string')
        : images.filter((url) => typeof url === 'string' && !url.includes('googleusercontent'));

    // Optionally filter by verification state
    if ((onlyUnverified || onlyVerified) && filtered.length > 0) {
        // Only consider it "verified" if it has verifiedAt (manual verification)
        const verifiedSubset = await VerifiedProfileImage.find({ 
            url: { $in: filtered },
            verifiedAt: { $exists: true, $ne: null }
        }).select('url');
        
        const verifiedSet = new Set(verifiedSubset.map(v => v.url));
        if (onlyUnverified) {
            filtered = filtered.filter(url => !verifiedSet.has(url));
        } else if (onlyVerified) {
            filtered = filtered.filter(url => verifiedSet.has(url));
        }
    }

    // Fetch AI analysis and details
    const detailsDocs = await VerifiedProfileImage.find({ url: { $in: filtered } }).lean();
    const detailsMap = new Map(detailsDocs.map(doc => [doc.url, doc]));

    const responseData = filtered.map(url => {
        const detail = detailsMap.get(url);
        return {
            url,
            // It is verified if verifiedAt exists
            isVerified: !!(detail && detail.verifiedAt),
            aiAnalysis: detail?.aiAnalysis || null,
            finalStatus: detail?.finalStatus || 'pending',
            detail: detail // send whole object just in case
        };
    });

    // Return objects instead of strings
    return res.status(200).json(responseData);
}));

// @route   GET /api/admin/users/ai-analyses
// @desc    List AI photo analyses from VerifiedProfileImage
// @access  Private (Admin only)
router.get('/ai-analyses', asyncHandler(async (req, res) => {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;
    const { finalStatus, isApproved, hasContactInfo, nsfwMin, nsfwMax, search, userId } = req.query;

    const query = {};
    if (finalStatus) query.finalStatus = finalStatus;
    if (typeof isApproved !== 'undefined') query['aiAnalysis.isApproved'] = isApproved === 'true';
    if (typeof hasContactInfo !== 'undefined') query['aiAnalysis.hasContactInfo'] = hasContactInfo === 'true';
    if (userId && mongoose.Types.ObjectId.isValid(userId)) query.userId = new mongoose.Types.ObjectId(userId);
    if (search && typeof search === 'string' && search.trim()) query.url = { $regex: search.trim(), $options: 'i' };

    const nsfwFilter = {};
    const min = nsfwMin ? parseFloat(nsfwMin) : undefined;
    const max = nsfwMax ? parseFloat(nsfwMax) : undefined;
    if (Number.isFinite(min)) nsfwFilter.$gte = min;
    if (Number.isFinite(max)) nsfwFilter.$lte = max;
    if (Object.keys(nsfwFilter).length > 0) query['aiAnalysis.nsfwScore'] = nsfwFilter;

    const [items, total] = await Promise.all([
        VerifiedProfileImage.find(query)
            .sort({ analyzedAt: -1 })
            .skip(skip)
            .limit(limit)
            .select('url userId aiProvider aiModel analyzedAt verifiedAt finalStatus aiAnalysis manualReview')
            .lean(),
        VerifiedProfileImage.countDocuments(query)
    ]);

    res.status(200).json({
        status: 'success',
        data: items,
        pagination: {
            total,
            page,
            pages: Math.ceil(total / limit),
            limit
        }
    });
}));

// @route   DELETE /api/admin/users/profile-images
// @desc    Remove a specific image URL from all users' profileImages arrays
// @access  Private (Admin only)
router.delete('/profile-images', asyncHandler(async (req, res) => {
    const { imageUrl } = req.body || {};
    if (!imageUrl || typeof imageUrl !== 'string') {
        return res.status(400).json({ message: 'imageUrl is required' });
    }

    const result = await User.updateMany(
        { profileImages: imageUrl, other: false },
        { $pull: { profileImages: imageUrl } }
    );

    return res.status(200).json({
        status: 'success',
        message: 'Image removed',
        matched: result.matchedCount || result.nMatched,
        modified: result.modifiedCount || result.nModified,
    });
}));

// @route   POST /api/admin/users/profile-images/verify
// @desc    Mark a profile image URL as verified
// @access  Private (Admin only)
router.post('/profile-images/verify', asyncHandler(async (req, res) => {
    const { url, userId, notes } = req.body || {};
    if (!url || typeof url !== 'string') {
        return res.status(400).json({ status: 'error', message: 'url is required' });
    }

    let userObjectId = null;
    if (userId) {
        if (!mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({ status: 'error', message: 'Invalid userId' });
        }
        userObjectId = new mongoose.Types.ObjectId(userId);
    }

    const doc = await VerifiedProfileImage.findOneAndUpdate(
        { url },
        {
            url,
            userId: userObjectId || undefined,
            verifiedBy: req.admin?._id,
            verifiedAt: new Date(),
            notes: typeof notes === 'string' ? notes : undefined,
            manualReview: {
                reviewed: true,
                reviewedBy: req.admin?._id,
                reviewedAt: new Date(),
                decision: 'approved',
                reviewNotes: notes
            },
            finalStatus: 'approved',
            'aiAnalysis.isApproved': true
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Add to User's profileImages if not present
    if (userObjectId) {
        const user = await User.findById(userObjectId);
        if (user) {
            const imgs = Array.isArray(user.profileImages) ? user.profileImages : [];
            if (!imgs.includes(url)) {
                imgs.push(url);
                user.profileImages = imgs;
                await user.save({ validateBeforeSave: false });
            }
        }
    }

    return res.status(200).json({ status: 'success', data: { verified: doc } });
}));

// @route   POST /api/admin/users/profile-images/reject
// @desc    Reject a profile image URL (Manual Review)
// @access  Private (Admin only)
router.post('/profile-images/reject', asyncHandler(async (req, res) => {
    const { url, userId, reason } = req.body || {};
    if (!url || typeof url !== 'string') {
        return res.status(400).json({ status: 'error', message: 'url is required' });
    }

    let userObjectId = null;
    if (userId && mongoose.Types.ObjectId.isValid(userId)) {
        userObjectId = new mongoose.Types.ObjectId(userId);
    }

    const doc = await VerifiedProfileImage.findOneAndUpdate(
        { url },
        {
            url,
            userId: userObjectId || undefined,
            manualReview: {
                reviewed: true,
                reviewedBy: req.admin?._id,
                reviewedAt: new Date(),
                decision: 'rejected',
                reviewNotes: reason
            },
            finalStatus: 'rejected',
            'aiAnalysis.isApproved': false
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Remove from User's profileImages and send notification
    if (userObjectId) {
        await User.updateOne({ _id: userObjectId }, { $pull: { profileImages: url } });

        try {
            const user = await User.findById(userObjectId).select('deviceLocale pushToken notificationSettings preferences');
            if (user) {
                const userLocale = getUserLocale(user);
                const title = getLocalizedText('profile_image_rejected_title', userLocale);
                const body = getLocalizedText('profile_image_rejected_body', userLocale, { reason: reason || 'Policy violation' });

                await Notification.createSystemNotification(
                    userObjectId,
                    title,
                    body,
                    {
                        type: 'image_rejected',
                        reason: reason,
                        imageUrl: url
                    }
                );

                await sendPushToUser(
                    userObjectId,
                    { title, body },
                    { type: 'system', category: 'image_rejected', reason, imageUrl: url }
                );
            }
        } catch (err) {
            console.error('Error sending rejection notification:', err);
        }
    }

    return res.status(200).json({ status: 'success', data: { rejected: doc } });
}));

// @route   DELETE /api/admin/users/profile-images/verify
// @desc    Remove verification mark for a profile image URL
// @access  Private (Admin only)
router.delete('/profile-images/verify', asyncHandler(async (req, res) => {
    const { url } = req.body || {};
    if (!url || typeof url !== 'string') {
        return res.status(400).json({ status: 'error', message: 'url is required' });
    }
    const result = await VerifiedProfileImage.deleteOne({ url });
    return res.status(200).json({ status: 'success', removed: result.deletedCount === 1 });
}));

// @route   GET /api/admin/users
// @desc    Get all users with pagination and filters
// @access  Private (Admin only)
router.get('/', asyncHandler(async (req, res) => {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    // Build query based on filters
    const query = { other: false };

    if (req.query.status === 'active') query.isActive = true;
    if (req.query.status === 'inactive') query.isActive = false;
    if (typeof req.query.gender === 'string' && req.query.gender.trim()) {
        query.gender = req.query.gender.trim().toLowerCase();
    }
    
    // Premium filter
    if (req.query.isPremium === 'true') {
        query.subscribeStatus = { $ne: 'None' };
    } else if (req.query.isPremium === 'false') {
        query.subscribeStatus = 'None';
    }

    if (req.query.search) {
        query.$or = [
            { name: { $regex: req.query.search, $options: 'i' } },
            { email: { $regex: req.query.search, $options: 'i' } }
        ];
    }

    // Additional filters
    const { referrer, deviceLocale, deviceCountry, ipCountryLocale, ipCountry, ipCity } = req.query;
    if (typeof referrer === 'string' && referrer.trim()) {
        const ref = referrer.trim().toLowerCase();
        const patterns = {
            facebook: '(facebook|apps\\.facebook\\.com|fbclid|utm_source=facebook)',
            google: '(gclid)',
            organic: '(utm_medium=(organic|direct)|organic|direct)',
            instagram: '(instagram|utm_source=instagram)'
        };
        const pattern = patterns[ref];
        if (pattern) {
            query.referrer = { $regex: pattern, $options: 'i' };
        } else {
            query.referrer = { $regex: referrer.trim(), $options: 'i' };
        }
    }
    if (typeof deviceLocale === 'string' && deviceLocale.trim()) {
        query.deviceLocale = deviceLocale.trim();
    }
    if (typeof deviceCountry === 'string' && deviceCountry.trim()) {
        query.deviceCountry = deviceCountry.trim();
    }
    if (typeof ipCountryLocale === 'string' && ipCountryLocale.trim()) {
        query['ipInfo.countryLocale'] = ipCountryLocale.trim();
    }
    if (typeof ipCountry === 'string' && ipCountry.trim()) {
        query['ipInfo.country'] = ipCountry.trim();
    }
    if (typeof ipCity === 'string' && ipCity.trim()) {
        query['ipInfo.city'] = ipCity.trim();
    }

    // Execute query with pagination
    const [users, total] = await Promise.all([
        User.find(query)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit),
        User.countDocuments(query)
    ]);

    res.status(200).json({
        status: 'success',
        total,
        page,
        pages: Math.ceil(total / limit),
        users
    });
}));

// @route   GET /api/admin/users/ip-country-locales/top
// @desc    Get top ipInfo.countryLocale values
// @access  Private (Admin only)
router.get('/ip-country-locales/top', asyncHandler(async (req, res) => {
    const limit = parseInt(req.query.limit) || 20;
    const results = await User.aggregate([
        {
            $match: {
                other: false,
                'ipInfo.countryLocale': { $exists: true, $ne: null, $ne: '' }
            }
        },
        {
            $group: {
                _id: '$ipInfo.countryLocale',
                count: { $sum: 1 }
            }
        },
        { $sort: { count: -1 } },
        { $limit: limit }
    ]);

    const data = results.map(r => ({ code: r._id, count: r.count }));
    res.status(200).json({ status: 'success', data });
}));

// @route   GET /api/admin/users/ip-countries/top
// @desc    Get top ipInfo.country values
// @access  Private (Admin only)
router.get('/ip-countries/top', asyncHandler(async (req, res) => {
    const limit = parseInt(req.query.limit) || 20;
    const results = await User.aggregate([
        { $match: { other: false, 'ipInfo.country': { $exists: true, $ne: null, $ne: '' } } },
        { $group: { _id: '$ipInfo.country', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: limit }
    ]);

    const data = results.map(r => ({ code: r._id, count: r.count }));
    res.status(200).json({ status: 'success', data });
}));

// @route   GET /api/admin/users/ip-cities/top
// @desc    Get top ipInfo.city values
// @access  Private (Admin only)
router.get('/ip-cities/top', asyncHandler(async (req, res) => {
    const limit = parseInt(req.query.limit) || 20;
    const results = await User.aggregate([
        { $match: { other: false, 'ipInfo.city': { $exists: true, $ne: null, $ne: '' } } },
        { $group: { _id: '$ipInfo.city', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: limit }
    ]);

    const data = results.map(r => ({ code: r._id, count: r.count }));
    res.status(200).json({ status: 'success', data });
}));

// @route   GET /api/admin/users/:id
// @desc    Get single user details
// @access  Private (Admin only)
router.get('/:id', asyncHandler(async (req, res) => {
    // Validate ObjectId format
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid user ID format'
        });
    }
  
    const user = await User.findOne({ _id: new mongoose.Types.ObjectId(req.params.id), other: false })
        .select('-password -refreshTokens')
        .populate('blockedUsers', 'name email');

    if (!user) {
        return res.status(404).json({
            status: 'error',
            message: 'User not found'
        });
    }

    // Get user statistics
    const [matchCount, messageCount, notificationCount, quizResponses] = await Promise.all([
        Match.countDocuments({
            $or: [{ senderId: user._id }, { receiverId: user._id }],
        }),
        Message.countDocuments({
            $or: [{ senderId: user._id }, { receiverId: user._id }],
        }),
        Notification.countDocuments({ userId: user._id }),
        QuizResponse.find({ userId: user._id }).select('quizType score completedAt'),
    ]);

    res.status(200).json({
        status: 'success',
        data: {
            user,
            statistics: {
                matchCount,
                messageCount,
                notificationCount,
                quizResponses,
            },
        }
    });
}));

// @route   GET /api/admin/users/:id/credit-logs
// @desc    Get credit logs for a user (paginated)
// @access  Private (Admin only)
router.get('/:id/credit-logs', asyncHandler(async (req, res) => {
    const { id } = req.params;
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 50;
    const type = req.query.type || 'all'; // 'all', 'expense', 'income'
    const skip = (page - 1) * limit;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid user ID format'
        });
    }

    const objectId = new mongoose.Types.ObjectId(id);

    const spendActions = [
        'message_text', 
        'credit_subtract', 
        'call_voice', 
        'call_video', 
        'boost_purchase', 
        'boost_convert'
    ];
    
    const incomeActions = ['credit_add',"subscription_credit","default_credit"];

    let matchQuery = { userId: objectId };
    if (type === 'expense') {
        matchQuery.action = { $in: spendActions };
    } else if (type === 'income') {
        matchQuery.action = { $in: incomeActions };
    }

    const pipeline = [
        { $match: matchQuery },
        { $sort: { createdAt: -1 } },
        { $skip: skip },
        { $limit: limit },
        {
            $addFields: {
                contextMatchIdObj: {
                    $cond: [
                        { $and: [
                            { $ne: ['$context.matchId', null] },
                            { $ne: ['$context.matchId', ''] }
                        ] },
                        { $convert: { input: '$context.matchId', to: 'objectId', onError: null, onNull: null } },
                        null
                    ]
                },
                contextMessageIdObj: {
                    $cond: [
                        { $and: [
                            { $ne: ['$context.messageId', null] },
                            { $ne: ['$context.messageId', ''] }
                        ] },
                        { $convert: { input: '$context.messageId', to: 'objectId', onError: null, onNull: null } },
                        null
                    ]
                }
            }
        },
        {
            $lookup: {
                from: 'messages',
                localField: 'contextMessageIdObj',
                foreignField: '_id',
                as: 'message'
            }
        },
        { $unwind: { path: '$message', preserveNullAndEmptyArrays: true } },
        {
            $lookup: {
                from: 'matches',
                localField: 'contextMatchIdObj',
                foreignField: '_id',
                as: 'match'
            }
        },
        { $unwind: { path: '$match', preserveNullAndEmptyArrays: true } },
        {
            $addFields: {
                otherUserId: {
                    $cond: [
                        { $eq: ['$match.senderId', objectId] },
                        '$match.receiverId',
                        '$match.senderId'
                    ]
                }
            }
        },
        {
            $lookup: {
                from: 'users',
                localField: 'otherUserId',
                foreignField: '_id',
                as: 'otherUser'
            }
        },
        { $unwind: { path: '$otherUser', preserveNullAndEmptyArrays: true } },
        {
            $project: {
                _id: 1,
                userId: 1,
                action: 1,
                amount: 1,
                balanceBefore: 1,
                balanceAfter: 1,
                context: 1,
                createdAt: 1,
                messageContent: '$message.content',
                matchId: '$match._id',
                otherUserId: '$otherUser._id',
                otherUserName: '$otherUser.name',
                otherUserImage: {
                    $cond: [
                        { $gt: [{ $size: { $ifNull: ['$otherUser.profileImages', []] } }, 0] },
                        { $arrayElemAt: ['$otherUser.profileImages', 0] },
                        null
                    ]
                }
            }
        }
    ];

    const [logs, total, stats] = await Promise.all([
        CreditLog.aggregate(pipeline),
        CreditLog.countDocuments(matchQuery),
        CreditLog.aggregate([
            { $match: { userId: objectId } },
            { $group: {
                _id: '$action',
                totalAmount: { $sum: '$amount' },
                count: { $sum: 1 }
            }}
        ])
    ]);

    let totalSpent = 0;
    let totalIncome = 0;
    const breakdown = {};

    stats.forEach(s => {
        breakdown[s._id] = { total: s.totalAmount, count: s.count };
        if (spendActions.includes(s._id)) {
            totalSpent += s.totalAmount;
        } else if (incomeActions.includes(s._id)) {
            totalIncome += s.totalAmount;
        }
    });

    res.status(200).json({
        status: 'success',
        data: {
            logs,
            total,
            stats: {
                totalSpent,
                totalIncome,
                breakdown
            },
            totalPages: Math.ceil(total / limit),
            currentPage: page,
            pageSize: limit,
        }
    });
}));

// @route   PUT /api/admin/users/:id
// @desc    Update user
// @access  Private (Admin only)
router.put('/:id', asyncHandler(async (req, res) => {
    // Validate ObjectId format
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid user ID format'
        });
    }
  console.log(req.params)
    const user = await User.findOneAndUpdate(
        { _id: new mongoose.Types.ObjectId(req.params.id), other: false },
        req.body,
        { new: true, runValidators: true }
    );

    if (!user) {
        return res.status(404).json({
            status: 'error',
            message: 'User not found'
        });
    }

    res.status(200).json({
        status: 'success',
        data: { user }
    });
}));

// @route   PUT /api/admin/users/:id/toggle-status
// @desc    Toggle user status
// @access  Private (Admin only)
router.put('/:id/toggle-status', asyncHandler(async (req, res) => {
    // Validate ObjectId format
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid user ID format'
        });
    }

    const user = await User.findOne({ _id: new mongoose.Types.ObjectId(req.params.id), other: false });

    if (!user) {
        return res.status(404).json({
            status: 'error',
            message: 'User not found'
        });
    }

    user.isActive = !user.isActive;
    await user.save();

    res.status(200).json({
        status: 'success',
        data: { user }
    });
}));

// @route   PUT /api/admin/users/:id/status
// @desc    Update user status with reason
// @access  Private (Admin only)
router.put('/:id/status', validateInput({
    isActive: { type: 'boolean', required: true },
    reason: { type: 'string', required: false },
}), asyncHandler(async (req, res) => {
    // Validate ObjectId format
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid user ID format'
        });
    }

    const { isActive, reason } = req.body;

    const user = await User.findOneAndUpdate(
        { _id: new mongoose.Types.ObjectId(req.params.id), other: false },
        {
            isActive,
            $push: {
                'adminActions': {
                    action: isActive ? 'activated' : 'deactivated',
                    reason: reason || '',
                    performedBy: req.user.id,
                    performedAt: new Date(),
                },
            },
        },
        { new: true }
    ).select('-password -refreshTokens');

    if (!user) {
        return res.status(404).json({
            status: 'error',
            message: 'User not found'
        });
    }



    res.status(200).json({
        status: 'success',
        message: `User ${isActive ? 'activated' : 'deactivated'} successfully`,
        data: { user }
    });
}));

// @route   PUT /api/admin/users/:id/verify
// @desc    Verify user account
// @access  Private (Admin only)
router.put('/:id/verify', asyncHandler(async (req, res) => {
    // Validate ObjectId format
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid user ID format'
        });
    }

    const user = await User.findOneAndUpdate(
        { _id: new mongoose.Types.ObjectId(req.params.id), other: false },
        {
            isVerified: true,
            verifiedAt: new Date(),
            $push: {
                'adminActions': {
                    action: 'verified',
                    reason: 'Manual verification by admin',
                    performedBy: req.user.id,
                    performedAt: new Date(),
                },
            },
        },
        { new: true }
    ).select('-password -refreshTokens');

    if (!user) {
        return res.status(404).json({
            status: 'error',
            message: 'User not found'
        });
    }

    // Send verification notification
    await Notification.create({
        userId: user._id,
        title: 'Account Verified',
        message: 'Your account has been verified! You now have access to all features.',
        type: 'system',
        priority: 'normal',
    });

    res.status(200).json({
        status: 'success',
        message: 'User verified successfully',
        data: { user }
    });
}));

// @route   DELETE /api/admin/users/:id
// @desc    Delete user account
// @access  Private (Admin only)
router.delete('/:id', validateInput({
    reason: Joi.string().required(),
    deleteData: Joi.boolean().optional(),
}), asyncHandler(async (req, res) => {
    console.log('DELETE route reached with params:', req.params.id);
    console.log('DELETE route body:', req.body);
    
    // Validate ObjectId format
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid user ID format'
        });
    }

    const { reason, deleteData = false } = req.body;

    // Check if reason is provided and not empty
    if (!reason || reason.trim().length === 0) {
        return res.status(400).json({
            status: 'error',
            message: 'Deletion reason is required'
        });
    }

    try {
        const user = await User.findOne({ _id: new mongoose.Types.ObjectId(req.params.id), other: false });
        if (!user) {
            return res.status(404).json({
                status: 'error',
                message: 'User not found'
            });
        }

        if (deleteData) {
            // Permanently delete user and all associated data
            const objectId = new mongoose.Types.ObjectId(req.params.id);
            await Promise.all([
                User.findOneAndDelete({ _id: objectId, other: false }),
                Match.deleteMany({
                    $or: [{ senderId: objectId }, { receiverId: objectId }],
                }),
                Message.deleteMany({
                    $or: [{ senderId: objectId }, { receiverId: objectId }],
                }),
                Notification.deleteMany({ userId: objectId }),
            ]);
        } else {
            // Soft delete - deactivate account
            await User.findOneAndUpdate({ _id: new mongoose.Types.ObjectId(req.params.id), other: false }, {
                isActive: false,
                deletedAt: new Date(),
                deletedBy: null,
                deletionReason: reason.trim(),
            });
        }

        res.status(200).json({
            status: 'success',
            message: `User ${deleteData ? 'permanently deleted' : 'deactivated'} successfully`
        });
    } catch (error) {
        console.error('Error deleting user:', error);
        res.status(500).json({
            status: 'error',
            message: 'Internal server error while deleting user'
        });
    }
}));

// @route   GET /api/admin/users/statistics
// @desc    Get user statistics
// @access  Private (Admin only)
// @route   PUT /api/admin/users/:id/credits
// @desc    Update user credits manually
// @access  Private (Admin only)
router.put('/:id/credits', asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { amount, type, reason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid user ID format'
        });
    }

    if (!amount || isNaN(amount) || amount < 0) {
        return res.status(400).json({
            status: 'error',
            message: 'Valid amount is required'
        });
    }

    if (!['add', 'subtract', 'set'].includes(type)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid operation type. Use add, subtract, or set'
        });
    }

    const user = await User.findById(id);
    if (!user) {
        return res.status(404).json({
            status: 'error',
            message: 'User not found'
        });
    }

    const balanceBefore = user.credit || 0;
    let balanceAfter = balanceBefore;
    let changeAmount = 0;

    switch (type) {
        case 'add':
            balanceAfter += parseInt(amount);
            changeAmount = parseInt(amount);
            break;
        case 'subtract':
            balanceAfter = Math.max(0, balanceAfter - parseInt(amount));
            changeAmount = -parseInt(amount);
            break;
        case 'set':
            balanceAfter = parseInt(amount);
            changeAmount = balanceAfter - balanceBefore;
            break;
    }

    // Update user credit
    user.credit = balanceAfter;
    await user.save();

    // Create credit log
    await CreditLog.create({
        userId: user._id,
        action: changeAmount >= 0 ? 'admin_credit_add' : 'admin_credit_subtract',
        amount: Math.abs(changeAmount),
        balanceBefore,
        balanceAfter,
        context: {
            reason: reason || 'Manual adjustment by admin',
            adminId: req.user?.id, // Assuming req.user is populated by auth middleware
            operation: type,
            originalAmount: amount
        }
    });

    res.status(200).json({
        status: 'success',
        message: 'User credits updated successfully',
        data: {
            userId: user._id,
            previousCredit: balanceBefore,
            currentCredit: balanceAfter,
            change: changeAmount
        }
    });
}));

module.exports = router;
