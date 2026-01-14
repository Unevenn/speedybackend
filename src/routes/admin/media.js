const express = require('express');
const mongoose = require('mongoose');
const Media = require('../../models/Media');
const User = require('../../models/User');
const { protectAdminRoute } = require('../../middleware/adminAuth');
const { validateInput, Joi } = require('../../middleware/validation');
const { asyncHandler } = require('../../utils/asyncHandler');
const fs = require('fs');
const path = require('path');
const callManager = require('../../services/CallManager');

const router = express.Router();

// Apply admin protection to all routes
router.use(protectAdminRoute);

// @route   GET /api/admin/media/statistics
// @desc    Get media statistics
// @access  Private (Admin only)
router.get('/statistics', asyncHandler(async (req, res) => {
    const [totalMedia, videoMedia, imageMedia, audioMedia, activeMedia, inactiveMedia] = await Promise.all([
        Media.countDocuments(),
        Media.countDocuments({ type: 'video' }),
        Media.countDocuments({ type: 'image' }),
        Media.countDocuments({ type: 'audio' }),
        Media.countDocuments({ isActive: true }),
        Media.countDocuments({ isActive: false })
    ]);

    const mediaByUser = await Media.aggregate([
        {
            $group: {
                _id: { $cond: [{ $eq: ['$userId', null] }, 'system', 'user'] },
                count: { $sum: 1 }
            }
        }
    ]);

    const mediaByLocale = await Media.aggregate([
        {
            $group: {
                _id: '$locale',
                count: { $sum: 1 }
            }
        },
        {
            $sort: { count: -1 }
        }
    ]);

    const systemMedia = mediaByUser.find(item => item._id === 'system')?.count || 0;
    const userMedia = mediaByUser.find(item => item._id === 'user')?.count || 0;

    res.status(200).json({
        status: 'success',
        data: {
            totalMedia,
            videoMedia,
            imageMedia,
            audioMedia,
            activeMedia,
            inactiveMedia,
            systemMedia,
            userMedia,
            mediaByLocale
        }
    });
}));

// @route   GET /api/admin/media
// @desc    Get all media with pagination and filters
// @access  Private (Admin only)
router.get('/', asyncHandler(async (req, res) => {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    // Build filter object
    const filter = {};

    if (req.query.type) {
        filter.type = req.query.type;
    }

    if (req.query.isActive !== undefined) {
        filter.isActive = req.query.isActive === 'true';
    }

    if (req.query.locale) {
        filter.locale = req.query.locale;
    }

    if (req.query.userId) {
        if (req.query.userId === 'null') {
            filter.userId = null;
        } else {
            filter.userId = req.query.userId;
        }
    }

    if (req.query.search) {
        filter.$or = [
            { title: { $regex: req.query.search, $options: 'i' } },
            { url: { $regex: req.query.search, $options: 'i' } },
            { locale: { $regex: req.query.search, $options: 'i' } }
        ];
    }

    // Build sort object
    let sort = { createdAt: -1 }; // Default sort by newest
    if (req.query.sortBy) {
        const sortField = req.query.sortBy;
        const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;
        sort = { [sortField]: sortOrder };
    }

    const [media, totalCount] = await Promise.all([
        Media.find(filter)
            .populate('userId', 'name email other')
            .sort(sort)
            .skip(skip)
            .limit(limit)
            .lean(),
        Media.countDocuments(filter)
    ]);

    const totalPages = Math.ceil(totalCount / limit);

    res.status(200).json({
        status: 'success',
        data: {
            media,
            pagination: {
                currentPage: page,
                totalPages,
                totalCount,
                hasNextPage: page < totalPages,
                hasPrevPage: page > 1
            }
        }
    });
}));

// @route   GET /api/admin/media/:id
// @desc    Get single media by ID
// @access  Private (Admin only)
router.get('/:id', asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid media ID format'
        });
    }

    const media = await Media.findById(id).populate('userId', 'name email other profileImages');

    if (!media) {
        return res.status(404).json({
            status: 'error',
            message: 'Media not found'
        });
    }

    res.status(200).json({
        status: 'success',
        data: { media }
    });
}));

// @route   POST /api/admin/media
// @desc    Create new media
// @access  Private (Admin only)
router.post('/', validateInput({
    type: Joi.string().valid('video', 'image', 'audio').required(),
    url: Joi.string().uri().required(),
    title: Joi.string().min(1).max(200).required(),
    locale: Joi.string().pattern(/^[a-z]{2}(-[A-Z]{2})?$/).optional(),
    userId: Joi.string().optional().allow(null),
    isActive: Joi.boolean().optional(),
    minutes: Joi.number().min(0).optional().default(0),
    metadata: Joi.object().optional()
}), asyncHandler(async (req, res) => {
    const { type, url, title, locale, userId, isActive = true, metadata } = req.body;

    // Validate userId if provided
    if (userId && userId !== 'null') {
        if (!mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                status: 'error',
                message: 'Invalid user ID format'
            });
        }

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({
                status: 'error',
                message: 'User not found'
            });
        }
    }

    // Check if URL already exists
    const existingMedia = await Media.findOne({ url });
    if (existingMedia) {
        return res.status(400).json({
            status: 'error',
            message: 'Media with this URL already exists'
        });
    }

    const mediaData = {
        type,
        url,
        title,
        locale,
        userId: userId === 'null' ? null : userId,
        isActive,
        minutes: typeof req.body.minutes === 'number' ? req.body.minutes : 0,
        metadata
    };

    const media = new Media(mediaData);
    await media.save();

    // Populate user data for response
    await media.populate('userId', 'name email other');

    res.status(201).json({
        status: 'success',
        message: 'Media created successfully',
        data: { media }
    });
}));

// @route   PUT /api/admin/media/:id
// @desc    Update media
// @access  Private (Admin only)
router.put('/:id', validateInput({
    type: Joi.string().valid('video', 'image', 'audio').optional(),
    url: Joi.string().uri().optional(),
    title: Joi.string().min(1).max(200).optional(),
    locale: Joi.string().pattern(/^[a-z]{2}(-[A-Z]{2})?$/).optional(),
    userId: Joi.string().optional().allow(null),
    isActive: Joi.boolean().optional(),
    minutes: Joi.number().min(0).optional(),
    metadata: Joi.object().optional()
}), asyncHandler(async (req, res) => {
    const { id } = req.params;
    const updates = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid media ID format'
        });
    }

    const media = await Media.findById(id);
    if (!media) {
        return res.status(404).json({
            status: 'error',
            message: 'Media not found'
        });
    }

    // Validate userId if provided
    if (updates.userId && updates.userId !== 'null') {
        if (!mongoose.Types.ObjectId.isValid(updates.userId)) {
            return res.status(400).json({
                status: 'error',
                message: 'Invalid user ID format'
            });
        }

        const user = await User.findById(updates.userId);
        if (!user) {
            return res.status(404).json({
                status: 'error',
                message: 'User not found'
            });
        }
    }

    // Check if URL already exists (if URL is being updated)
    if (updates.url && updates.url !== media.url) {
        const existingMedia = await Media.findOne({ url: updates.url });
        if (existingMedia) {
            return res.status(400).json({
                status: 'error',
                message: 'Media with this URL already exists'
            });
        }
    }

    // Handle userId conversion
    if (updates.userId === 'null') {
        updates.userId = null;
    }

    // Update media
    Object.assign(media, updates);
    media.updatedAt = new Date();
    await media.save();

    // Populate user data for response
    await media.populate('userId', 'name email other');

    res.status(200).json({
        status: 'success',
        message: 'Media updated successfully',
        data: { media }
    });
}));

// @route   PUT /api/admin/media/:id/toggle-status
// @desc    Toggle media active status
// @access  Private (Admin only)
router.put('/:id/toggle-status', asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid media ID format'
        });
    }

    const media = await Media.findById(id);
    if (!media) {
        return res.status(404).json({
            status: 'error',
            message: 'Media not found'
        });
    }

    media.isActive = !media.isActive;
    media.updatedAt = new Date();
    await media.save();

    await media.populate('userId', 'name email other');

    res.status(200).json({
        status: 'success',
        message: `Media ${media.isActive ? 'activated' : 'deactivated'} successfully`,
        data: { media }
    });
}));

// @route   DELETE /api/admin/media/:id
// @desc    Delete media
// @access  Private (Admin only)
router.delete('/:id', validateInput({
    deleteFile: Joi.boolean().optional()
}), asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { deleteFile = false } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid media ID format'
        });
    }

    const media = await Media.findById(id);
    if (!media) {
        return res.status(404).json({
            status: 'error',
            message: 'Media not found'
        });
    }

    // If deleteFile is true, try to delete the physical file
    if (deleteFile && media.url) {
        try {
            // Extract filename from URL
            const urlParts = media.url.split('/');
            const filename = urlParts[urlParts.length - 1];

            // Determine file type based on media type
            let folder = 'general';
            if (media.type === 'video' || media.type === 'image') {
                folder = 'media';
            }

            const filePath = path.join(__dirname, '../../../uploads', folder, filename);

            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);

            }
        } catch (fileError) {
            console.error('Error deleting file:', fileError);
            // Continue with database deletion even if file deletion fails
        }
    }

    await Media.findByIdAndDelete(id);

    res.status(200).json({
        status: 'success',
        message: 'Media deleted successfully',
        data: {
            deletedMedia: {
                id: media._id,
                title: media.title,
                url: media.url
            }
        }
    });
}));

// @route   POST /api/admin/media/bulk-delete
// @desc    Delete multiple media items
// @access  Private (Admin only)
router.post('/bulk-delete', validateInput({
    mediaIds: Joi.array().items(Joi.string()).min(1).required(),
    deleteFiles: Joi.boolean().optional()
}), asyncHandler(async (req, res) => {
    const { mediaIds, deleteFiles = false } = req.body;

    // Validate all IDs
    const invalidIds = mediaIds.filter(id => !mongoose.Types.ObjectId.isValid(id));
    if (invalidIds.length > 0) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid media ID format',
            invalidIds
        });
    }

    const mediaItems = await Media.find({ _id: { $in: mediaIds } });

    if (mediaItems.length === 0) {
        return res.status(404).json({
            status: 'error',
            message: 'No media found with provided IDs'
        });
    }

    // Delete physical files if requested
    if (deleteFiles) {
        for (const media of mediaItems) {
            try {
                const urlParts = media.url.split('/');
                const filename = urlParts[urlParts.length - 1];

                let folder = 'general';
                if (media.type === 'video' || media.type === 'image') {
                    folder = 'media';
                }

                const filePath = path.join(__dirname, '../../../uploads', folder, filename);

                if (fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                }
            } catch (fileError) {
                console.error(`Error deleting file for media ${media._id}:`, fileError);
            }
        }
    }

    const deleteResult = await Media.deleteMany({ _id: { $in: mediaIds } });

    res.status(200).json({
        status: 'success',
        message: `${deleteResult.deletedCount} media items deleted successfully`,
        data: {
            deletedCount: deleteResult.deletedCount,
            requestedCount: mediaIds.length
        }
    });
}));

// @route   GET /api/admin/media/random
// @desc    Get random media for testing
// @access  Private (Admin only)
router.get('/random/test', asyncHandler(async (req, res) => {
    const { type, userId } = req.query;

    let randomMedia;

    if (userId && userId !== 'null') {
        randomMedia = await Media.getRandomMediaForUser(userId);
    } else {
        randomMedia = await Media.getRandomMedia(type);
    }

    if (!randomMedia) {
        return res.status(404).json({
            status: 'error',
            message: 'No media found matching criteria'
        });
    }

    await randomMedia.populate('userId', 'name email other');

    res.status(200).json({
        status: 'success',
        data: { media: randomMedia }
    });
}));

// @route   POST /api/admin/media/:id/send-call
// @desc    Send video/audio call based on media type
// @access  Private (Admin only)
router.post('/:id/send-call', validateInput({
    userId: Joi.string().required()
}), asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { userId } = req.body;

    // Validate media ID
    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid media ID format'
        });
    }

    // Validate user ID
    if (!mongoose.Types.ObjectId.isValid(userId)) {
        return res.status(400).json({
            status: 'error',
            message: 'Invalid user ID format'
        });
    }

    // Get media
    const media = await Media.findById(id);
    if (!media) {
        return res.status(404).json({
            status: 'error',
            message: 'Media not found'
        });
    }

    // Check if media is active
    if (!media.isActive) {
        return res.status(400).json({
            status: 'error',
            message: 'Media is not active'
        });
    }

    // Validate media type (only video and audio are supported for calls)
    if (!['video', 'audio'].includes(media.type)) {
        return res.status(400).json({
            status: 'error',
            message: 'Media type must be video or audio for calls'
        });
    }

    // Check if media has a bot assigned (userId field)
    if (!media.userId) {
        return res.status(400).json({
            status: 'error',
            message: 'No bot is assigned to this media. Please assign a bot first.'
        });
    }

    // Check if user exists and is active (target user to receive the call)
    const targetUser = await User.findById(userId);
    if (!targetUser || !targetUser.isActive) {
        return res.status(404).json({
            status: 'error',
            message: 'Target user not found or inactive'
        });
    }

    // Check if target user is not a bot
    if (targetUser.other) {
        return res.status(400).json({
            status: 'error',
            message: 'Cannot send call to bot users'
        });
    }

    try {
        // Import required modules
        const { sendNewMessageNotification } = require('../../middleware/sendNotification');
        const { getLocalizedText, getUserLocale } = require('../../utils/localization');
        const Match = require('../../models/Match');
        const Message = require('../../models/Message');

        // Get the bot assigned to this media
        const selectedBot = await User.findById(media.userId);
        if (!selectedBot || !selectedBot.other || !selectedBot.isActive) {
            return res.status(400).json({
                status: 'error',
                message: 'Assigned bot not found or inactive'
            });
        }

        // Check and create match
        let match = await Match.findOne({
            $or: [
                { senderId: userId, receiverId: selectedBot._id },
                { senderId: selectedBot._id, receiverId: userId }
            ]
        });

        if (!match) {
            // Create new match
            match = new Match({
                senderId: selectedBot._id,
                receiverId: userId,
                status: 'matched',
                matchedAt: new Date(),
                lastMessageAt: new Date()
            });
            await match.save();
        } else {
            // Update existing match
            match.lastMessageAt = new Date();
            if (match.status !== 'matched') {
                match.status = 'matched';
            }
            await match.save();
        }

        // Create call message
        const callMessage = new Message({
            senderId: selectedBot._id,
            receiverId: userId,
            matchId: match._id,
            messageType: 'call_dialed',
            content: media.url,
            metadata: {
                mediaId: media._id,
                mediaType: media.type,
                mediaUrl: media.url,
                callType: media.type === 'audio' ? 'voice' : media.type, // Flutter'da 'voice' bekleniyor
                callStatus: 'dialed'
            }
        });

        await callMessage.save();

        // Start call tracking with CallManager
        callManager.startCall(callMessage._id.toString(), {
            senderId: selectedBot._id,
            receiverId: userId,
            matchId: match._id,
            callType: media.type === 'audio' ? 'voice_call' : 'video_call'
        });

        // Send notification
        try {
            // Get user locale for localized notification
            const targetUser = await User.findById(userId);
            const userLocale = getUserLocale(targetUser);

            // Determine localized notification content based on media type
            let notificationContent;
            if (media.type === 'video') {
                notificationContent = getLocalizedText('new_video_call_body', userLocale);
            } else if (media.type === 'audio') {
                notificationContent = getLocalizedText('new_voice_call_body', userLocale);
            } else {
                notificationContent = media.url; // fallback
            }

            await sendNewMessageNotification(
                selectedBot._id,    // senderId (bot)
                userId,             // receiverId (user)
                notificationContent, // messageContent (localized call message)
                match._id,          // chatId (match ID)
                media.type === 'video' ? 'video_call_dialed' : 'voice_call_dialed' // messageType with call type
            );
        } catch (notificationError) {
            console.error('❌ Error sending call notification:', notificationError);
            // Notification error doesn't prevent message sending
        }

        // Send real-time socket notification
        try {
            const { getSocketManager } = require('../../models/Notification');
            const socketManager = getSocketManager();
            if (socketManager) {
                // Populate message with sender info for socket
                await callMessage.populate('senderId');

                // Get receiver's socket ID and emit directly like in triggerService
                const receiverSocketId = socketManager.connectedUsers?.get(userId.toString());
                if (receiverSocketId) {
                    socketManager.io.to(receiverSocketId).emit('message_created', callMessage);
                  
                } else {
                 
                }
            }
        } catch (socketError) {
            console.error('❌ Error sending socket notification:', socketError);
            // Socket error doesn't prevent message sending
        }

        res.status(200).json({
            status: 'success',
            message: `${media.type === 'video' ? 'Video' : 'Audio'} call sent successfully`,
            data: {
                matchId: match._id,
                messageId: callMessage._id,
                botId: selectedBot._id,
                mediaId: media._id,
                callType: media.type
            }
        });

    } catch (error) {
        console.error('❌ Error sending call:', error);
        res.status(500).json({
            status: 'error',
            message: 'Internal server error while sending call',
            error: error.message
        });
    }
}));

module.exports = router;