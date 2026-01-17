const express = require('express');
const mongoose = require('mongoose');
const Match = require('../models/Match');
const User = require('../models/User');
const Message = require('../models/Message');
const Notification = require('../models/Notification');
const { auth } = require('../middleware/auth');
const { validateInput, Joi } = require('../middleware/validation');
const { rateLimiter } = require('../middleware/rateLimiter');
const { calculateDistance } = require('../utils/geoUtils');

const router = express.Router();

// Chat lifetime constant - 6 hours in milliseconds
const CHAT_LIFETIME_HOURS = 12;
const CHAT_LIFETIME_MS = CHAT_LIFETIME_HOURS * 60 * 60 * 1000;

// Helper function to get random bot user
const getRandomBotUser = async (excludeBlockedBy = null, preferredLocale = null) => {
  try {
    // 1. Try with preferred locale first
    let matchCriteria = { other: true };

    if (preferredLocale) {
      matchCriteria.deviceLocale = preferredLocale;
    }

    // If we want to exclude bots blocked by a specific user
    if (excludeBlockedBy) {
      const targetUser = await User.findById(excludeBlockedBy);
      if (targetUser && targetUser.blockedUsers && targetUser.blockedUsers.length > 0) {
        matchCriteria._id = { $nin: targetUser.blockedUsers };
      }
    }

    let botCount = await User.countDocuments(matchCriteria);

    // 2. Fallback: If no bots found with locale, try ANY bot (ignoring locale)
    if (botCount === 0 && preferredLocale) {
      console.log(`⚠️ No bots found for locale ${preferredLocale}, trying fallback to any locale`);
      delete matchCriteria.deviceLocale;
      botCount = await User.countDocuments(matchCriteria);
    }

    // 3. Fallback: If still no bots and we were excluding blocked users, try ignoring blocked users (last resort)
    // Note: This is risky but better than failing if we absolutely need a bot. 
    // However, usually we should respect blocks. Let's keep it strict for now but log it.
    if (botCount === 0) {
      console.error('❌ No available bot users found even after locale fallback');
      throw new Error('No available bot users found');
    }

    // Get random bot user using aggregation pipeline
    const randomBots = await User.aggregate([
      { $match: matchCriteria },
      { $sample: { size: 1 } }
    ]);

    if (!randomBots || randomBots.length === 0) {
      throw new Error('No bot users found');
    }

    // Convert plain object to Mongoose document
    const botUserData = randomBots[0];
    const botUser = await User.findById(botUserData._id);

    if (!botUser) {
      throw new Error('Bot user not found in database');
    }

    return botUser;
  } catch (error) {
    console.error('Error getting random bot user:', error);
    throw error;
  }
};

// Rate limiting for match endpoints
const matchLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 50, // 50 requests per window
});





// Stricter rate limiting for like/pass actions
const actionLimiter = rateLimiter({
  windowMs: 60 * 1000, // 1 minute
  max: 100, // 10 actions per minute
});

// Input validation schemas
const endRequestSchema = Joi.object({
  targetUserId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid user ID format',
    'any.required': 'Target user ID is required'
  })
});

const createRequestSchema = Joi.object({
  targetUserId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid user ID format',
    'any.required': 'Target user ID is required'
  })
});

// Message validation schemas
const sendMessageSchema = Joi.object({
  matchId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid match ID format',
    'any.required': 'Match ID is required'
  }),
  senderId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid sender ID format',
    'any.required': 'Sender ID is required'
  }),
  content: Joi.string().min(1).max(1000).required().messages({
    'string.min': 'Message content cannot be empty',
    'string.max': 'Message content cannot exceed 1000 characters',
    'any.required': 'Message content is required'
  }),
  messageType: Joi.string().default('text'),
  replyTo: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).optional().messages({
    'string.pattern.base': 'Invalid reply message ID format'
  }),
  metadata: Joi.object().optional()
});

const sendMessageSchemaNoAuth = Joi.object({
  senderId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid sender ID format',
    'any.required': 'Sender ID is required'
  }),
  content: Joi.string().min(1).max(1000).required().messages({
    'string.min': 'Message content cannot be empty',
    'string.max': 'Message content cannot exceed 1000 characters',
    'any.required': 'Message content is required'
  }),
  messageType: Joi.string().default('text'),
  replyTo: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).optional().messages({
    'string.pattern.base': 'Invalid reply message ID format'
  }),
  metadata: Joi.object().optional()
});

const markReadSchema = Joi.object({
  matchId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid match ID format',
    'any.required': 'Match ID is required'
  })
});

const markReadSchemaNoAuth = Joi.object({
  userId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid user ID format',
    'any.required': 'User ID is required'
  })
});

const testTypingSchema = Joi.object({
  userId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid user ID format',
    'any.required': 'User ID is required'
  }),
  matchId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid match ID format',
    'any.required': 'Match ID is required'
  }),
  receiverId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid receiver ID format',
    'any.required': 'Receiver ID is required'
  }),
  action: Joi.string().valid('start', 'stop').required().messages({
    'any.only': 'Action must be either "start" or "stop"',
    'any.required': 'Action is required'
  })
});

const typingIndicatorSchema = Joi.object({
  userId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid user ID format',
    'any.required': 'User ID is required'
  }),
  matchId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid match ID format',
    'any.required': 'Match ID is required'
  }),
  receiverId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
    'string.pattern.base': 'Invalid receiver ID format',
    'any.required': 'Receiver ID is required'
  })
});

/**
 * @swagger
 * components:
 *   schemas:
 *     EndRequestRequest:
 *       type: object
 *       required:
 *         - targetUserId
 *       properties:
 *         targetUserId:
 *           type: string
 *           example: "60d5ecb74b24a1234567890a"
 *     
 *     CreateRequestRequest:
 *       type: object
 *       required:
 *         - targetUserId
 *       properties:
 *         targetUserId:
 *           type: string
 *           example: "60d5ecb74b24a1234567890a"
 *     
 *     MatchResponse:
 *       type: object
 *       properties:
 *         success:
 *           type: boolean
 *           example: true
 *         message:
 *           type: string
 *           example: "It's a match!"
 *         data:
 *           type: object
 *           properties:
 *             match:
 *               type: object
 *               properties:
 *                 id:
 *                   type: string
 *                   example: "60d5ecb74b24a1234567890b"
 *                 isMatched:
 *                   type: boolean
 *                   example: true
 *                 matchedAt:
 *                   type: string
 *                   format: date-time
 *                   example: "2023-12-01T10:30:00.000Z"
 *                 status:
 *                   type: string
 *                   example: "matched"
 */

/**
 * @swagger
 * /api/matches/endRequest:
 *   post:
 *     summary: Send a match request to a user
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/EndRequestRequest'
 *     responses:
 *       200:
 *         description: Request sent successfully or it's a match
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/MatchResponse'
 *       400:
 *         description: Bad request - Cannot request yourself, already requested, or blocked user
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Target user not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */

// @route   POST /api/matches/endRequest
// @desc    Send a match request to a user
// @access  Private
router.post('/endRequest', auth, actionLimiter, validateInput(endRequestSchema), async (req, res) => {
  try {
    const { targetUserId } = req.body;
    const currentUserId = req.user.id;

    // Validate target user
    if (targetUserId === currentUserId) {
      return res.status(400).json({
        success: false,
        message: 'Cannot request yourself',
      });
    }

    const targetUser = await User.findById(targetUserId);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'Target user not found',
      });
    }

    const currentUser = await User.findById(currentUserId);



    // Check if users are blocked
    if (currentUser.blockedUsers.includes(targetUserId) ||
      targetUser.blockedUsers.includes(currentUserId)) {
      return res.status(400).json({
        success: false,
        message: 'Cannot request blocked user',
      });
    }

    // Check daily like limit for non-premium users
    if (currentUser.subscribeStatus === 'None') {
      const limitsReset = currentUser.checkAndResetDailyLimits();
      if (limitsReset) {
        await currentUser.save({ validateBeforeSave: false });
      }

      // Check if limit reached
      const DAILY_LIKE_LIMIT = 20;
      if (currentUser.dailyLikesCount >= DAILY_LIKE_LIMIT) {
        return res.status(403).json({
          success: false,
          message: 'Günlük beğeni limitine ulaştınız. Sınırsız beğeni için Premium\'a geçin.',
          code: 'DAILY_LIMIT_REACHED'
        });
      }

      // Increment counter (will be saved at the end of the function)
      currentUser.dailyLikesCount = (currentUser.dailyLikesCount || 0) + 1;
      currentUser.lastLikeDate = new Date();
    }

    // Check for existing match
    let match = await Match.findOne({
      $or: [
        { senderId: currentUserId, receiverId: targetUserId },
        { senderId: targetUserId, receiverId: currentUserId },
      ],
    });

    if (match) {
      // Update existing match
      if (match.senderId.toString() === currentUserId) {
        // Current user already liked
        if (match.interactions.sender.liked) {
          return res.status(400).json({
            success: false,
            message: 'Already requested this user',
          });
        }
        match.interactions.sender.liked = true;
        match.interactions.sender.likedAt = new Date();
      } else {
        // Current user is receiver, update receiver interactions
        match.interactions.receiver.liked = true;
        match.interactions.receiver.likedAt = new Date();
      }

      // Check if it's a mutual like (match)
      if (match.interactions.sender.liked && match.interactions.receiver.liked) {
        match.isMatched = true;
        match.matchedAt = new Date();
        match.status = 'matched';
        match.chatLifetime = new Date(Date.now() + CHAT_LIFETIME_MS); // 6 hours
        match.chatStartedAt = new Date();
      }
    } else {
      // Create new match
      match = new Match({
        senderId: currentUserId,
        receiverId: targetUserId,
        interactions: {
          sender: {
            liked: true,
            likedAt: new Date(),
          },
          receiver: {
            liked: false,
          },
        },
        status: 'pending',
      });
    }

    // Calculate match score and distance
    if (currentUser.location && targetUser.location && currentUser.location.lat && currentUser.location.long && targetUser.location.lat && targetUser.location.long) {
      match.distance = calculateDistance(
        {
          latitude: currentUser.location.lat,
          longitude: currentUser.location.long
        },
        {
          latitude: targetUser.location.lat,
          longitude: targetUser.location.long
        }
      );
    }

    // Find common interests
    if (currentUser.interests && targetUser.interests) {
      match.commonInterests = currentUser.interests.filter(
        interest => targetUser.interests.includes(interest)
      );
    }

    await match.save();

    // Create notification for target user
    await Notification.createLikeNotification(targetUserId, currentUser);

    // If it's a match, create match notifications for both users
    if (match.isMatched) {
      await Promise.all([
        Notification.createMatchNotification(currentUserId, targetUser, match._id),
        Notification.createMatchNotification(targetUserId, currentUser, match._id),
      ]);
    }


    await Promise.all([
      currentUser.save({ validateBeforeSave: false }),
      targetUser.save({ validateBeforeSave: false }),
    ]);

    // Emit socket notifications
    const socketManager = req.app.get('socketManager');
    if (socketManager) {
      // If it's a match, emit match notification to both users with full match object
      if (match.isMatched) {
        const fullMatchDataForReceiver = {
          _id: match._id,
          id: match._id.toString(),
          senderId: match.senderId,
          receiverId: match.receiverId,
          sender: currentUser,
          isMatched: match.isMatched,
          status: match.status,
          createdAt: match.createdAt,
          updatedAt: match.updatedAt,
          matchedAt: match.matchedAt,
          chatLifetime: match.chatLifetime,
          chatStartedAt: match.chatStartedAt,
          isActive: match.isActive,
          distance: match.distance,
          commonInterests: match.commonInterests
        };

        const fullMatchDataForSender = {
          _id: match._id,
          id: match._id.toString(),
          senderId: match.senderId,
          receiverId: match.receiverId,
          receiver: targetUser,
          isMatched: match.isMatched,
          status: match.status,
          createdAt: match.createdAt,
          updatedAt: match.updatedAt,
          matchedAt: match.matchedAt,
          chatLifetime: match.chatLifetime,
          chatStartedAt: match.chatStartedAt,
          isActive: match.isActive,
          distance: match.distance,
          commonInterests: match.commonInterests
        };

        // Emit to both users
        socketManager.emitNewMatch(fullMatchDataForReceiver, targetUserId);
        socketManager.emitNewMatch(fullMatchDataForSender, currentUserId);
      }
    }

    res.json({
      success: true,
      message: match.isMatched ? 'It\'s a match!' : 'Request sent successfully',
      data: {
        match: {
          id: match._id,
          isMatched: match.isMatched,
          matchedAt: match.matchedAt,
          status: match.status,
        },
      },
    });
  } catch (error) {
    console.error('Request user error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during request action',
    });
  }
});

/**
 * @swagger
 * /api/matches/other/createDirectMatch:
 *   post:
 *     summary: Create a direct match between authenticated user and target user using boost
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - targetUserId
 *             properties:
 *               targetUserId:
 *                 type: string
 *                 pattern: '^[0-9a-fA-F]{24}$'
 *                 description: Target user ID (24-character hex string)
 *     responses:
 *       200:
 *         description: Direct match created successfully
 *       400:
 *         description: Bad request or insufficient boosts
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Target user not found
 *       500:
 *         description: Server error
 */

// @route   POST /api/matches/other/createDirectMatch
// @desc    Create a direct match between authenticated user and target user using boost
// @access  Private (requires auth)
router.post('/other/createDirectMatch', auth, validateInput(createRequestSchema), async (req, res) => {
  try {
    const { targetUserId } = req.body;
    const currentUserId = req.user.id;

    // Check if trying to match with self
    if (currentUserId === targetUserId) {
      return res.status(400).json({
        success: false,
        message: 'Cannot match with yourself',
      });
    }

    // Get current user
    const currentUser = await User.findById(currentUserId);
    if (!currentUser) {
      return res.status(404).json({
        success: false,
        message: 'Current user not found',
      });
    }

    // Check boost count
    const boostCount = currentUser.boosts || 0;
    if (boostCount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Insufficient boost count for direct match',
      });
    }

    // Get target user
    const targetUser = await User.findById(targetUserId);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'Target user not found',
      });
    }

    // Check if users have blocked each other
    if (currentUser.blockedUsers.includes(targetUserId) || targetUser.blockedUsers.includes(currentUserId)) {
      return res.status(400).json({
        success: false,
        message: 'Cannot match with blocked user',
      });
    }

    // Check for existing match
    let match = await Match.findOne({
      $or: [
        { senderId: currentUserId, receiverId: targetUserId },
        { senderId: targetUserId, receiverId: currentUserId },
      ],
    });

    if (match && match.isMatched) {
      return res.status(400).json({
        success: false,
        message: 'Match already exists between users',
      });
    }

    // Create or update match with direct match access
    if (match) {
      // Update existing match to be matched directly
      match.isMatched = true;
      match.matchedAt = new Date();
      match.status = 'matched';
      match.chatLifetime = new Date(Date.now() + CHAT_LIFETIME_MS); // 6 hours
      match.chatStartedAt = new Date();

      // Set both sides as liked for direct match
      match.interactions.sender.liked = true;
      match.interactions.receiver.liked = true;
      match.interactions.sender.likedAt = new Date();
      match.interactions.receiver.likedAt = new Date();
    } else {
      // Create new match with direct match access
      match = new Match({
        senderId: currentUserId,
        receiverId: targetUserId,
        interactions: {
          sender: {
            liked: true,
            likedAt: new Date(),
          },
          receiver: {
            liked: true,
            likedAt: new Date(),
          },
        },
        status: 'matched',
        isMatched: true,
        matchedAt: new Date(),
        chatLifetime: new Date(Date.now() + CHAT_LIFETIME_MS), // 6 hours
        chatStartedAt: new Date(),
        isActive: true,
      });
    }

    // Calculate distance if both users have location
    if (currentUser.location && targetUser.location &&
      currentUser.location.lat && currentUser.location.long &&
      targetUser.location.lat && targetUser.location.long) {
      try {
        match.distance = calculateDistance(
          { latitude: currentUser.location.lat, longitude: currentUser.location.long },
          { latitude: targetUser.location.lat, longitude: targetUser.location.long }
        );
      } catch (error) {
        console.log('Distance calculation skipped for direct match:', error.message);
      }
    }

    // Find common interests
    if (currentUser.interests && targetUser.interests) {
      match.commonInterests = currentUser.interests.filter(
        interest => targetUser.interests.includes(interest)
      );
    }

    await match.save();


    // Decrease current user's boost count
    currentUser.boosts -= 1;


    await Promise.all([
      currentUser.save({ validateBeforeSave: false }),
      targetUser.save({ validateBeforeSave: false }),
    ]);

    // Emit socket notifications
    const socketManager = req.app.get('socketManager');
    if (socketManager) {
      // Prepare full match data
      const fullMatchData = {
        _id: match._id,
        id: match._id.toString(),
        senderId: match.senderId,
        receiverId: match.receiverId,
        sender: currentUser,
        receiver: targetUser,
        isMatched: match.isMatched,
        status: match.status,
        createdAt: match.createdAt,
        updatedAt: match.updatedAt,
        matchedAt: match.matchedAt,
        chatLifetime: match.chatLifetime,
        chatStartedAt: match.chatStartedAt,
        isActive: match.isActive,
        distance: match.distance,
        commonInterests: match.commonInterests
      };

      // Emit to both users
      socketManager.emitNewMatch(fullMatchData, currentUserId);
      socketManager.emitNewMatch(fullMatchData, targetUserId);
    }

    res.json({
      success: true,
      message: 'Direct match created successfully',
      data: {
        match: {
          id: match._id,
          targetUser: targetUser,
          isMatched: match.isMatched,
          matchedAt: match.matchedAt,
          status: match.status,
          boostsRemaining: currentUser.boosts,
        },
      },
    });
  } catch (error) {
    console.error('Direct match error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during direct match creation',
    });
  }
});

/**
 * @swagger
 * /api/matches/createRequest:
 *   post:
 *     summary: Create a direct chat request (bypasses matching, goes directly to chat)
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateRequestRequest'
 *     responses:
 *       200:
 *         description: Direct chat request created successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/MatchResponse'
 *       400:
 *         description: Bad request - Cannot request yourself, already requested, or blocked user
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Target user not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */

// @route   POST /api/matches/createRequest
// @desc    Create a direct chat request (bypasses matching, goes directly to chat)
// @access  Private
router.post('/createRequest', auth, actionLimiter, validateInput(createRequestSchema), async (req, res) => {
  try {
    const { targetUserId } = req.body;
    const currentUserId = req.user.id;

    // Validate target user
    if (targetUserId === currentUserId) {
      return res.status(400).json({
        success: false,
        message: 'Cannot create request for yourself',
      });
    }

    const targetUser = await User.findById(targetUserId);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'Target user not found',
      });
    }

    const currentUser = await User.findById(currentUserId);
    // Check for boosts
    if (!currentUser.boosts || currentUser.boosts < 1) {
      return res.status(403).json({
        success: false,
        message: 'No boosts available',
      });
    }

    // Decrease current user's boost count
    currentUser.boosts -= 1;
    // Check if users are blocked
    if (currentUser.blockedUsers.includes(targetUserId) ||
      targetUser.blockedUsers.includes(currentUserId)) {
      return res.status(400).json({
        success: false,
        message: 'Cannot create request for blocked user',
      });
    }

    // Check for existing match
    let match = await Match.findOne({
      $or: [
        { senderId: currentUserId, receiverId: targetUserId },
        { senderId: targetUserId, receiverId: currentUserId },
      ],
    });

    if (match && match.isMatched) {
      return res.status(400).json({
        success: false,
        message: 'Chat already exists with this user',
      });
    }

    // Create or update match with direct chat access
    if (match) {
      // Update existing match to be matched directly
      match.isMatched = true;
      match.matchedAt = new Date();
      match.status = 'matched';
      match.chatLifetime = new Date(Date.now() + CHAT_LIFETIME_MS); // 6 hours
      match.chatStartedAt = new Date();
      match.isActive = true;

      // Set both sides as liked for direct chat
      match.interactions.sender.liked = true;
      match.interactions.receiver.liked = true;
      match.interactions.sender.likedAt = new Date();
      match.interactions.receiver.likedAt = new Date();
    } else {
      // Create new match with direct chat access
      match = new Match({
        senderId: currentUserId,
        receiverId: targetUserId,
        interactions: {
          sender: {
            liked: true,
            likedAt: new Date(),
          },
          receiver: {
            liked: true,
            likedAt: new Date(),
          },
        },
        status: 'matched',
        isMatched: true,
        matchedAt: new Date(),
        chatLifetime: new Date(Date.now() + CHAT_LIFETIME_MS), // 6 hours
        chatStartedAt: new Date(),
      });
    }

    // Calculate match score and distance
    if (currentUser.location && targetUser.location && currentUser.location.lat && currentUser.location.long && targetUser.location.lat && targetUser.location.long) {
      match.distance = calculateDistance(
        {
          latitude: currentUser.location.lat,
          longitude: currentUser.location.long
        },
        {
          latitude: targetUser.location.lat,
          longitude: targetUser.location.long
        }
      );
    }

    // Find common interests
    if (currentUser.interests && targetUser.interests) {
      match.commonInterests = currentUser.interests.filter(
        interest => targetUser.interests.includes(interest)
      );
    }

    await match.save();


    await Promise.all([
      currentUser.save({ validateBeforeSave: false }),
      targetUser.save({ validateBeforeSave: false }),
    ]);

    // Emit socket notification to both users
    const socketManager = req.app.get('socketManager');
    if (socketManager) {
      // Emit new match notification with full match object to both users
      const fullMatchDataForReceiver = {
        _id: match._id,
        id: match._id.toString(),
        senderId: match.senderId,
        receiverId: match.receiverId,
        sender: currentUser,
        isMatched: match.isMatched,
        status: match.status,
        createdAt: match.createdAt,
        updatedAt: match.updatedAt,
        matchedAt: match.matchedAt,
        chatLifetime: match.chatLifetime,
        chatStartedAt: match.chatStartedAt,
        isActive: match.isActive,
        distance: match.distance,
        commonInterests: match.commonInterests
      };

      const fullMatchDataForSender = {
        _id: match._id,
        id: match._id.toString(),
        senderId: match.senderId,
        receiverId: match.receiverId,
        receiver: targetUser,
        isMatched: match.isMatched,
        status: match.status,
        createdAt: match.createdAt,
        updatedAt: match.updatedAt,
        matchedAt: match.matchedAt,
        chatLifetime: match.chatLifetime,
        chatStartedAt: match.chatStartedAt,
        isActive: match.isActive,
        distance: match.distance,
        commonInterests: match.commonInterests
      };

      // Emit to both users
      socketManager.emitNewMatch(fullMatchDataForReceiver, targetUserId);
      socketManager.emitNewMatch(fullMatchDataForSender, currentUserId);
    }

    res.json({
      success: true,
      message: 'Direct chat created successfully',
      data: {
        match: {
          id: match._id,
          isMatched: match.isMatched,
          matchedAt: match.matchedAt,
          status: match.status,
        },
      },
    });
  } catch (error) {
    console.error('Create request error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during create request action',
    });
  }
});

/**
 * @swagger
 * /api/matches:
 *   get:
 *     summary: Get user's matches
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *         description: Number of matches to return
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *         description: Page number
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           default: matched
 *           enum: [matched, pending, passed]
 *         description: Match status filter
 *     responses:
 *       200:
 *         description: Matches retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     matches:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/MatchResponse'
 *                     total:
 *                       type: integer
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */

// @route   GET /api/matches
// @desc    Get user's matches
// @access  Private
router.get('/', auth, matchLimiter, async (req, res) => {
  try {
    const {
      limit = 100,
      page = 1,
      status,
      exclude_status,
    } = req.query;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const userId = new mongoose.Types.ObjectId(req.user.id);

    // Build status filter
    let statusFilter = {};
    if (status) {
      statusFilter.status = status;
    } else if (exclude_status) {
      // For excluding multiple statuses, split by comma
      const excludeStatuses = exclude_status.split(',');
      statusFilter.status = { $nin: excludeStatuses };
    }



    // First, do a quick count to see if user has any matches
    const matchCount = await Match.countDocuments({
      $or: [
        { senderId: new mongoose.Types.ObjectId(req.user.id) },
        { receiverId: new mongoose.Types.ObjectId(req.user.id) }
      ],
      ...statusFilter
    });



    // If no matches, return early
    if (matchCount === 0) {
      return res.json({
        success: true,
        data: {
          matches: [],
          total: 0,
          page: parseInt(page),
          limit: parseInt(limit),
        },
      });
    }

    const pipeline = [
      // Match documents for the user
      {
        $match: {
          $or: [
            { senderId: new mongoose.Types.ObjectId(req.user.id) },
            { receiverId: new mongoose.Types.ObjectId(req.user.id) }
          ],
          ...statusFilter
        }
      },

      // // Filter out blocked matches
      // {
      //   $match: {
      //     $or: [
      //       { blocks: { $exists: false } },
      //       { blocks: { $size: 0 } },
      //       {
      //         blocks: {
      //           $not: {
      //             $elemMatch: {
      //               $or: [
      //                 { blockedBy: new mongoose.Types.ObjectId(req.user.id) },
      //                 { blockedUser: new mongoose.Types.ObjectId(req.user.id) }
      //               ]
      //             }
      //           }
      //         }
      //       }
      //     ]
      //   }
      // },

      // Lookup sender user data (raw data without projection)
      {
        $lookup: {
          from: 'users',
          localField: 'senderId',
          foreignField: '_id',
          as: 'senderData'
        }
      },

      // Lookup receiver user data (raw data without projection)
      {
        $lookup: {
          from: 'users',
          localField: 'receiverId',
          foreignField: '_id',
          as: 'receiverData'
        }
      },

      // Lookup last message
      {
        $lookup: {
          from: 'messages',
          let: { matchId: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ['$matchId', '$$matchId'] }
              }
            },
            { $sort: { sentAt: -1 } },
            { $limit: 1 },

          ],
          as: 'lastMessageData'
        }
      },

      // Lookup unread messages count
      {
        $lookup: {
          from: 'messages',
          let: {
            matchId: '$_id',
            currentUserId: new mongoose.Types.ObjectId(req.user.id)
          },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$matchId', '$$matchId'] },
                    { $ne: ['$senderId', '$$currentUserId'] }, // Messages not sent by current user
                    { $eq: ['$isRead', false] }, // Unread messages
                    { $ne: ['$isDeleted', true] } // Not deleted messages
                  ]
                }
              }
            },
            {
              $count: 'unreadCount'
            }
          ],
          as: 'unreadData'
        }
      },

      // Add computed fields
      {
        $addFields: {
          senderId: {
            $mergeObjects: [
              { $arrayElemAt: ['$senderData', 0] },
              { rosette: { $ifNull: [{ $arrayElemAt: ['$senderData.highestLevel', 0] }, 0] } }
            ]
          },
          receiverId: {
            $mergeObjects: [
              { $arrayElemAt: ['$receiverData', 0] },
              { rosette: { $ifNull: [{ $arrayElemAt: ['$receiverData.highestLevel', 0] }, 0] } }
            ]
          },
          lastMessage: { $arrayElemAt: ['$lastMessageData', 0] },
          lastMessageAt: { $arrayElemAt: ['$lastMessageData.sentAt', 0] },
          // Calculate unread count from lookup result
          unreadCount: {
            $ifNull: [
              { $arrayElemAt: ['$unreadData.unreadCount', 0] },
              0
            ]
          }
        }
      },

      // Remove temporary fields
      {
        $project: {
          senderData: 0,
          receiverData: 0,
          lastMessageData: 0,
          unreadData: 0
        }
      },

      // Sort by last message date (most recent first)
      {
        $sort: { lastMessageAt: -1, createdAt: -1 }
      },

      // Pagination
      { $skip: skip },
      { $limit: parseInt(limit) }
    ];

    const populatedMatches = await Match.aggregate(pipeline);

    res.json({
      success: true,
      data: {
        matches: populatedMatches,
        total: populatedMatches.length,
        page: parseInt(page),
        limit: parseInt(limit),
      },
    });
  } catch (error) {
    console.error('Get matches error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching matches',
    });
  }
});

/**
 * @swagger
 * /api/matches/pending:
 *   get:
 *     summary: Get pending matches (users who liked current user)
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *         description: Number of pending matches to return
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *         description: Page number
 *     responses:
 *       200:
 *         description: Pending matches retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     matches:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/MatchResponse'
 *                     total:
 *                       type: integer
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */

// @route   GET /api/matches/pending
// @desc    Get pending matches (users who liked current user)
// @access  Private
router.get('/pending', auth, matchLimiter, async (req, res) => {
  try {
    const { limit = 20, page = 1 } = req.query;

    const pendingMatches = await Match.findPendingMatchesForUser(req.user.id, {
      limit: parseInt(limit),
      page: parseInt(page),
    });

    // Populate sender details
    const matchesWithDetails = await Promise.all(
      pendingMatches.map(async (match) => {
        const matchObj = match.toObject();

        const sender = await User.findById(match.senderId)

        matchObj.sender = sender;

        return matchObj;
      })
    );

    res.json({
      success: true,
      data: {
        matches: matchesWithDetails,
        total: matchesWithDetails.length,
        page: parseInt(page),
        limit: parseInt(limit),
      },
    });
  } catch (error) {
    console.error('Get pending matches error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching pending matches',
    });
  }
});

/**
 * @swagger
 * /api/matches/{id}:
 *   get:
 *     summary: Get specific match details
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Match ID
 *     responses:
 *       200:
 *         description: Match details retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     match:
 *                       $ref: '#/components/schemas/MatchResponse'
 *       403:
 *         description: Access denied
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Match not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */

// @route   GET /api/matches/:id
// @desc    Get specific match details
// @access  Private
router.get('/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;

    const match = await Match.findById(id)
      .populate('senderId', 'name profileImages age bio interests')
      .populate('receiverId', 'name profileImages age bio interests');

    if (!match) {
      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }

    // Verify user is part of this match
    if (match.senderId._id.toString() !== req.user.id &&
      match.receiverId._id.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    const matchObj = match.toObject();
    matchObj.unreadCount = match.getUnreadCountForUser(req.user.id);
    matchObj.isChatExpired = match.isChatExpired;
    matchObj.remainingChatTime = match.remainingChatTime;

    res.json({
      success: true,
      data: { match: matchObj },
    });
  } catch (error) {
    console.error('Get match details error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching match details',
    });
  }
});

// @route   PUT /api/matches/:id/extend
// @desc    Extend chat lifetime (boost feature)
// @access  Private
router.put('/:id/extend', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const { hours = 24 } = req.body;



    const match = await Match.findById(id);
    if (!match) {

      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }


    // Verify user is part of this match
    if (match.senderId.toString() !== req.user.id &&
      match.receiverId.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    // Check if user has enough coins/boosts
    const user = await User.findById(req.user.id);


    if (!user) {

      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Temporarily give user more coins for testing
    if (user.coins < 1) {

      user.coins = 10;
      await user.save({ validateBeforeSave: false });
    }

    if (user.coins < 1) {

      return res.status(400).json({
        success: false,
        message: 'Insufficient coins to extend chat',
      });
    }

    // If match is expired, reactivate it
    if (match.status === 'expired') {
      match.status = 'matched';
      match.isActive = true;
    }

    // Apply boost to extend chat lifetime
    await match.applyBoost(req.user.id, hours);

    // Deduct coin
    user.coins -= 1;
    await user.save({ validateBeforeSave: false });



    res.json({
      success: true,
      message: 'Chat extended successfully',
      data: {
        remainingChatTime: match.remainingChatTime,
        chatExpiresAt: match.chatExpiresAt,
      },
    });
  } catch (error) {
    console.error('Extend chat error:', error);
    console.error('Error stack:', error.stack);
    console.error('Match ID:', req.params.id);
    console.error('User ID:', req.user.id);
    res.status(500).json({
      success: false,
      message: 'Server error while extending chat',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
});

// Note: Chat lifetime extension is now handled automatically in socket.js
// when messages are sent, so this separate endpoint is no longer needed

// @route   DELETE /api/matches/:id
// @desc    Unmatch/delete a match
// @access  Private
router.delete('/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;

    const match = await Match.findById(id);
    if (!match) {
      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }

    // Verify user is part of this match
    if (match.senderId.toString() !== req.user.id &&
      match.receiverId.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    // Soft delete - mark as unmatched
    match.status = 'unmatched';
    match.isActive = false;
    match.isMatched = false;
    await match.save({ validateBeforeSave: false });

    res.json({
      success: true,
      message: 'Match deleted successfully',
    });
  } catch (error) {
    console.error('Delete match error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while deleting match',
    });
  }
});

// @route   GET /api/matches/stats/summary
// @desc    Get match statistics for user
// @access  Private
router.get('/stats/summary', auth, async (req, res) => {
  try {
    const userId = req.user.id;

    // Get various match counts
    const [
      totalMatches,
      activeMatches,
      pendingMatches,
    ] = await Promise.all([
      Match.countDocuments({
        $or: [{ senderId: userId }, { receiverId: userId }],
        status: 'matched',
      }),
      Match.countDocuments({
        $or: [{ senderId: userId }, { receiverId: userId }],
        status: 'matched',
        isActive: true,
      }),
      Match.countDocuments({
        receiverId: userId,
        status: 'pending',
      }),

    ]);

    // Get user stats
    const user = await User.findById(userId).select('stats');

    res.json({
      success: true,
      data: {
        matches: {
          total: totalMatches,
          active: activeMatches,
          pending: pendingMatches,
          expired: expiredMatches,
        },
        userStats: user.stats,
      },
    });
  } catch (error) {
    console.error('Get match stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching match statistics',
    });
  }
});

/**
 * @swagger
 * /api/matches/{matchId}/accept:
 *   put:
 *     summary: Accept a match
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *         description: Match ID
 *     responses:
 *       200:
 *         description: Match accepted successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: "Match accepted successfully"
 *                 data:
 *                   type: object
 *                   properties:
 *                     match:
 *                       type: object
 *                       properties:
 *                         id:
 *                           type: string
 *                         status:
 *                           type: string
 *                           example: "matched"
 *                         isMatched:
 *                           type: boolean
 *                           example: true
 *                         matchedAt:
 *                           type: string
 *                           format: date-time
 *       404:
 *         description: Match not found
 *       403:
 *         description: Access denied
 *       500:
 *         description: Server error
 */

// @route   PUT /api/matches/:matchId/accept
// @desc    Accept a match
// @access  Private
router.put('/:matchId/accept', auth, actionLimiter, async (req, res) => {
  try {
    const { matchId } = req.params;
    const { useSuperLike } = req.body;
    const currentUserId = req.user.id;

    // If using super like, check and deduct boost
    if (useSuperLike) {
      const user = await User.findById(currentUserId);
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found',
        });
      }

      if (user.boosts < 1) {
        return res.status(400).json({
          success: false,
          message: 'Insufficient boosts for super like',
        });
      }

      // Deduct boost
      user.boosts -= 1;
      await user.save();
    }

    // Find the match
    const match = await Match.findById(matchId)
      .populate('senderId', 'name profileImages')
      .populate('receiverId', 'name profileImages');

    if (!match) {
      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }

    // Verify user is part of this match
    if (match.senderId._id.toString() !== currentUserId &&
      match.receiverId._id.toString() !== currentUserId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    // Check if match is already accepted
    if (match.status === 'matched') {
      return res.status(400).json({
        success: false,
        message: 'Match already accepted',
      });
    }

    // Update match status to matched
    match.status = 'matched';
    match.isMatched = true;
    match.matchedAt = new Date();
    match.isActive = true;

    // Set chat lifetime (6 hours from now)
    match.chatLifetime = new Date(Date.now() + CHAT_LIFETIME_MS);
    match.chatStartedAt = new Date();

    // Update interactions based on who is accepting
    if (match.senderId._id.toString() === currentUserId) {
      match.interactions.sender.liked = true;
      match.interactions.sender.likedAt = new Date();
    } else {
      match.interactions.receiver.liked = true;
      match.interactions.receiver.likedAt = new Date();
    }

    await match.save();

    // Create notification for the other user
    const otherUserId = match.senderId._id.toString() === currentUserId
      ? match.receiverId._id
      : match.senderId._id;
    const currentUser = match.senderId._id.toString() === currentUserId
      ? match.senderId
      : match.receiverId;

    await Notification.createMatchNotification(otherUserId, currentUser, match._id);


    res.json({
      success: true,
      message: 'Match accepted successfully',
      data: {
        match: {
          id: match._id,
          status: match.status,
          isMatched: match.isMatched,
          matchedAt: match.matchedAt,
          chatLifetime: match.chatLifetime,
          senderId: match.senderId._id,
          receiverId: match.receiverId._id,
        },
      },
    });
  } catch (error) {
    console.error('Accept match error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while accepting match',
    });
  }
});

/**
 * @swagger
 * /api/matches/{matchId}/reject:
 *   put:
 *     summary: Reject a match
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *         description: Match ID
 *     responses:
 *       200:
 *         description: Match rejected successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: "Match rejected successfully"
 *                 data:
 *                   type: object
 *                   properties:
 *                     match:
 *                       type: object
 *                       properties:
 *                         id:
 *                           type: string
 *                         status:
 *                           type: string
 *                           example: "rejected"
 *                         isMatched:
 *                           type: boolean
 *                           example: false
 *       404:
 *         description: Match not found
 *       403:
 *         description: Access denied
 *       500:
 *         description: Server error
 */

// @route   PUT /api/matches/:matchId/reject
// @desc    Reject a match
// @access  Private
router.put('/:matchId/reject', auth, actionLimiter, async (req, res) => {
  try {
    const { matchId } = req.params;
    const currentUserId = req.user.id;

    // Find the match
    const match = await Match.findById(matchId)
      .populate('senderId', 'name profileImages')
      .populate('receiverId', 'name profileImages');

    if (!match) {
      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }

    // Verify user is part of this match
    if (match.senderId._id.toString() !== currentUserId &&
      match.receiverId._id.toString() !== currentUserId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    // Check if match is already rejected
    if (match.status === 'rejected') {
      return res.status(400).json({
        success: false,
        message: 'Match already rejected',
      });
    }

    // Update match status to rejected
    match.status = 'rejected';
    match.isMatched = false;
    match.isActive = false;

    // Update interactions based on who is rejecting
    if (match.senderId._id.toString() === currentUserId) {
      match.interactions.sender.passed = true;
      match.interactions.sender.passedAt = new Date();
    } else {
      match.interactions.receiver.passed = true;
      match.interactions.receiver.passedAt = new Date();
    }

    await match.save();

    res.json({
      success: true,
      message: 'Match rejected successfully',
      data: {
        match: {
          id: match._id,
          status: match.status,
          isMatched: match.isMatched,
          senderId: match.senderId._id,
          receiverId: match.receiverId._id,
        },
      },
    });
  } catch (error) {
    console.error('Reject match error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while rejecting match',
    });
  }
});

/**
 * @swagger
 * /api/matches/{matchId}/messages:
 *   post:
 *     summary: Send a message in a match
 *     tags: [Messages]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *           pattern: '^[0-9a-fA-F]{24}$'
 *         description: Match ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - content
 *             properties:
 *               content:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 1000
 *                 description: Message content
 *               messageType:
 *                 type: string
 *                 default: text
 *               replyTo:
 *                 type: string
 *                 pattern: '^[0-9a-fA-F]{24}$'
 *                 description: ID of message being replied to
 *               metadata:
 *                 type: object
 *                 description: Additional metadata for the message
 *     responses:
 *       200:
 *         description: Message sent successfully
 *       400:
 *         description: Bad request
 *       403:
 *         description: Not authorized to send message in this match
 *       404:
 *         description: Match not found
 *       500:
 *         description: Server error
 */

// @route   POST /api/matches/:matchId/messages
// @desc    Send a message in a match
// @access  Private
router.post('/:matchId/messages', actionLimiter, async (req, res) => {
  try {
    const { matchId } = req.params;
    const { senderId, content, messageType = 'text', replyTo, metadata } = req.body;

    console.log(`📨 [ADMIN MESSAGE] Received message request:`, {
      matchId,
      senderId,
      content: content?.substring(0, 50),
      messageType,
      fromAdmin: metadata?.fromAdmin
    });

    // Validate input
    const { error } = sendMessageSchemaNoAuth.validate({ senderId, content, messageType, replyTo, metadata });
    if (error) {
      console.log(`❌ [ADMIN MESSAGE] Validation error:`, error.details[0].message);
      return res.status(400).json({
        success: false,
        message: error.details[0].message,
      });
    }

    // Find the match and verify user is part of it
    const match = await Match.findById(matchId);
    if (!match) {
      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }

    // Check if user is part of this match
    if (match.senderId.toString() !== senderId && match.receiverId.toString() !== senderId) {
      return res.status(403).json({
        success: false,
        message: 'Sender is not authorized to send message in this match',
      });
    }

    // Check if match is active and matched
    if (match.status != "matched") {
      return res.status(400).json({
        success: false,
        message: 'Cannot send message in inactive or unmatched conversation',
      });
    }

    // Determine receiver
    const receiverId = match.senderId.toString() === senderId ? match.receiverId : match.senderId;

    // Validate reply message if provided
    if (replyTo) {
      const replyMessage = await Message.findOne({ _id: replyTo, matchId });
      if (!replyMessage) {
        return res.status(400).json({
          success: false,
          message: 'Reply message not found in this match',
        });
      }
    }

    // Create the message
    const message = new Message({
      matchId,
      senderId,
      receiverId,
      content,
      messageType,
      replyTo: replyTo || undefined,
      metadata: metadata || undefined,
      isDelivered: true,
      deliveredAt: new Date(),
    });

    await message.save();

    // Update match's last activity
    match.lastActivity = new Date();
    await match.save();
    ;

    console.log(`✅ [ADMIN MESSAGE] Message saved:`, {
      messageId: message._id,
      senderId: message.senderId,
      receiverId: message.receiverId,
      matchId: message.matchId
    });

    // Emit socket event to receiver
    const socketManager = req.app.get('socketManager');
    if (socketManager) {

      // Check if receiver is online
      const isReceiverOnline = socketManager.isUserOnline(receiverId);
      const isSenderOnline = socketManager.isUserOnline(senderId);

      console.log(`📡 [ADMIN MESSAGE] Emitting to receiver:`, {
        receiverId: receiverId.toString(),
        isReceiverOnline,
        isSenderOnline
      });

      socketManager.emitNewMessage(receiverId, message);

    } else {
      console.error(`❌ [MESSAGE ENDPOINT] SocketManager not found! Message ${message._id} will not be sent via socket`);
    }

    // Check if this message is from admin - if so, skip AI trigger
    const isFromAdmin = metadata?.fromAdmin === true;

    // AI Bot trigger - only if NOT from admin
    if (!isFromAdmin) {
      try {
        const aiService = require('../services/aiService');
        const User = require('../models/User');
        const receiver = await User.findById(receiverId);

        if (receiver && receiver.other === true && aiService.isEnabled()) {
          // Only create AI trigger for text messages
          if (messageType === 'text') {
            const triggerService = require('../services/triggerService');
            await triggerService.createAIMessageResponseTrigger(
              matchId,
              receiverId,
              senderId,
              message._id,
              null
            );
            console.log(`✅ [MESSAGE ENDPOINT] AI trigger created for message ${message._id}`);
          }
        }
      } catch (aiError) {
        console.error('AI Bot Trigger Error in messages endpoint:', aiError);
      }
    } else {
      console.log(`🤖 [MESSAGE ENDPOINT] Message from admin, skipping AI trigger`);
    }

    res.json({
      success: true,
      message: 'Message sent successfully',
      data: {
        message,
      },
    });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while sending message',
    });
  }
});

/**
 * @swagger
 * /api/matches/{matchId}/messages:
 *   get:
 *     summary: Get messages for a match
 *     tags: [Messages]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *           pattern: '^[0-9a-fA-F]{24}$'
 *         description: Match ID
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *         description: Page number
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *         description: Number of messages per page
 *       - in: query
 *         name: before
 *         schema:
 *           type: string
 *         description: Get messages before this date (ISO string)
 *     responses:
 *       200:
 *         description: Messages retrieved successfully
 *       403:
 *         description: Not authorized to view messages in this match
 *       404:
 *         description: Match not found
 *       500:
 *         description: Server error
 */
// @route   GET /api/matches/:matchId/messages
// @desc    Get messages for a match
// @access  Private
router.get('/:matchId/messages', matchLimiter, async (req, res) => {
  try {
    const { matchId } = req.params;
    const { page = 1, limit = 200, before, userId } = req.query;

    // Validate matchId
    if (!mongoose.Types.ObjectId.isValid(matchId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid match ID format',
      });
    }

    // Validate userId if provided
    if (userId && !mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid user ID format',
      });
    }

    // Find the match and verify user is part of it
    const match = await Match.findById(matchId);
    if (!match) {
      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }

    // Check if user is part of this match (if userId is provided)
    if (userId && match.senderId.toString() !== userId && match.receiverId.toString() !== userId) {
      return res.status(403).json({
        success: false,
        message: 'User is not authorized to view messages in this match',
      });
    }

    // Build query
    const query = {
      matchId,
      isDeleted: false,
    };

    if (before) {
      query.createdAt = { $lt: new Date(before) };
    }

    // Calculate pagination
    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(500, Math.max(1, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    // Get messages with pagination
    const messages = await Message.find(query)
      .populate([
        { path: 'senderId', select: 'name profileImage' },
        { path: 'receiverId', select: 'name profileImage' },
        { path: 'replyTo', select: 'content senderId createdAt' }
      ])
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean();

    // Get total count for pagination
    const totalMessages = await Message.countDocuments(query);
    const totalPages = Math.ceil(totalMessages / limitNum);
    const hasNextPage = pageNum < totalPages;
    const hasPrevPage = pageNum > 1;

    // Get unread count for current user (if userId is provided)
    let unreadCount = 0;
    if (userId) {
      unreadCount = await Message.countDocuments({
        matchId,
        receiverId: userId,
        isRead: false,
        isDeleted: false,
      });
    }

    res.json({
      success: true,
      data: {
        messages: messages.reverse(), // Reverse to show oldest first
        pagination: {
          currentPage: pageNum,
          totalPages,
          totalMessages,
          hasNextPage,
          hasPrevPage,
          limit: limitNum,
        },
        unreadCount,
      },
    });
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while retrieving messages',
    });
  }
});
/**
 * @swagger
 * /api/matches/{matchId}/messages/mark-read:
 *   post:
 *     summary: Mark all messages as read in a match
 *     tags: [Messages]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *           pattern: '^[0-9a-fA-F]{24}$'
 *         description: Match ID
 *     responses:
 *       200:
 *         description: Messages marked as read successfully
 *       403:
 *         description: Not authorized to mark messages in this match
 *       404:
 *         description: Match not found
 *       500:
 *         description: Server error
 */

// @route   POST /api/matches/:matchId/messages/mark-read
// @desc    Mark all messages as read in a match
// @access  Private
router.post('/:matchId/messages/mark-read', async (req, res) => {
  try {
    const { matchId } = req.params;
    const { userId } = req.body;

    // Validate input
    const { error } = markReadSchemaNoAuth.validate({ userId });
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.details[0].message,
      });
    }

    // Validate matchId
    if (!mongoose.Types.ObjectId.isValid(matchId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid match ID format',
      });
    }

    // Find the match and verify user is part of it
    const match = await Match.findById(matchId);
    if (!match) {
      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }

    // Check if user is part of this match
    if (match.senderId.toString() !== userId && match.receiverId.toString() !== userId) {
      return res.status(403).json({
        success: false,
        message: 'User is not authorized to mark messages in this match',
      });
    }

    // Mark all unread messages as read for current user
    const result = await Message.updateMany(
      {
        matchId,
        receiverId: userId,
        isRead: false,
        isDeleted: false,
      },
      {
        $set: {
          isRead: true,
          readAt: new Date(),
        },
      }
    );

    // Emit socket event to sender about read status
    const socketManager = req.app.get('socketManager');
    if (socketManager) {
      const otherUserId = match.senderId.toString() === userId ? match.receiverId : match.senderId;
      socketManager.emitMessagesRead(otherUserId, matchId, userId);
    }

    res.json({
      success: true,
      message: 'Messages marked as read successfully',
      data: {
        markedCount: result.modifiedCount,
      },
    });
  } catch (error) {
    console.error('Mark messages read error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while marking messages as read',
    });
  }
});

/**
 * @swagger
 * /api/matches/messages/unread-count:
 *   get:
 *     summary: Get total unread message count for user
 *     tags: [Messages]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Unread count retrieved successfully
 *       500:
 *         description: Server error
 */

// @route   GET /api/matches/messages/unread-count
// @desc    Get total unread message count for user
// @access  Private
router.get('/messages/unread-count', async (req, res) => {
  try {
    const { userId } = req.query;

    // Validate userId
    if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: 'Valid user ID is required',
      });
    }

    // Get total unread count across all matches
    const unreadCount = await Message.countDocuments({
      receiverId: userId,
      isRead: false,
      isDeleted: false,
    });

    res.json({
      success: true,
      data: {
        unreadCount,
      },
    });
  } catch (error) {
    console.error('Get unread count error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while getting unread count',
    });
  }
});

/**
 * @swagger
 * /api/matches/test/typing/start:
 *   post:
 *     summary: Start typing indicator
 *     tags: [Matches]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - userId
 *               - matchId
 *               - receiverId
 *             properties:
 *               userId:
 *                 type: string
 *                 pattern: '^[0-9a-fA-F]{24}$'
 *                 description: User ID who is typing (24-character hex string)
 *                 example: "60d5ecb74b24a1234567890a"
 *               matchId:
 *                 type: string
 *                 pattern: '^[0-9a-fA-F]{24}$'
 *                 description: Match ID (24-character hex string)
 *                 example: "60d5ecb74b24a1234567890b"
 *               receiverId:
 *                 type: string
 *                 pattern: '^[0-9a-fA-F]{24}$'
 *                 description: Receiver user ID (24-character hex string)
 *                 example: "60d5ecb74b24a1234567890c"
 *     responses:
 *       200:
 *         description: Typing start indicator sent successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: "Typing start indicator sent successfully"
 *                 data:
 *                   type: object
 *                   properties:
 *                     action:
 *                       type: string
 *                       example: "start"
 *                     userOnline:
 *                       type: boolean
 *                       description: Whether the receiver user is currently online
 *                     socketId:
 *                       type: string
 *                       description: Socket ID of the receiver (if online)
 *       400:
 *         description: Bad request - Invalid input or user not found
 *       500:
 *         description: Server error
 */

/**
 * @swagger
 * /api/matches/test/typing/stop:
 *   post:
 *     summary: Stop typing indicator
 *     tags: [Matches]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - userId
 *               - matchId
 *               - receiverId
 *             properties:
 *               userId:
 *                 type: string
 *                 pattern: '^[0-9a-fA-F]{24}$'
 *                 description: User ID who stopped typing (24-character hex string)
 *                 example: "60d5ecb74b24a1234567890a"
 *               matchId:
 *                 type: string
 *                 pattern: '^[0-9a-fA-F]{24}$'
 *                 description: Match ID (24-character hex string)
 *                 example: "60d5ecb74b24a1234567890b"
 *               receiverId:
 *                 type: string
 *                 pattern: '^[0-9a-fA-F]{24}$'
 *                 description: Receiver user ID (24-character hex string)
 *                 example: "60d5ecb74b24a1234567890c"
 *     responses:
 *       200:
 *         description: Typing stop indicator sent successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: "Typing stop indicator sent successfully"
 *                 data:
 *                   type: object
 *                   properties:
 *                     action:
 *                       type: string
 *                       example: "stop"
 *                     userOnline:
 *                       type: boolean
 *                       description: Whether the receiver user is currently online
 *                     socketId:
 *                       type: string
 *                       description: Socket ID of the receiver (if online)
 *       400:
 *         description: Bad request - Invalid input or user not found
 *       500:
 *         description: Server error
 */

// @route   POST /api/matches/test/typing
// @desc    Test typing indicator functionality
// @access  Public (no auth required for testing)
router.post('/test/typing', validateInput(testTypingSchema), async (req, res) => {
  try {
    const { userId, matchId, receiverId, action = 'start' } = req.body;

    // Validate that users exist
    const [user, receiver] = await Promise.all([
      User.findById(userId),
      User.findById(receiverId)
    ]);

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'User not found',
      });
    }

    if (!receiver) {
      return res.status(400).json({
        success: false,
        message: 'Receiver not found',
      });
    }

    // Validate that match exists
    const match = await Match.findById(matchId);
    if (!match) {
      return res.status(400).json({
        success: false,
        message: 'Match not found',
      });
    }

    // Validate that users are part of the match
    if (!(match.senderId.toString() === userId || match.receiverId.toString() === userId) ||
      !(match.senderId.toString() === receiverId || match.receiverId.toString() === receiverId)) {
      return res.status(400).json({
        success: false,
        message: 'Users are not part of this match',
      });
    }

    // Get socket manager and check if receiver is online
    const socketManager = req.app.get('socketManager');
    let userOnline = false;
    let socketId = null;

    if (socketManager && socketManager.connectedUsers) {
      socketId = socketManager.connectedUsers.get(receiverId);
      userOnline = !!socketId;

      if (userOnline && socketManager.io) {
        // Send typing event to the receiver's socket based on action
        const eventName = action === 'stop' ? 'typing_stop' : 'typing_start';
        const isTyping = action !== 'stop';

        socketManager.io.to(socketId).emit(eventName, {
          userId: userId,
          matchId: matchId,
          receiverId: receiverId,
          isTyping: isTyping
        });


      }
    }

    res.json({
      success: true,
      message: userOnline ? `Typing ${action} indicator sent successfully` : `Typing ${action} indicator prepared (user offline)`,
      data: {
        userOnline,
        socketId: userOnline ? socketId : null,
        action: action,
        testData: {
          userId,
          matchId,
          receiverId,
          action,
          timestamp: new Date().toISOString()
        }
      },
    });
  } catch (error) {
    console.error('Test typing error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during typing test',
    });
  }
});

// @route   POST /api/matches/test/typing/start
// @desc    Start typing indicator
// @access  Public (no auth required for testing)
router.post('/test/typing/start', validateInput(typingIndicatorSchema), async (req, res) => {
  try {
    const { userId, matchId, receiverId } = req.body;

    // Validate that users exist
    const [user, receiver] = await Promise.all([
      User.findById(userId),
      User.findById(receiverId)
    ]);

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'User not found',
      });
    }

    if (!receiver) {
      return res.status(400).json({
        success: false,
        message: 'Receiver not found',
      });
    }

    // Validate that match exists
    const match = await Match.findById(matchId);
    if (!match) {
      return res.status(400).json({
        success: false,
        message: 'Match not found',
      });
    }

    // Validate that users are part of the match
    if (!(match.senderId.toString() === userId || match.receiverId.toString() === userId) ||
      !(match.senderId.toString() === receiverId || match.receiverId.toString() === receiverId)) {
      return res.status(400).json({
        success: false,
        message: 'Users are not part of this match',
      });
    }

    // Get socket manager and check if receiver is online
    const socketManager = req.app.get('socketManager');
    let userOnline = false;
    let socketId = null;

    if (socketManager && socketManager.connectedUsers) {
      socketId = socketManager.connectedUsers.get(receiverId);
      userOnline = !!socketId;

      if (userOnline && socketManager.io) {
        socketManager.io.to(socketId).emit('typing_start', {
          userId: userId,
          matchId: matchId,
          receiverId: receiverId,
          isTyping: true
        });


      }
    }

    res.json({
      success: true,
      message: userOnline ? 'Typing start indicator sent successfully' : 'Typing start indicator prepared (user offline)',
      data: {
        action: 'start',
        userOnline,
        socketId: userOnline ? socketId : null
      },
    });
  } catch (error) {
    console.error('Test typing start error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during typing start test',
    });
  }
});

// @route   POST /api/matches/test/typing/stop
// @desc    Stop typing indicator
// @access  Public (no auth required for testing)
router.post('/test/typing/stop', validateInput(typingIndicatorSchema), async (req, res) => {
  try {
    const { userId, matchId, receiverId } = req.body;

    // Validate that users exist
    const [user, receiver] = await Promise.all([
      User.findById(userId),
      User.findById(receiverId)
    ]);

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'User not found',
      });
    }

    if (!receiver) {
      return res.status(400).json({
        success: false,
        message: 'Receiver not found',
      });
    }

    // Validate that match exists
    const match = await Match.findById(matchId);
    if (!match) {
      return res.status(400).json({
        success: false,
        message: 'Match not found',
      });
    }

    // Validate that users are part of the match
    if (!(match.senderId.toString() === userId || match.receiverId.toString() === userId) ||
      !(match.senderId.toString() === receiverId || match.receiverId.toString() === receiverId)) {
      return res.status(400).json({
        success: false,
        message: 'Users are not part of this match',
      });
    }

    // Get socket manager and check if receiver is online
    const socketManager = req.app.get('socketManager');
    let userOnline = false;
    let socketId = null;

    if (socketManager && socketManager.connectedUsers) {
      socketId = socketManager.connectedUsers.get(receiverId);
      userOnline = !!socketId;

      if (userOnline && socketManager.io) {
        socketManager.io.to(socketId).emit('typing_stop', {
          userId: userId,
          matchId: matchId,
          receiverId: receiverId,
          isTyping: false
        });


      }
    }

    res.json({
      success: true,
      message: userOnline ? 'Typing stop indicator sent successfully' : 'Typing stop indicator prepared (user offline)',
      data: {
        action: 'stop',
        userOnline,
        socketId: userOnline ? socketId : null
      },
    });
  } catch (error) {
    console.error('Test typing stop error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during typing stop test',
    });
  }
});

module.exports = router;

/**
 * @swagger
 * /api/matches/other/sendMatchRequest:
 *   post:
 *     summary: Send a match request from a random bot user to target user (no auth required)
 *     tags: [Matches]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - targetUserId
 *             properties:
 *               targetUserId:
 *                 type: string
 *                 pattern: '^[0-9a-fA-F]{24}$'
 *                 description: Target user ID (24-character hex string)
 *     responses:
 *       200:
 *         description: Match request sent successfully
 *       400:
 *         description: Bad request
 *       404:
 *         description: Target user not found
 *       500:
 *         description: Server error
 */

// @route   POST /api/matches/other/sendMatchRequest
// @desc    Send a match request from a random bot user to target user
// @access  Public (no auth required)
router.post('/other/sendMatchRequest', validateInput(endRequestSchema), async (req, res) => {
  try {
    const { targetUserId } = req.body;

    // Get target user
    const targetUser = await User.findById(targetUserId);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'Target user not found',
      });
    }

    // Get random bot user (excluding blocked ones)
    let botUser;
    try {
      botUser = await getRandomBotUser(targetUserId);
    } catch (error) {
      // If no available bot users found, try without exclusion as fallback

      try {
        botUser = await getRandomBotUser();

        // Check if this fallback bot is blocked
        if (targetUser.blockedUsers.includes(botUser._id)) {
          return res.status(400).json({
            success: false,
            message: 'No available bot users found',
          });
        }
      } catch (fallbackError) {
        return res.status(500).json({
          success: false,
          message: 'No bot users available',
        });
      }
    }

    // Check for existing match
    let match = await Match.findOne({
      $or: [
        { senderId: botUser._id, receiverId: targetUserId },
        { senderId: targetUserId, receiverId: botUser._id },
      ],
    });

    if (match) {
      return res.status(400).json({
        success: false,
        message: 'Match already exists between bot and target user',
      });
    }

    // Create new match request from bot to target user
    match = new Match({
      senderId: botUser._id,
      receiverId: targetUserId,
      interactions: {
        sender: {
          liked: true,
          likedAt: new Date(),
        },
        receiver: {
          liked: false,
        },
      },
      status: 'pending',
      isMatched: false,
    });

    // Calculate distance if both users have location
    if (botUser.location && targetUser.location &&
      botUser.location.lat && botUser.location.long &&
      targetUser.location.lat && targetUser.location.long) {
      try {
        match.distance = calculateDistance(
          { latitude: botUser.location.lat, longitude: botUser.location.long },
          { latitude: targetUser.location.lat, longitude: targetUser.location.long }
        );
      } catch (error) {
        console.log('Distance calculation skipped for bot match:', error.message);
        // Distance calculation is optional for bot matches
      }
    }

    // Find common interests
    if (botUser.interests && targetUser.interests) {
      match.commonInterests = botUser.interests.filter(
        interest => targetUser.interests.includes(interest)
      );
    }

    await match.save();

    // Create like notification for target user
    await Notification.createLikeNotification(targetUserId, botUser, match._id);



    await Promise.all([
      botUser.save({ validateBeforeSave: false }),
      targetUser.save({ validateBeforeSave: false }),
    ]);

    // Emit socket notification to target user
    const socketManager = req.app.get('socketManager');
    if (socketManager) {


      // Emit new match notification with full match object
      const fullMatchData = {
        _id: match._id,
        id: match._id.toString(),
        senderId: match.senderId,
        receiverId: match.receiverId,
        sender: botUser,
        receiver: targetUser,
        isMatched: match.isMatched,
        status: match.status,
        createdAt: match.createdAt,
        updatedAt: match.updatedAt,
        matchedAt: match.matchedAt,
        chatLifetime: match.chatLifetime,
        isActive: match.isActive,
        distance: match.distance,
        commonInterests: match.commonInterests
      };

      socketManager.emitNewMatch(fullMatchData, targetUserId);
    }

    res.json({
      success: true,
      message: 'Match request sent from bot user successfully',
      data: {
        match: {
          id: match._id,
          botUser: {
            id: botUser._id,
            name: botUser.name,
            profileImage: botUser.profileImage,
          },
          isMatched: match.isMatched,
          status: match.status,
        },
      },
    });
  } catch (error) {
    console.error('Bot match request error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during bot match request',
    });
  }
});

/**
 * @swagger
 * /api/matches/other/createDirectChat:
 *   post:
 *     summary: Create a direct chat from a random bot user to target user (no auth required)
 *     tags: [Matches]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - targetUserId
 *             properties:
 *               targetUserId:
 *                 type: string
 *                 pattern: '^[0-9a-fA-F]{24}$'
 *                 description: Target user ID (24-character hex string)
 *     responses:
 *       200:
 *         description: Direct chat created successfully
 *       400:
 *         description: Bad request
 *       404:
 *         description: Target user not found
 *       500:
 *         description: Server error
 */

// @route   POST /api/matches/other/createDirectChat
// @desc    Create a direct chat from a random bot user to target user
// @access  Public (no auth required)
router.post('/other/createDirectChat', validateInput(createRequestSchema), async (req, res) => {
  try {
    const { targetUserId } = req.body;

    // Get target user
    const targetUser = await User.findById(targetUserId);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'Target user not found',
      });
    }
    // Get random bot user (excluding blocked ones)
    let botUser;
    const preferredLocale =
      (targetUser.ipInfo && targetUser.ipInfo.countryLocale)
        ? targetUser.ipInfo.countryLocale
        : (targetUser.deviceLocale || 'en');
    try {
      botUser = await getRandomBotUser(targetUserId, preferredLocale);
    } catch (error) {
      // If no available bot users found, try without exclusion as fallback

      try {
        botUser = await getRandomBotUser(null, 'en');

        // Check if this fallback bot is blocked
        if (targetUser.blockedUsers.includes(botUser._id)) {
          return res.status(400).json({
            success: false,
            message: 'No available bot users found',
          });
        }
      } catch (fallbackError) {
        return res.status(500).json({
          success: false,
          message: 'No bot users available',
        });
      }
    }

    // Check for existing match
    let match = await Match.findOne({
      $or: [
        { senderId: botUser._id, receiverId: targetUserId },
        { senderId: targetUserId, receiverId: botUser._id },
      ],
    });

    if (match && match.isMatched) {
      return res.status(400).json({
        success: false,
        message: 'Chat already exists between bot and target user',
      });
    }

    // Create or update match with direct chat access
    if (match) {
      // Update existing match to be matched directly
      match.isMatched = true;
      match.matchedAt = new Date();
      match.status = 'matched';
      match.chatLifetime = new Date(Date.now() + CHAT_LIFETIME_MS); // 6 hours
      match.chatStartedAt = new Date();

      // Set both sides as liked for direct chat
      match.interactions.sender.liked = true;
      match.interactions.receiver.liked = true;
      match.interactions.sender.likedAt = new Date();
      match.interactions.receiver.likedAt = new Date();
    } else {
      // Create new match with direct chat access
      match = new Match({
        senderId: botUser._id,
        receiverId: targetUserId,
        interactions: {
          sender: {
            liked: true,
            likedAt: new Date(),
          },
          receiver: {
            liked: true,
            likedAt: new Date(),
          },
        },
        status: 'matched',
        isMatched: true,
        matchedAt: new Date(),
        chatLifetime: new Date(Date.now() + CHAT_LIFETIME_MS), // 6 hours
        chatStartedAt: new Date(),
        isActive: true,
      });
    }

    // Calculate distance if both users have location
    if (botUser.location && targetUser.location &&
      botUser.location.lat && botUser.location.long &&
      targetUser.location.lat && targetUser.location.long) {
      try {
        match.distance = calculateDistance(
          { latitude: botUser.location.lat, longitude: botUser.location.long },
          { latitude: targetUser.location.lat, longitude: targetUser.location.long }
        );
      } catch (error) {
        console.log('Distance calculation skipped for bot direct chat:', error.message);
        // Distance calculation is optional for bot matches
      }
    }

    // Find common interests
    if (botUser.interests && targetUser.interests) {
      match.commonInterests = botUser.interests.filter(
        interest => targetUser.interests.includes(interest)
      );
    }

    await match.save();

    // Create match notifications for target user (direct chat created by bot)
    await Notification.createMatchNotification(targetUserId, botUser, match._id);

    // Update bot user's lastSeen to current time
    botUser.lastSeen = new Date();

    // Decrease target user's boost count
    if (targetUser.boosts > 0) {
      targetUser.boosts -= 1;

    }

    await Promise.all([
      botUser.save({ validateBeforeSave: false }),
      targetUser.save({ validateBeforeSave: false }),
    ]);

    // Emit socket notification to target user
    const socketManager = req.app.get('socketManager');
    if (socketManager) {
      socketManager.emitBotDirectChat(targetUserId, botUser, match);

      // Also emit general new match notification with full match object
      const fullMatchData = {
        _id: match._id,
        id: match._id.toString(),
        senderId: match.senderId,
        receiverId: match.receiverId,
        sender: botUser,
        receiver: targetUser,
        isMatched: match.isMatched,
        status: match.status,
        createdAt: match.createdAt,
        updatedAt: match.updatedAt,
        matchedAt: match.matchedAt,
        chatLifetime: match.chatLifetime,
        chatStartedAt: match.chatStartedAt,
        isActive: match.isActive,
        distance: match.distance,
        commonInterests: match.commonInterests
      };

      socketManager.emitNewMatch(fullMatchData, targetUserId);
    }

    res.json({
      success: true,
      message: 'Direct chat created by bot user successfully',
      data: {
        match: {
          id: match._id,
          botUser: botUser,
          isMatched: match.isMatched,
          matchedAt: match.matchedAt,
          status: match.status,
        },
      },
    });
  } catch (error) {
    console.error('Bot direct chat error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during bot direct chat creation',
    });
  }
});
