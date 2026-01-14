const express = require('express');
const User = require('../../models/User');
const { protectAdminRoute } = require('../../middleware/adminAuth');
const router = express.Router();

// Get bot statistics
router.get('/statistics', protectAdminRoute, async (req, res) => {
    try {
        const { startDate, endDate } = req.query;

        let dateFilter = { other: true };
        if (startDate && endDate) {
            dateFilter.createdAt = {
                $gte: new Date(startDate),
                $lte: new Date(endDate)
            };
        }

        const totalBots = await User.countDocuments(dateFilter);
        const activeBots = await User.countDocuments({ ...dateFilter, isActive: true });
        const verifiedBots = await User.countDocuments({ ...dateFilter, isVerified: true });
        const maleBots = await User.countDocuments({ ...dateFilter, gender: 'male' });
        const femaleBots = await User.countDocuments({ ...dateFilter, gender: 'female' });

        // Recent registrations (last 7 days)
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        const recentBots = await User.countDocuments({
            other: true,
            createdAt: { $gte: sevenDaysAgo }
        });
        var data = {
            totalBots,
            activeBots,
            verifiedBots,
            maleBots,
            femaleBots,
            recentBots,
            inactiveBots: totalBots - activeBots,
            unverifiedBots: totalBots - verifiedBots
        }
        console.log(data)
        res.json({
            status: 'success',
            data
        });
    } catch (error) {
        console.error('Error fetching bot statistics:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch bot statistics'
        });
    }
});

// Get all bots with pagination and filtering
router.get('/', protectAdminRoute, async (req, res) => {
    try {
        const {
            page = 1,
            limit = 10,
            search = '',
            status = '',
            gender = '',
            verified = '',
            botType = '',
            deviceLocale = '',
            sortBy = 'createdAt',
            sortOrder = 'desc'
        } = req.query;

        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const skip = (pageNum - 1) * limitNum;

        // Build filter query for bots only
        let filter = { other: true, isDeleted: { $ne: true } };

        // Search filter
        if (search) {
            const searchFilters = [
                { name: { $regex: search, $options: 'i' } },
                { email: { $regex: search, $options: 'i' } }
            ];
            
            // Only add ObjectId search if search string is a valid ObjectId
            if (search.match(/^[0-9a-fA-F]{24}$/)) {
                searchFilters.push({ _id: search });
            }
            
            filter.$or = searchFilters;
        }

  
        // Gender filter
        if (gender && ['male', 'female', 'other'].includes(gender)) {
            filter.gender = gender;
        }

        // Device locale filter
        if (deviceLocale) {
            filter.deviceLocale = deviceLocale;
        }

        // Verified filter
        if (verified === 'true') {
            filter.isVerified = true;
        } else if (verified === 'false') {
            filter.isVerified = false;
        }

        // Bot type filter
        if (botType) {
            filter['otherConfig.type'] = botType;
        }

        // Sort options
        const sortOptions = {};
        sortOptions[sortBy] = sortOrder === 'asc' ? 1 : -1;

        // Get bots with pagination
        const users = await User.find(filter)
            .select('-password -refreshTokens -resetPasswordToken -resetPasswordExpires')
            .sort(sortOptions)
            .skip(skip)
            .limit(limitNum)
            .lean();

        // Get total count for pagination
        const total = await User.countDocuments(filter);
        const totalPages = Math.ceil(total / limitNum);

        res.json({
            status: 'success',
            users,
            pagination: {
                page: pageNum,
                pages: totalPages,
                limit: limitNum,
                total
            },
            // Legacy support
            page: pageNum,
            pages: totalPages,
            total
        });
    } catch (error) {
        console.error('Error fetching bots:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch bots'
        });
    }
});

// Get bot by ID
router.get('/:id', protectAdminRoute, async (req, res) => {
    try {
        const { id } = req.params;

        const bot = await User.findOne({ _id: id, other: true })
            .select('-password -refreshTokens -resetPasswordToken -resetPasswordExpires')
            .lean();

        if (!bot) {
            return res.status(404).json({
                status: 'error',
                message: 'Bot not found'
            });
        }

        res.json({
            status: 'success',
            data: {
                bot
            }
        });
    } catch (error) {
        console.error('Error fetching bot:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch bot details'
        });
    }
});

// Update bot information
router.put('/:id', protectAdminRoute, async (req, res) => {
    try {
        const { id } = req.params;
        const updateData = req.body;

        // Remove sensitive fields that shouldn't be updated
        delete updateData.password;
        delete updateData.refreshTokens;
        delete updateData.resetPasswordToken;
        delete updateData.resetPasswordExpires;
        delete updateData._id;
        delete updateData.other; // Prevent changing bot status

        const bot = await User.findOneAndUpdate(
            { _id: id, other: true },
            updateData,
            { new: true, runValidators: true }
        ).select('-password -refreshTokens -resetPasswordToken -resetPasswordExpires');

        if (!bot) {
            return res.status(404).json({
                status: 'error',
                message: 'Bot not found'
            });
        }

        res.json({
            status: 'success',
            message: 'Bot updated successfully',
            data: {
                bot
            }
        });
    } catch (error) {
        console.error('=== BOT UPDATE ERROR DEBUG ===');
        console.error('Error updating bot:', error);
        console.error('Error name:', error.name);
        console.error('Error message:', error.message);
        console.error('Error stack:', error.stack);
        console.error('Update data was:', JSON.stringify(updateData, null, 2));
        console.error('Bot ID was:', req.params.id);
        console.error('Error code:', error.code);
        console.error('Error kind:', error.kind);
        console.error('Error path:', error.path);
        console.error('Error value:', error.value);
        console.error('Validation errors:', error.errors);
        console.error('=== END BOT UPDATE ERROR DEBUG ===');
        
        // Handle validation errors specifically
        if (error.name === 'ValidationError') {
            const validationErrors = Object.values(error.errors).map(err => ({
                field: err.path,
                message: err.message,
                value: err.value
            }));
            
            return res.status(400).json({
                status: 'error',
                message: 'Validation failed',
                errors: validationErrors,
                details: error.message
            });
        }
        
        res.status(500).json({
            status: 'error',
            message: 'Failed to update bot',
            error: error.message
        });
    }
});

// Update bot isLikeBot status
router.put('/:id/isLikeBot', protectAdminRoute, async (req, res) => {
    try {
        const { id } = req.params;
        const { isLikeBot } = req.body;

        // Validate isLikeBot value
        if (typeof isLikeBot !== 'boolean') {
            return res.status(400).json({
                status: 'error',
                message: 'isLikeBot must be a boolean value'
            });
        }

        // Find the bot and update otherConfig.isLikeBot
        const bot = await User.findOne({ _id: id, other: true });

        if (!bot) {
            return res.status(404).json({
                status: 'error',
                message: 'Bot not found'
            });
        }

        // Update otherConfig with isLikeBot value
        const updatedOtherConfig = { ...(bot.otherConfig || {}), isLikeBot };
        
        const updatedBot = await User.findOneAndUpdate(
            { _id: id, other: true },
            { otherConfig: updatedOtherConfig },
            { new: true, runValidators: true }
        ).select('-password -refreshTokens -resetPasswordToken -resetPasswordExpires');

        res.json({
            status: 'success',
            message: 'Bot isLikeBot status updated successfully',
            data: {
                bot: updatedBot
            }
        });
    } catch (error) {
        console.error('Error updating bot isLikeBot status:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to update bot isLikeBot status'
        });
    }
});

router.put('/:id/disableAutoReply', protectAdminRoute, async (req, res) => {
    try {
        const { id } = req.params;
        const { disableAutoReply } = req.body;

        if (typeof disableAutoReply !== 'boolean') {
            return res.status(400).json({
                status: 'error',
                message: 'disableAutoReply must be a boolean value'
            });
        }

        const bot = await User.findOne({ _id: id, other: true });

        if (!bot) {
            return res.status(404).json({
                status: 'error',
                message: 'Bot not found'
            });
        }

        const updatedOtherConfig = { ...(bot.otherConfig || {}), disableAutoReply };

        const updatedBot = await User.findOneAndUpdate(
            { _id: id, other: true },
            { otherConfig: updatedOtherConfig },
            { new: true, runValidators: true }
        ).select('-password -refreshTokens -resetPasswordToken -resetPasswordExpires');

        res.json({
            status: 'success',
            message: 'Bot disableAutoReply status updated successfully',
            data: {
                bot: updatedBot
            }
        });
    } catch (error) {
        console.error('Error updating bot disableAutoReply status:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to update bot disableAutoReply status'
        });
    }
});

// Toggle bot active status
router.put('/:id/toggle-status', protectAdminRoute, async (req, res) => {
    try {
        const { id } = req.params;

        const bot = await User.findOne({ _id: id, other: true });
        if (!bot) {
            return res.status(404).json({
                status: 'error',
                message: 'Bot not found'
            });
        }

        bot.isActive = !bot.isActive;
        await bot.save();

        res.json({
            status: 'success',
            message: `Bot ${bot.isActive ? 'activated' : 'deactivated'} successfully`,
            data: {
                bot: {
                    _id: bot._id,
                    name: bot.name,
                    isActive: bot.isActive
                }
            }
        });
    } catch (error) {
        console.error('Error toggling bot status:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to toggle bot status'
        });
    }
});

// Get bot status
router.get('/:id/status', protectAdminRoute, async (req, res) => {
    try {
        const { id } = req.params;

        const bot = await User.findOne({ _id: id, other: true })
            .select('isActive isVerified name email')
            .lean();

        if (!bot) {
            return res.status(404).json({
                status: 'error',
                message: 'Bot not found'
            });
        }

        res.json({
            status: 'success',
            data: {
                bot
            }
        });
    } catch (error) {
        console.error('Error fetching bot status:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to fetch bot status'
        });
    }
});

// Verify bot
router.put('/:id/verify', protectAdminRoute, async (req, res) => {
    try {
        const { id } = req.params;

        const bot = await User.findOneAndUpdate(
            { _id: id, other: true },
            { isVerified: true },
            { new: true }
        ).select('-password -refreshTokens -resetPasswordToken -resetPasswordExpires');

        if (!bot) {
            return res.status(404).json({
                status: 'error',
                message: 'Bot not found'
            });
        }

        res.json({
            status: 'success',
            message: 'Bot verified successfully',
            data: {
                bot
            }
        });
    } catch (error) {
        console.error('Error verifying bot:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to verify bot'
        });
    }
});

// Delete bot
router.delete('/:id', protectAdminRoute, async (req, res) => {
    try {
        const { id } = req.params;
        const { reason, deleteData = true } = req.body;

        if (!reason) {
            return res.status(400).json({
                status: 'error',
                message: 'Deletion reason is required'
            });
        }

        const bot = await User.findOne({ _id: id, other: true });
        if (!bot) {
            return res.status(404).json({
                status: 'error',
                message: 'Bot not found'
            });
        }

        if (deleteData) {
            // Hard delete - permanently remove from database
            await User.findByIdAndDelete(id);
        } else {
            // Soft delete - mark as deleted but keep in database
            bot.isDeleted = true;
            bot.deletedAt = new Date();
            bot.deletionReason = reason;
            bot.isActive = false;
            await bot.save();
        }

        res.json({
            status: 'success',
            message: `Bot ${deleteData ? 'permanently deleted' : 'deactivated'} successfully`,
            data: {
                deletedBot: {
                    _id: bot._id,
                    name: bot.name,
                    email: bot.email,
                    deletionType: deleteData ? 'hard' : 'soft',
                    reason
                }
            }
        });
    } catch (error) {
        console.error('Error deleting bot:', error);
        res.status(500).json({
            status: 'error',
            message: 'Failed to delete bot'
        });
    }
});

// Create new bot
router.post('/', protectAdminRoute, async (req, res) => {
    try {
        const botData = {
            ...req.body,
            other: true, // Mark as bot
            isVerified: false,
            isActive: true
        };

        // Validate required fields
        if (!botData.name || !botData.email) {
            return res.status(400).json({
                status: 'error',
                message: 'Name and email are required'
            });
        }

        // Check if email already exists
        const existingBot = await User.findOne({ email: botData.email });
        if (existingBot) {
            return res.status(400).json({
                status: 'error',
                message: 'Email already exists'
            });
        }

        const bot = new User(botData);
        await bot.save();

        // Remove sensitive data from response
        const botResponse = bot.toObject();
        delete botResponse.password;
        delete botResponse.refreshTokens;
        delete botResponse.resetPasswordToken;
        delete botResponse.resetPasswordExpires;

        res.status(201).json({
            status: 'success',
            message: 'Bot created successfully',
            data: {
                bot: botResponse
            }
        });
    } catch (error) {
        console.error('Error creating bot:', error);

        if (error.code === 11000) {
            return res.status(400).json({
                status: 'error',
                message: 'Email already exists'
            });
        }

        res.status(500).json({
            status: 'error',
            message: 'Failed to create bot'
        });
    }
});

module.exports = router;
