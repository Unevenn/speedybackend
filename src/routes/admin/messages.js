const express = require('express');
const mongoose = require('mongoose');
const Match = require('../../models/Match');
const User = require('../../models/User');
const Message = require('../../models/Message');
const Notification = require('../../models/Notification');
const { protectAdminRoute } = require('../../middleware/adminAuth');
const { validateInput, Joi } = require('../../middleware/validation');
const { asyncHandler } = require('../../utils/asyncHandler');
const { Parser } = require('json2csv');
const { getLocalizedText, getUserLocale } = require('../../utils/localization');
const { sendPushToUser } = require('../../middleware/sendNotification');

const router = express.Router();

// Apply admin protection to all routes
router.use(protectAdminRoute);

// @route   GET /api/admin/matches/stats
// @desc    Get match statistics
// @access  Private (Admin only)
router.get('/stats', asyncHandler(async (req, res) => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    const startOfYesterday = new Date(startOfToday);
    startOfYesterday.setDate(startOfYesterday.getDate() - 1);
    const endOfYesterday = new Date(startOfToday.getTime() - 1);
    const startOfWeek = new Date(startOfToday);
    const weekday = startOfWeek.getDay();
    const diffToMonday = (weekday + 6) % 7;
    startOfWeek.setDate(startOfWeek.getDate() - diffToMonday);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [totalMatches, finishedMatches, expiredMatches] = await Promise.all([
        Match.countDocuments({ status: 'matched' }),

        Match.countDocuments({
            status: 'matched',
            // chatStartedAt: { $exists: true },
            chatLifetime: { $exists: true, $gte: now }
        }), Match.countDocuments({
            status: 'matched',
            // chatStartedAt: { $exists: true },
            chatLifetime: { $exists: true, $lt: now }
        }),
    ]);

    const [todayMatches, todayMessages, yesterdayMatches, yesterdayMessages, weekMatches, weekMessages, monthMatches, monthMessages] = await Promise.all([
        Match.countDocuments({ status: 'matched', matchedAt: { $gte: startOfToday, $lte: endOfToday } }),
        Message.countDocuments({ createdAt: { $gte: startOfToday, $lte: endOfToday } }),
        Match.countDocuments({ status: 'matched', matchedAt: { $gte: startOfYesterday, $lte: endOfYesterday } }),
        Message.countDocuments({ createdAt: { $gte: startOfYesterday, $lte: endOfYesterday } }),
        Match.countDocuments({ status: 'matched', matchedAt: { $gte: startOfWeek, $lte: now } }),
        Message.countDocuments({ createdAt: { $gte: startOfWeek, $lte: now } }),
        Match.countDocuments({ status: 'matched', matchedAt: { $gte: startOfMonth, $lte: now } }),
        Message.countDocuments({ createdAt: { $gte: startOfMonth, $lte: now } })
    ]);

    const topBotsSender = await Match.aggregate([
        { $match: { status: 'matched' } },
        { $group: { _id: '$senderId', count: { $sum: 1 } } },
        { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
        { $match: { 'user.0.other': true } },
        { $project: { 
            userId: '$_id', 
            name: { $arrayElemAt: ['$user.name', 0] }, 
            photo: { 
                $let: { 
                    vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                    in: { 
                        $cond: [ 
                            { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                            { $arrayElemAt: ['$$u.profileImages', 0] }, 
                            '' 
                        ] 
                    } 
                } 
            },
            count: 1 
        } },
        { $sort: { count: -1 } },
        { $limit: 10 }
    ]);

    const topBotsReceiver = await Match.aggregate([
        { $match: { status: 'matched' } },
        { $group: { _id: '$receiverId', count: { $sum: 1 } } },
        { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
        { $match: { 'user.0.other': true } },
        { $project: { 
            userId: '$_id', 
            name: { $arrayElemAt: ['$user.name', 0] }, 
            photo: { 
                $let: { 
                    vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                    in: { 
                        $cond: [ 
                            { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                            { $arrayElemAt: ['$$u.profileImages', 0] }, 
                            '' 
                        ] 
                    } 
                } 
            },
            count: 1 
        } },
        { $sort: { count: -1 } },
        { $limit: 10 }
    ]);

    const botCounts = new Map();
    [...topBotsSender, ...topBotsReceiver].forEach(item => {
        const key = item.userId.toString();
        if (botCounts.has(key)) {
            botCounts.get(key).count += item.count;
        } else {
            botCounts.set(key, { userId: item.userId, name: item.name, count: item.count, photo: item.photo || '' });
        }
    });
    const mergedTopBots = Array.from(botCounts.values()).sort((a, b) => b.count - a.count).slice(0, 10);

    const topUsersSender = await Match.aggregate([
        { $match: { status: 'matched' } },
        { $group: { _id: '$senderId', count: { $sum: 1 } } },
        { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
        { $match: { 'user.0.other': { $ne: true } } },
        { $project: { 
            userId: '$_id', 
            name: { $arrayElemAt: ['$user.name', 0] }, 
            photo: { 
                $let: { 
                    vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                    in: { 
                        $cond: [ 
                            { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                            { $arrayElemAt: ['$$u.profileImages', 0] }, 
                            '' 
                        ] 
                    } 
                } 
            },
            count: 1 
        } },
        { $sort: { count: -1 } },
        { $limit: 10 }
    ]);

    const topUsersReceiver = await Match.aggregate([
        { $match: { status: 'matched' } },
        { $group: { _id: '$receiverId', count: { $sum: 1 } } },
        { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
        { $match: { 'user.0.other': { $ne: true } } },
        { $project: { 
            userId: '$_id', 
            name: { $arrayElemAt: ['$user.name', 0] }, 
            photo: { 
                $let: { 
                    vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                    in: { 
                        $cond: [ 
                            { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                            { $arrayElemAt: ['$$u.profileImages', 0] }, 
                            '' 
                        ] 
                    } 
                } 
            },
            count: 1 
        } },
        { $sort: { count: -1 } },
        { $limit: 10 }
    ]);

    const userCounts = new Map();
    [...topUsersSender, ...topUsersReceiver].forEach(item => {
        const key = item.userId.toString();
        if (userCounts.has(key)) {
            userCounts.get(key).count += item.count;
        } else {
            userCounts.set(key, { userId: item.userId, name: item.name, count: item.count, photo: item.photo || '' });
        }
    });
    const mergedTopUsers = Array.from(userCounts.values()).sort((a, b) => b.count - a.count).slice(0, 10);

    const aggregateTopMessageSenders = async (start, end) => {
        const results = await Message.aggregate([
            { $match: { createdAt: { $gte: start, $lte: end }, isDeleted: false } },
            { $group: { _id: '$senderId', count: { $sum: 1 } } },
            { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
            { $match: { 'user.0.other': { $ne: true } } },
            { $project: { 
                userId: '$_id', 
                name: { $arrayElemAt: ['$user.name', 0] }, 
                photo: { 
                    $let: { 
                        vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                        in: { 
                            $cond: [ 
                                { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                                { $arrayElemAt: ['$$u.profileImages', 0] }, 
                                '' 
                            ] 
                        } 
                    } 
                },
                count: 1 
            } },
            { $sort: { count: -1 } },
            { $limit: 10 }
        ]);
        return results;
    };

    const aggregateTopUsersByMatches = async (start, end) => {
        const senderAgg = await Match.aggregate([
            { $match: { status: 'matched', matchedAt: { $gte: start, $lte: end } } },
            { $group: { _id: '$senderId', count: { $sum: 1 } } },
            { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
            { $match: { 'user.0.other': { $ne: true } } },
            { $project: { 
                userId: '$_id', 
                name: { $arrayElemAt: ['$user.name', 0] }, 
                photo: { 
                    $let: { 
                        vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                        in: { 
                            $cond: [ 
                                { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                                { $arrayElemAt: ['$$u.profileImages', 0] }, 
                                '' 
                            ] 
                        } 
                    } 
                },
                count: 1 
            } },
            { $sort: { count: -1 } },
            { $limit: 10 }
        ]);

        const receiverAgg = await Match.aggregate([
            { $match: { status: 'matched', matchedAt: { $gte: start, $lte: end } } },
            { $group: { _id: '$receiverId', count: { $sum: 1 } } },
            { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
            { $match: { 'user.0.other': { $ne: true } } },
            { $project: { 
                userId: '$_id', 
                name: { $arrayElemAt: ['$user.name', 0] }, 
                photo: { 
                    $let: { 
                        vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                        in: { 
                            $cond: [ 
                                { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                                { $arrayElemAt: ['$$u.profileImages', 0] }, 
                                '' 
                            ] 
                        } 
                    } 
                },
                count: 1 
            } },
            { $sort: { count: -1 } },
            { $limit: 10 }
        ]);

        const map = new Map();
        [...senderAgg, ...receiverAgg].forEach(item => {
            const key = item.userId.toString();
            if (map.has(key)) {
                map.get(key).count += item.count;
            } else {
                map.set(key, { userId: item.userId, name: item.name, count: item.count, photo: item.photo || '' });
            }
        });
        return Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, 10);
    };

    const [
        topMsgToday, topMsgWeek, topMsgMonth,
        topMatchToday, topMatchWeek, topMatchMonth,
        topBotsMatchToday, topBotsMatchWeek, topBotsMatchMonth
    ] = await Promise.all([
        aggregateTopMessageSenders(startOfToday, endOfToday),
        aggregateTopMessageSenders(startOfWeek, now),
        aggregateTopMessageSenders(startOfMonth, now),
        aggregateTopUsersByMatches(startOfToday, endOfToday),
        aggregateTopUsersByMatches(startOfWeek, now),
        aggregateTopUsersByMatches(startOfMonth, now),
        (async () => {
            const senderAgg = await Match.aggregate([
                { $match: { status: 'matched', matchedAt: { $gte: startOfToday, $lte: endOfToday } } },
                { $group: { _id: '$senderId', count: { $sum: 1 } } },
                { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
                { $match: { 'user.0.other': true } },
            { $project: { 
                userId: '$_id', 
                name: { $arrayElemAt: ['$user.name', 0] }, 
                photo: { 
                    $let: { 
                        vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                        in: { 
                            $cond: [ 
                                { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                                { $arrayElemAt: ['$$u.profileImages', 0] }, 
                                '' 
                            ] 
                        } 
                    } 
                },
                count: 1 
            } },
                { $sort: { count: -1 } },
                { $limit: 10 }
            ]);
            const receiverAgg = await Match.aggregate([
                { $match: { status: 'matched', matchedAt: { $gte: startOfToday, $lte: endOfToday } } },
                { $group: { _id: '$receiverId', count: { $sum: 1 } } },
                { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
                { $match: { 'user.0.other': true } },
            { $project: { 
                userId: '$_id', 
                name: { $arrayElemAt: ['$user.name', 0] }, 
                photo: { 
                    $let: { 
                        vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                        in: { 
                            $cond: [ 
                                { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                                { $arrayElemAt: ['$$u.profileImages', 0] }, 
                                '' 
                            ] 
                        } 
                    } 
                },
                count: 1 
            } },
                { $sort: { count: -1 } },
                { $limit: 10 }
            ]);
            const map = new Map();
            [...senderAgg, ...receiverAgg].forEach(item => {
                const key = item.userId.toString();
                if (map.has(key)) {
                    map.get(key).count += item.count;
                } else {
                    map.set(key, { userId: item.userId, name: item.name, count: item.count, photo: item.photo || '' });
                }
            });
            return Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, 10);
        })(),
        (async () => {
            const senderAgg = await Match.aggregate([
                { $match: { status: 'matched', matchedAt: { $gte: startOfWeek, $lte: now } } },
                { $group: { _id: '$senderId', count: { $sum: 1 } } },
                { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
                { $match: { 'user.0.other': true } },
                { $project: { 
                    userId: '$_id', 
                    name: { $arrayElemAt: ['$user.name', 0] }, 
                    photo: { 
                        $let: { 
                            vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                            in: { 
                                $cond: [ 
                                    { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                                    { $arrayElemAt: ['$$u.profileImages', 0] }, 
                                    '' 
                                ] 
                            } 
                        } 
                    },
                    count: 1 
                } },
                { $sort: { count: -1 } },
                { $limit: 10 }
            ]);
            const receiverAgg = await Match.aggregate([
                { $match: { status: 'matched', matchedAt: { $gte: startOfWeek, $lte: now } } },
                { $group: { _id: '$receiverId', count: { $sum: 1 } } },
                { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
                { $match: { 'user.0.other': true } },
                { $project: { 
                    userId: '$_id', 
                    name: { $arrayElemAt: ['$user.name', 0] }, 
                    photo: { 
                        $let: { 
                            vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                            in: { 
                                $cond: [ 
                                    { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                                    { $arrayElemAt: ['$$u.profileImages', 0] }, 
                                    '' 
                                ] 
                            } 
                        } 
                    },
                    count: 1 
                } },
                { $sort: { count: -1 } },
                { $limit: 10 }
            ]);
            const map = new Map();
            [...senderAgg, ...receiverAgg].forEach(item => {
                const key = item.userId.toString();
                if (map.has(key)) {
                    map.get(key).count += item.count;
                } else {
                    map.set(key, { userId: item.userId, name: item.name, count: item.count, photo: item.photo || '' });
                }
            });
            return Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, 10);
        })(),
        (async () => {
            const senderAgg = await Match.aggregate([
                { $match: { status: 'matched', matchedAt: { $gte: startOfMonth, $lte: now } } },
                { $group: { _id: '$senderId', count: { $sum: 1 } } },
                { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
                { $match: { 'user.0.other': true } },
                { $project: { 
                    userId: '$_id', 
                    name: { $arrayElemAt: ['$user.name', 0] }, 
                    photo: { 
                        $let: { 
                            vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                            in: { 
                                $cond: [ 
                                    { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                                    { $arrayElemAt: ['$$u.profileImages', 0] }, 
                                    '' 
                                ] 
                            } 
                        } 
                    },
                    count: 1 
                } },
                { $sort: { count: -1 } },
                { $limit: 10 }
            ]);
            const receiverAgg = await Match.aggregate([
                { $match: { status: 'matched', matchedAt: { $gte: startOfMonth, $lte: now } } },
                { $group: { _id: '$receiverId', count: { $sum: 1 } } },
                { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
                { $match: { 'user.0.other': true } },
                { $project: { 
                    userId: '$_id', 
                    name: { $arrayElemAt: ['$user.name', 0] }, 
                    photo: { 
                        $let: { 
                            vars: { u: { $arrayElemAt: ['$user', 0] } }, 
                            in: { 
                                $cond: [ 
                                    { $gt: [ { $size: { $ifNull: ['$$u.profileImages', []] } }, 0 ] }, 
                                    { $arrayElemAt: ['$$u.profileImages', 0] }, 
                                    '' 
                                ] 
                            } 
                        } 
                    },
                    count: 1 
                } },
                { $sort: { count: -1 } },
                { $limit: 10 }
            ]);
            const map = new Map();
            [...senderAgg, ...receiverAgg].forEach(item => {
                const key = item.userId.toString();
                if (map.has(key)) {
                    map.get(key).count += item.count;
                } else {
                    map.set(key, { userId: item.userId, name: item.name, count: item.count, photo: item.photo || '' });
                }
            });
            return Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, 10);
        })()
    ]);

    res.status(200).json({
        status: 'success',
        data: {
            totalMatches,
            finishedMatches,
            expiredMatches,
            topBots: mergedTopBots,
            topUsers: mergedTopUsers,
            metrics: {
                today: { matches: todayMatches, messages: todayMessages },
                yesterday: { matches: yesterdayMatches, messages: yesterdayMessages },
                week: { matches: weekMatches, messages: weekMessages },
                month: { matches: monthMatches, messages: monthMessages }
            },
            topMessageSenders: {
                today: topMsgToday,
                week: topMsgWeek,
                month: topMsgMonth
            },
            topUsersByMatches: {
                today: topMatchToday,
                week: topMatchWeek,
                month: topMatchMonth
            },
            topBotsByMatches: {
                today: topBotsMatchToday,
                week: topBotsMatchWeek,
                month: topBotsMatchMonth
            }
        }
    });
}));

// @route   GET /api/admin/matches
// @desc    Get all matches with pagination and filters
// @access  Private (Admin only)
router.get('/', asyncHandler(async (req, res) => {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 25;
    const skip = (page - 1) * limit;
    const status = req.query.status || 'matched';
    const search = req.query.search || '';
    const sortBy = req.query.sortBy || 'recent';
    const userId = req.query.userId || '';
    const promptId = req.query.promptId || '';
    const scenarioOnly = (req.query.scenarioOnly || '').toString() === 'true';
    const aiOnly = (req.query.aiOnly || '').toString() === 'true';
    const voiceOnly = (req.query.voiceOnly || '').toString() === 'true';
    const contextType = req.query.contextType || '';

    // Build filter object
    let filter = {};

    if (status !== 'all') {
        filter.status = status;
    }

    if (userId) {
        const isValid = mongoose.isValidObjectId(userId);
        if (isValid) {
            const oid = new mongoose.Types.ObjectId(userId);
            filter.$or = [{ senderId: oid }, { receiverId: oid }];
        }
    }

    if (promptId) {
        const isValidPrompt = mongoose.isValidObjectId(promptId);
        if (isValidPrompt) {
            filter.promptId = new mongoose.Types.ObjectId(promptId);
        }
    }

    // Build sort object
    let sort = {};
    switch (sortBy) {
        case 'oldest':
            sort = { matchedAt: 1 };
            break;
        case 'messages':
            sort = { 'lastMessage.sentAt': -1 };
            break;
        case 'score':
            sort = { matchScore: -1 };
            break;
        case 'recent':
        default:
            sort = { matchedAt: -1 };
            break;
    }

    if (contextType) {
        console.log(`🔎 Filtering by contextType: ${contextType}`);
        // Optimization: Find matchIds from Message collection first
        const matchIds = await Message.find({ 
            'metadata.context': contextType,
            isDeleted: false 
        }).distinct('matchId');
        
        console.log(`🔎 Found ${matchIds.length} matches with context ${contextType}`);

        if (filter._id) {
            console.log(`🔎 Intersecting with existing filter._id: ${filter._id.$in.length} IDs`);
            filter._id = { $in: matchIds.filter(id => filter._id.$in.includes(id)) };
        } else {
            filter._id = { $in: matchIds };
        }
        console.log(`🔎 Final filter._id count: ${filter._id.$in.length}`);
    }

    if (aiOnly) {
        const matchIds = await Message.find({ 
            'metadata.isAiMessage': true,
            isDeleted: false 
        }).distinct('matchId');

        if (filter._id) {
            // Intersect with existing IDs (from contextType or others)
            // Note: If arrays are huge, this filter intersection is CPU bound but better than DB join
            // Converting to Set for O(1) lookup
            const existingIds = new Set(filter._id.$in.map(id => id.toString()));
            const intersected = matchIds.filter(id => existingIds.has(id.toString()));
            filter._id = { $in: intersected };
        } else {
            filter._id = { $in: matchIds };
        }
    }

    if (voiceOnly) {
        const matchIds = await Message.find({ 
            'messageType': 'voice',
            isDeleted: false 
        }).distinct('matchId');

        if (filter._id) {
            const existingIds = new Set(filter._id.$in.map(id => id.toString()));
            const intersected = matchIds.filter(id => existingIds.has(id.toString()));
            filter._id = { $in: intersected };
        } else {
            filter._id = { $in: matchIds };
        }
    }

    if (scenarioOnly) {
        const matchIds = await Message.find({ 
            'metadata.isScenarioMessage': true,
            isDeleted: false 
        }).distinct('matchId');

        if (filter._id) {
            const existingIds = new Set(filter._id.$in.map(id => id.toString()));
            const intersected = matchIds.filter(id => existingIds.has(id.toString()));
            filter._id = { $in: intersected };
        } else {
            filter._id = { $in: matchIds };
        }
    }

    let pipeline = [
        { $match: filter }
    ];

    if (contextType) {
        // We already filtered by _id in the initial filter, so we don't need the $lookup here anymore
        // However, we might want to populate the specific message that triggered the filter
        // For now, let's keep it simple and just rely on the ID filter which is the main performance fix
    }

    if (search) {
        const ids = await User.find({
            $or: [
                { name: { $regex: search, $options: 'i' } },
                { email: { $regex: search, $options: 'i' } }
            ]
        }).select('_id').limit(500).lean();
        const idList = ids.map(d => d._id);
        if (idList.length > 0) {
            pipeline.unshift({ $match: { $or: [ { senderId: { $in: idList } }, { receiverId: { $in: idList } } ] } });
        }
    }

    pipeline.push({
        $facet: {
            data: [
                { $sort: sort },
                { $skip: skip },
                { $limit: limit },
                {
                    $lookup: {
                        from: 'users',
                        localField: 'senderId',
                        foreignField: '_id',
                        as: 'senderInfo',
                        pipeline: [ { $project: { _id: 1, name: 1, email: 1, profileImages: 1 } } ]
                    }
                },
                {
                    $lookup: {
                        from: 'users',
                        localField: 'receiverId',
                        foreignField: '_id',
                        as: 'receiverInfo',
                        pipeline: [ { $project: { _id: 1, name: 1, email: 1, profileImages: 1 } } ]
                    }
                },
                { $addFields: { senderId: { $arrayElemAt: ['$senderInfo', 0] }, receiverId: { $arrayElemAt: ['$receiverInfo', 0] } } },
                { $unset: ['senderInfo', 'receiverInfo'] },
                { $project: {
                    _id: 1,
                    senderId: 1,
                    receiverId: 1,
                    status: 1,
                    matchScore: 1,
                    matchedAt: 1,
                    chatLifetime: 1,
                    isActive: 1,
                    lastMessage: 1,
                    lastMessageAt: 1,
                    promptId: 1
                } }
            ],
            total: [ { $count: 'total' } ]
        }
    });

    if (contextType) {
        // Post-processing: If filtering by contextType, replace lastMessage with the relevant message
        // This addresses "same messages appear" issue by showing the nudge message instead of the latest chat message
        // Since we are operating on a paginated result (limit=25), this additional query is cheap
        const agg = await Match.aggregate(pipeline).option({ allowDiskUse: true });
        const dataAgg = agg[0] || { data: [], total: [] };
        let matches = dataAgg.data || [];
        
        if (matches.length > 0) {
            const matchIds = matches.map(m => m._id);
            // Fetch the latest message for each match that matches the context
            const relevantMessages = await Message.aggregate([
                { 
                    $match: { 
                        matchId: { $in: matchIds },
                        'metadata.context': contextType,
                        isDeleted: false
                    } 
                },
                { $sort: { createdAt: -1 } },
                {
                    $group: {
                        _id: '$matchId',
                        message: { $first: '$$ROOT' }
                    }
                }
            ]);

            const messageMap = new Map(relevantMessages.map(item => [item._id.toString(), item.message]));

            matches = matches.map(match => {
                const relevantMsg = messageMap.get(match._id.toString());
                if (relevantMsg) {
                    return {
                        ...match,
                        lastMessage: {
                            content: relevantMsg.content,
                            sentAt: relevantMsg.createdAt,
                            senderId: relevantMsg.senderId
                        }
                    };
                }
                return match;
            });
            
            dataAgg.data = matches;
        }

        const total = (dataAgg.total[0] && dataAgg.total[0].total) ? dataAgg.total[0].total : 0;
        const totalPages = Math.ceil(total / limit);
        var data = { matches, total, totalPages, currentPage: page, pageSize: limit };

        return res.status(200).json({
            status: 'success',
            data
        });
    }

    if (aiOnly) {
        const agg = await Match.aggregate(pipeline).option({ allowDiskUse: true });
        const dataAgg = agg[0] || { data: [], total: [] };
        let matches = dataAgg.data || [];
        
        if (matches.length > 0) {
            const matchIds = matches.map(m => m._id);
            // Fetch the latest AI message for each match
            const relevantMessages = await Message.aggregate([
                { 
                    $match: { 
                        matchId: { $in: matchIds },
                        'metadata.isAiMessage': true,
                        isDeleted: false
                    } 
                },
                { $sort: { createdAt: -1 } },
                {
                    $group: {
                        _id: '$matchId',
                        message: { $first: '$$ROOT' }
                    }
                }
            ]);

            const messageMap = new Map(relevantMessages.map(item => [item._id.toString(), item.message]));

            matches = matches.map(match => {
                const relevantMsg = messageMap.get(match._id.toString());
                if (relevantMsg) {
                    return {
                        ...match,
                        lastMessage: {
                            content: relevantMsg.content,
                            sentAt: relevantMsg.createdAt,
                            senderId: relevantMsg.senderId
                        }
                    };
                }
                return match;
            });
            
            dataAgg.data = matches;
        }

        const total = (dataAgg.total[0] && dataAgg.total[0].total) ? dataAgg.total[0].total : 0;
        const totalPages = Math.ceil(total / limit);
        var data = { matches, total, totalPages, currentPage: page, pageSize: limit };

        return res.status(200).json({
            status: 'success',
            data
        });
    }

    const agg = await Match.aggregate(pipeline).option({ allowDiskUse: true });
    const dataAgg = agg[0] || { data: [], total: [] };
    const matches = dataAgg.data || [];
    const total = (dataAgg.total[0] && dataAgg.total[0].total) ? dataAgg.total[0].total : 0;
    const totalPages = Math.ceil(total / limit);
    var data = { matches, total, totalPages, currentPage: page, pageSize: limit };

    res.status(200).json({
        status: 'success',
        data
    });
}));

// @route   GET /api/admin/matches/all-messages
// @desc    Get all messages (stream)
// @access  Private (Admin only)
router.get('/all-messages', asyncHandler(async (req, res) => {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 50;
    const skip = (page - 1) * limit;
    const aiOnly = req.query.aiOnly === 'true';

    const query = { isDeleted: false };
    if (aiOnly) {
        query['metadata.isAiMessage'] = true;
    }

    const messages = await Message.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('senderId', 'name profileImages email')
        .populate('receiverId', 'name profileImages email')
        .lean();

    const total = await Message.countDocuments(query);

    res.status(200).json({
        status: 'success',
        data: {
            messages,
            total,
            page,
            pages: Math.ceil(total / limit)
        }
    });
}));

// @route   GET /api/admin/matches/:id
// @desc    Get specific match details
// @access  Private (Admin only)
router.get('/:id', asyncHandler(async (req, res) => {
    const matchId = req.params.id;

    const match = await Match.findById(matchId)
        .populate('senderId')
        .populate('receiverId')
        .lean();

    if (!match) {
        return res.status(404).json({
            status: 'error',
            message: 'Match not found'
        });
    }

    // Get message count for this match
    const messageCount = await Message.countDocuments({ matchId: matchId });

    // Get recent messages
    const recentMessages = await Message.find({ matchId: matchId })
        .sort({ createdAt: -1 })
        .limit(10)
        .populate('senderId', 'name profilePicture')
        .lean();

    res.status(200).json({
        status: 'success',
        data: {
            ...match,
            messageCount,
            recentMessages
        }
    });
}));

// @route   POST /api/admin/matches/:id/block
// @desc    Block a match
// @access  Private (Admin only)
router.post('/:id/block', asyncHandler(async (req, res) => {
    const matchId = req.params.id;
    const adminId = req.admin.id;

    const match = await Match.findById(matchId);

    if (!match) {
        return res.status(404).json({
            status: 'error',
            message: 'Match not found'
        });
    }

    // Update match status to blocked
    match.status = 'blocked';
    match.isActive = false;
    match.blocks.push({
        blockedBy: adminId,
        blockedUser: match.senderId,
        blockedAt: new Date()
    });
    match.blocks.push({
        blockedBy: adminId,
        blockedUser: match.receiverId,
        blockedAt: new Date()
    });

    await match.save();

    res.status(200).json({
        status: 'success',
        message: 'Match blocked successfully',
        data: match
    });
}));

router.post('/:id/block-user', asyncHandler(async (req, res) => {
    const matchId = req.params.id;

    const match = await Match.findById(matchId);
    if (!match) {
        return res.status(404).json({
            status: 'error',
            message: 'Match not found'
        });
    }

    const sender = await User.findById(match.senderId).select('name profileImages other deviceLocale pushToken deviceTokens blockedUsers');
    const receiver = await User.findById(match.receiverId).select('name profileImages other deviceLocale pushToken deviceTokens blockedUsers');

    const botUser = sender?.other ? sender : (receiver?.other ? receiver : null);
    const otherUser = sender?.other ? receiver : (receiver?.other ? sender : null);

    if (!botUser || !otherUser) {
        return res.status(400).json({
            status: 'error',
            message: 'No bot participant in this match'
        });
    }

    const botAlreadyBlocked = Array.isArray(botUser.blockedUsers) && botUser.blockedUsers.some(id => id.toString() === otherUser._id.toString());
    if (!botAlreadyBlocked) {
        botUser.blockedUsers = Array.isArray(botUser.blockedUsers) ? botUser.blockedUsers : [];
        botUser.blockedUsers.push(otherUser._id);
        await botUser.save({ validateBeforeSave: false });
    }

    const hasBlockEntry = (Array.isArray(match.blocks) ? match.blocks : []).some(b => b.blockedBy?.toString() === botUser._id.toString() && b.blockedUser?.toString() === otherUser._id.toString());
    if (!hasBlockEntry) {
        match.blocks = Array.isArray(match.blocks) ? match.blocks : [];
        match.blocks.push({
            blockedBy: botUser._id,
            blockedUser: otherUser._id,
            blockedAt: new Date()
        });
    }

    await match.save();

    const otherLocale = getUserLocale(otherUser);
    const title = getLocalizedText('user_blocked_title', otherLocale);
    const body = getLocalizedText('user_blocked_body_named', otherLocale, { name: botUser.name || 'Speedy' });

    try {
        const msg = await Message.create({
            matchId: match._id,
            senderId: botUser._id,
            receiverId: otherUser._id,
            content: body,
            messageType: 'user_blocked',
            metadata: { systemEvent: 'block' }
        });

        const socketManager = req.app.get('socketManager');
        if (socketManager) {
            try {
                socketManager.sendToUser(otherUser._id.toString(), 'message_created', msg);
                socketManager.sendToUser(botUser._id.toString(), 'message_created', msg);
            } catch (_) {}
        }
    } catch (_) {}

    try {
        await Notification.createMessageNotification(otherUser._id, botUser, body, 'user_blocked');
    } catch (_) {}

    try {
        await sendPushToUser(otherUser._id, { title, body }, { type: 'message', category: 'user_blocked' });
    } catch (_) {}

    res.status(200).json({
        status: 'success',
        message: 'User blocked by bot successfully',
        data: {
            blockedBy: botUser._id,
            blockedUser: otherUser._id,
            matchId: match._id
        }
    });
}));

// @route   POST /api/admin/matches/:id/unblock
// @desc    Unblock a match
// @access  Private (Admin only)
router.post('/:id/unblock', asyncHandler(async (req, res) => {
    const matchId = req.params.id;

    const match = await Match.findById(matchId);

    if (!match) {
        return res.status(404).json({
            status: 'error',
            message: 'Match not found'
        });
    }

    const sender = await User.findById(match.senderId).select('name profileImages other blockedUsers deviceLocale pushToken deviceTokens');
    const receiver = await User.findById(match.receiverId).select('name profileImages other blockedUsers deviceLocale pushToken deviceTokens');

    const botUser = sender?.other ? sender : (receiver?.other ? receiver : null);
    const otherUser = sender?.other ? receiver : (receiver?.other ? sender : null);

    if (botUser && otherUser) {
        const hadBlockEntry = (Array.isArray(match.blocks) ? match.blocks : []).some(b => b.blockedBy?.toString() === botUser._id.toString() && b.blockedUser?.toString() === otherUser._id.toString());
        // Remove from bot's blockedUsers
        if (Array.isArray(botUser.blockedUsers)) {
            botUser.blockedUsers = botUser.blockedUsers.filter(id => id.toString() !== otherUser._id.toString());
            await botUser.save({ validateBeforeSave: false });
        }
        // Remove specific block entry
        match.blocks = (Array.isArray(match.blocks) ? match.blocks : []).filter(b => !(b.blockedBy?.toString() === botUser._id.toString() && b.blockedUser?.toString() === otherUser._id.toString()));
        await match.save();

        if (hadBlockEntry) {
            const otherLocale = getUserLocale(otherUser);
            const title = getLocalizedText('user_unblocked_title', otherLocale);
            const body = getLocalizedText('user_unblocked_body_named', otherLocale, { name: botUser.name || 'Speedy' });

            try {
                const msg = await Message.create({
                    matchId: match._id,
                    senderId: botUser._id,
                    receiverId: otherUser._id,
                    content: body,
                    messageType: 'user_unblocked',
                    metadata: { systemEvent: 'unblock' }
                });

                const socketManager = req.app.get('socketManager');
                if (socketManager) {
                    try {
                        socketManager.sendToUser(otherUser._id.toString(), 'message_created', msg);
                        socketManager.sendToUser(botUser._id.toString(), 'message_created', msg);
                    } catch (_) {}
                }
            } catch (_) {}

            try {
                await Notification.createMessageNotification(otherUser._id, botUser, body, 'user_unblocked');
            } catch (_) {}

            try {
                await sendPushToUser(otherUser._id, { title, body }, { type: 'message', category: 'user_unblocked' });
            } catch (_) {}
        }
    }

    res.status(200).json({
        status: 'success',
        message: 'Match unblocked successfully',
        data: match
    });
}));

// @route   DELETE /api/admin/matches/:id
// @desc    Delete a match
// @access  Private (Admin only)
router.delete('/:id', validateInput(Joi.object({
    reason: Joi.string().min(1).max(500).optional(),
    deleteMessages: Joi.boolean().optional(),
    notify: Joi.string().valid('silent', 'notification', 'message').optional()
})), asyncHandler(async (req, res) => {
    const matchId = req.params.id;
    const { reason, deleteMessages = true, notify = 'silent' } = req.body;
    const adminId = req.admin.id;

    const match = await Match.findById(matchId);

    if (!match) {
        return res.status(404).json({
            status: 'error',
            message: 'Match not found'
        });
    }

    if (notify && notify !== 'silent') {
        const adminUser = await User.findById(adminId).select('name');
        const sender = await User.findById(match.senderId).select('name other deviceLocale pushToken deviceTokens');
        const receiver = await User.findById(match.receiverId).select('name other deviceLocale pushToken deviceTokens');

        const senderLocale = getUserLocale(sender);
        const receiverLocale = getUserLocale(receiver);

        const botUser = sender?.other ? sender : (receiver?.other ? receiver : null);
        const removerName = botUser?.name || adminUser?.name || 'Admin';

        const titleSender = getLocalizedText('match_removed_title', senderLocale);
        const titleReceiver = getLocalizedText('match_removed_title', receiverLocale);
        const bodySender = getLocalizedText('match_removed_message', senderLocale, { name: removerName });
        const bodyReceiver = getLocalizedText('match_removed_message', receiverLocale, { name: removerName });

        await Notification.createSystemNotification(match.senderId, titleSender, bodySender, { type: 'system', category: 'match_removed' });
        await Notification.createSystemNotification(match.receiverId, titleReceiver, bodyReceiver, { type: 'system', category: 'match_removed' });


            try {
                await sendPushToUser(match.senderId, { title: titleSender, body: bodySender }, { type: 'system', category: 'match_removed' });
            } catch (_) {}
            try {
                await sendPushToUser(match.receiverId, { title: titleReceiver, body: bodyReceiver }, { type: 'system', category: 'match_removed' });
            } catch (_) {}
        
    }

    if (deleteMessages) {
        await Message.deleteMany({ matchId: matchId });
    }

    await Match.findByIdAndDelete(matchId);


    res.status(200).json({
        status: 'success',
        message: 'Match deleted successfully'
    });
}));

// @route   GET /api/admin/matches/export
// @desc    Export matches to CSV
// @access  Private (Admin only)
router.get('/export', asyncHandler(async (req, res) => {
    const status = req.query.status || 'matched';
    const search = req.query.search || '';
    const sortBy = req.query.sortBy || 'recent';
    const aiOnly = req.query.aiOnly === 'true';

    // Build filter object
    let filter = {};

    if (status !== 'all') {
        filter.status = status;
    }

    if (aiOnly) {
        const matchIds = await Message.find({ 
            'metadata.isAiMessage': true,
            isDeleted: false 
        }).distinct('matchId');
        filter._id = { $in: matchIds };
    }

    // Build sort object
    let sort = {};
    switch (sortBy) {
        case 'oldest':
            sort = { matchedAt: 1 };
            break;
        case 'messages':
            sort = { 'lastMessage.sentAt': -1 };
            break;
        case 'score':
            sort = { matchScore: -1 };
            break;
        case 'recent':
        default:
            sort = { matchedAt: -1 };
            break;
    }

    // Build aggregation pipeline for export
    let pipeline = [
        { $match: filter },
        {
            $lookup: {
                from: 'users',
                localField: 'senderId',
                foreignField: '_id',
                as: 'senderInfo',
                pipeline: [
                    {
                        $project: {
                            name: 1,
                            email: 1,
                            age: 1,
                            gender: 1
                        }
                    }
                ]
            }
        },
        {
            $lookup: {
                from: 'users',
                localField: 'receiverId',
                foreignField: '_id',
                as: 'receiverInfo',
                pipeline: [
                    {
                        $project: {
                            name: 1,
                            email: 1,
                            age: 1,
                            gender: 1
                        }
                    }
                ]
            }
        },
        {
            $addFields: {
                senderName: { $arrayElemAt: ['$senderInfo.name', 0] },
                senderEmail: { $arrayElemAt: ['$senderInfo.email', 0] },
                senderAge: { $arrayElemAt: ['$senderInfo.age', 0] },
                senderGender: { $arrayElemAt: ['$senderInfo.gender', 0] },
                receiverName: { $arrayElemAt: ['$receiverInfo.name', 0] },
                receiverEmail: { $arrayElemAt: ['$receiverInfo.email', 0] },
                receiverAge: { $arrayElemAt: ['$receiverInfo.age', 0] },
                receiverGender: { $arrayElemAt: ['$receiverInfo.gender', 0] }
            }
        },
        {
            $project: {
                matchId: '$_id',
                senderName: 1,
                senderEmail: 1,
                senderAge: 1,
                senderGender: 1,
                receiverName: 1,
                receiverEmail: 1,
                receiverAge: 1,
                receiverGender: 1,
                status: 1,
                matchScore: 1,
                matchedAt: 1,
                chatLifetime: 1,
                isActive: 1,
                lastMessageContent: '$lastMessage.content',
                lastMessageAt: '$lastMessage.sentAt'
            }
        },
        { $sort: sort }
    ];

    // Add search filter if provided
    if (search) {
        pipeline.splice(3, 0, {
            $match: {
                $or: [
                    { senderName: { $regex: search, $options: 'i' } },
                    { receiverName: { $regex: search, $options: 'i' } },
                    { senderEmail: { $regex: search, $options: 'i' } },
                    { receiverEmail: { $regex: search, $options: 'i' } }
                ]
            }
        });
    }

    const matches = await Match.aggregate(pipeline);

    // Convert to CSV
    const fields = [
        'matchId',
        'senderName',
        'senderEmail',
        'senderAge',
        'senderGender',
        'receiverName',
        'receiverEmail',
        'receiverAge',
        'receiverGender',
        'status',
        'matchScore',
        'matchedAt',
        'chatLifetime',
        'isActive',
        'lastMessageContent',
        'lastMessageAt'
    ];

    const json2csvParser = new Parser({ fields });
    const csv = json2csvParser.parse(matches);

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=matches_${new Date().toISOString().split('T')[0]}.csv`);
    res.status(200).send(csv);
}));

// @route   GET /api/admin/matches/:id/messages
// @desc    Get messages for a specific match
// @access  Private (Admin only)
router.get('/:id/messages', asyncHandler(async (req, res) => {
    const matchId = req.params.id;
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 50;
    const skip = (page - 1) * limit;
    const aiOnly = req.query.aiOnly === 'true';

    // Verify match exists
    const match = await Match.findById(matchId);
    if (!match) {
        return res.status(404).json({
            status: 'error',
            message: 'Match not found'
        });
    }

    // Get messages with pagination
    const query = { matchId: matchId };
    if (aiOnly) {
        query['metadata.isAiMessage'] = true;
    }

    const [messages, total] = await Promise.all([
        Message.find(query)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate('senderId', 'name profilePicture')
            .lean(),
        Message.countDocuments(query)
    ]);

    const totalPages = Math.ceil(total / limit);

    res.status(200).json({
        status: 'success',
        data: {
            messages: messages.reverse(), // Reverse to show oldest first
            total,
            totalPages,
            currentPage: page,
            pageSize: limit,
            match: {
                _id: match._id,
                status: match.status,
                isActive: match.isActive
            }
        }
    });
}));

module.exports = router;
