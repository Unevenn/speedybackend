const express = require('express');
const Notification = require('../models/Notification');
const User = require('../models/User');
const { auth } = require('../middleware/auth');
const { validateInput, customValidators, Joi } = require('../middleware/validation');
const { rateLimiter } = require('../middleware/rateLimiter');
const { sendWelcomeNotification, sendNewMessageNotification, sendNewMatchNotification, sendLikeNotification } = require('../middleware/sendNotification');

const router = express.Router();

// Rate limiting for notification endpoints
const notificationLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // 100 requests per window
});

/**
 * @swagger
 * /api/notifications:
 *   get:
 *     summary: Get user's notifications
 *     tags: [Notifications]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *         description: Number of notifications to return
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *         description: Page number
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *           enum: [message, match, like, system]
 *         description: Filter by notification type
 *       - in: query
 *         name: isRead
 *         schema:
 *           type: boolean
 *         description: Filter by read status
 *       - in: query
 *         name: priority
 *         schema:
 *           type: string
 *           enum: [low, normal, high, urgent]
 *         description: Filter by priority
 *     responses:
 *       200:
 *         description: Notifications retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: object
 *                   properties:
 *                     notifications:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/Notification'
 *                     total:
 *                       type: integer
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *                     hasMore:
 *                       type: boolean
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
router.get('/', auth, notificationLimiter, async (req, res) => {
  try {
    const {
      limit = 20,
      page = 1,
      type,
      isRead,
      priority
    } = req.query;

    // Build filter
    const filter = { userId: req.user.id };
    if (type) filter.type = type;
    if (isRead !== undefined) filter.isRead = isRead === 'true';
    if (priority) filter.priority = priority;

    const notifications = await Notification.findForUser(req.user.id, {
      filter,
      limit: parseInt(limit),
      page: parseInt(page),
    });

    // Get total count for pagination
    const total = await Notification.countDocuments(filter);

    res.json({
      success: true,
      data: {
        notifications,
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        hasMore: total > parseInt(page) * parseInt(limit),
      },
    });
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching notifications',
    });
  }
});

/**
 * @swagger
 * /api/notifications/unread-count:
 *   get:
 *     summary: Get unread notification count
 *     tags: [Notifications]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Unread count retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: object
 *                   properties:
 *                     unreadCount:
 *                       type: integer
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
router.get('/unread-count', auth, async (req, res) => {
  try {
    const unreadCount = await Notification.getUnreadCount(req.user.id);

    res.json({
      success: true,
      data: { unreadCount },
    });
  } catch (error) {
    console.error('Get unread count error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching unread count',
    });
  }
});

// @route   PUT/PATCH /api/notifications/:id/read
// @desc    Mark notification as read
// @access  Private
router.patch('/:id/read', auth, async (req, res) => {
  try {
    const notification = await Notification.findById(req.params.id);

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: 'Notification not found',
      });
    }

    // Verify ownership
    if (notification.userId.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    await notification.markAsRead();

    res.json({
      success: true,
      message: 'Notification marked as read',
      data: { notification },
    });
  } catch (error) {
    console.error('Mark notification as read error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while marking notification as read',
    });
  }
});

// @route   PATCH /api/notifications/mark-all-read
// @desc    Mark all notifications as read
// @access  Private
router.patch('/mark-all-read', auth, async (req, res) => {
  try {
    const result = await Notification.markAllAsRead(req.user.id);

    res.json({
      success: true,
      message: 'All notifications marked as read',
      data: { modifiedCount: result.modifiedCount },
    });
  } catch (error) {
    console.error('Mark all notifications as read error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while marking all notifications as read',
    });
  }
});

// @route   DELETE /api/notifications/:id
// @desc    Delete a notification
// @access  Private
router.delete('/:id', auth, async (req, res) => {
  try {
    const notification = await Notification.findById(req.params.id);

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: 'Notification not found',
      });
    }

    // Verify ownership
    if (notification.userId.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    await Notification.findByIdAndDelete(req.params.id);

    res.json({
      success: true,
      message: 'Notification deleted successfully',
    });
  } catch (error) {
    console.error('Delete notification error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while deleting notification',
    });
  }
});

// @route   DELETE /api/notifications
// @desc    Delete all notifications for user
// @access  Private
router.delete('/', auth, async (req, res) => {
  try {
    const result = await Notification.deleteMany({ userId: req.user.id });

    res.json({
      success: true,
      message: 'All notifications deleted successfully',
      data: { deletedCount: result.deletedCount },
    });
  } catch (error) {
    console.error('Delete all notifications error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while deleting notifications',
    });
  }
});

// @route   PUT /api/notifications/settings
// @desc    Update notification settings
// @access  Private
router.put('/settings', auth, validateInput({
  pushNotifications: { type: 'boolean', required: false },
  emailNotifications: { type: 'boolean', required: false },
  matchNotifications: { type: 'boolean', required: false },
  messageNotifications: { type: 'boolean', required: false },
  likeNotifications: { type: 'boolean', required: false },
  systemNotifications: { type: 'boolean', required: false },
  marketingNotifications: { type: 'boolean', required: false },
  quietHours: {
    type: 'object',
    required: false,
    properties: {
      enabled: { type: 'boolean' },
      startTime: { type: 'string' },
      endTime: { type: 'string' },
    },
  },
}), async (req, res) => {
  try {
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Update notification preferences
    const updates = {};
    const allowedFields = [
      'pushNotifications',
      'emailNotifications',
      'matchNotifications',
      'messageNotifications',
      'likeNotifications',
      'systemNotifications',
      'marketingNotifications',
      'quietHours',
    ];

    allowedFields.forEach(field => {
      if (req.body[field] !== undefined) {
        updates[`preferences.${field}`] = req.body[field];
      }
    });

    const updatedUser = await User.findByIdAndUpdate(
      req.user.id,
      { $set: updates },
      { new: true, runValidators: true }
    ).select('preferences');

    res.json({
      success: true,
      message: 'Notification settings updated successfully',
      data: { preferences: updatedUser.preferences },
    });
  } catch (error) {
    console.error('Update notification settings error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while updating notification settings',
    });
  }
});

// @route   GET /api/notifications/settings
// @desc    Get notification settings
// @access  Private
router.get('/settings', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('preferences');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    res.json({
      success: true,
      data: { preferences: user.preferences },
    });
  } catch (error) {
    console.error('Get notification settings error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching notification settings',
    });
  }
});

// @route   POST /api/notifications/test
// @desc    Send test notification (development only)
// @access  Private
router.post('/test', auth, async (req, res) => {
  try {
    // Only allow in development environment
    if (process.env.NODE_ENV === 'production') {
      return res.status(403).json({
        success: false,
        message: 'Test notifications not allowed in production',
      });
    }

    const { type = 'system', title, message } = req.body;

    const notification = new Notification({
      userId: req.user.id,
      title: title || 'Test Notification',
      message: message || 'This is a test notification',
      type,
      priority: 'normal',
    });

    await notification.save();

    // Emit real-time notification if Socket.IO is available
    if (req.io) {
      req.io.to(`user_${req.user.id}`).emit('new_notification', notification);
    }

    res.json({
      success: true,
      message: 'Test notification sent successfully',
      data: { notification },
    });
  } catch (error) {
    console.error('Send test notification error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while sending test notification',
    });
  }
});

// @route   GET /api/notifications/scheduled
// @desc    Get scheduled notifications (admin only)
// @access  Private
router.get('/scheduled', auth, async (req, res) => {
  try {
    // Check if user is admin
    const user = await User.findById(req.user.id);
    if (!user || user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Admin access required',
      });
    }

    const scheduledNotifications = await Notification.findScheduledNotifications();

    res.json({
      success: true,
      data: { notifications: scheduledNotifications },
    });
  } catch (error) {
    console.error('Get scheduled notifications error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching scheduled notifications',
    });
  }
});

// @route   POST /api/notifications/broadcast
// @desc    Send broadcast notification (admin only)
// @access  Private
router.post('/broadcast', auth, validateInput({
  title: { type: 'string', required: true, minLength: 1, maxLength: 100 },
  message: { type: 'string', required: true, minLength: 1, maxLength: 500 },
  type: {
    type: 'string',
    enum: ['system', 'announcement', 'maintenance', 'promotion'],
    required: false
  },
  priority: {
    type: 'string',
    enum: ['low', 'normal', 'high', 'urgent'],
    required: false
  },
  targetUsers: { type: 'array', required: false },
  scheduledFor: { type: 'string', required: false },
}), async (req, res) => {
  try {
    // Check if user is admin
    const user = await User.findById(req.user.id);
    if (!user || user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Admin access required',
      });
    }

    const {
      title,
      message,
      type = 'system',
      priority = 'normal',
      targetUsers,
      scheduledFor
    } = req.body;

    // Get target users
    let users;
    if (targetUsers && targetUsers.length > 0) {
      users = await User.find({ _id: { $in: targetUsers } }).select('_id');
    } else {
      // Send to all active users
      users = await User.find({
        isActive: true,
        'preferences.systemNotifications': true
      }).select('_id');
    }

    const notifications = users.map(targetUser => ({
      userId: targetUser._id,
      title,
      message,
      type,
      priority,
      scheduledFor: scheduledFor ? new Date(scheduledFor) : undefined,
      metadata: {
        isBroadcast: true,
        sentBy: req.user.id,
        sentAt: new Date(),
      },
    }));

    // Insert notifications
    const createdNotifications = await Notification.insertMany(notifications);

    // If not scheduled, emit real-time notifications
    if (!scheduledFor && req.io) {
      users.forEach(targetUser => {
        const notification = createdNotifications.find(
          n => n.userId.toString() === targetUser._id.toString()
        );
        req.io.to(`user_${targetUser._id}`).emit('new_notification', notification);
      });
    }

    res.json({
      success: true,
      message: `Broadcast notification ${scheduledFor ? 'scheduled' : 'sent'} successfully`,
      data: {
        notificationCount: createdNotifications.length,
        scheduledFor: scheduledFor || null,
      },
    });
  } catch (error) {
    console.error('Send broadcast notification error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while sending broadcast notification',
    });
  }
});

/**
 * @swagger
 * /api/notifications/welcome:
 *   post:
 *     summary: Send welcome notification to user
 *     tags: [Notifications]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - userId
 *             properties:
 *               userId:
 *                 type: string
 *                 description: ID of the user to send welcome notification
 *     responses:
 *       200:
 *         description: Welcome notification sent successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *       404:
 *         description: User not found
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
router.post('/welcome', validateInput({
  userId: customValidators.objectId.required()
}), async (req, res) => {
  try {
    const { userId } = req.body;
    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Send welcome notification
    await sendWelcomeNotification(user);

    res.json({
      success: true,
      message: 'Welcome notification sent successfully',
    });
  } catch (error) {
    console.error('Send welcome notification error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while sending welcome notification',
    });
  }
});

/**
 * @swagger
 * /api/notifications/test-message:
 *   post:
 *     summary: Send test message notification
 *     tags: [Notifications]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - senderId
 *               - receiverId
 *               - messageContent
 *               - chatId
 *             properties:
 *               senderId:
 *                 type: string
 *                 description: ID of the message sender
 *               receiverId:
 *                 type: string
 *                 description: ID of the message receiver
 *               messageContent:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 500
 *                 description: Content of the message
 *               chatId:
 *                 type: string
 *                 description: ID of the chat
 *     responses:
 *       200:
 *         description: Message notification sent successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 data:
 *                   type: object
 *       400:
 *         description: Invalid input
 *       404:
 *         description: Receiver not found
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
router.post('/test-message', validateInput({
  senderId: customValidators.objectId.required(),
  receiverId: customValidators.objectId.required(),
  messageContent: Joi.string().min(1).max(500).required(),
  chatId: customValidators.objectId.required()
}), async (req, res) => {
  try {
    const { senderId, receiverId, messageContent, chatId } = req.body;

    // Check if receiver exists
    const receiver = await User.findById(receiverId);
    if (!receiver) {
      return res.status(404).json({
        success: false,
        message: 'Receiver not found',
      });
    }

    // Send message notification
    const result = await sendNewMessageNotification(senderId, receiverId, messageContent, chatId);

    res.json({
      success: true,
      message: 'Message notification sent successfully',
      data: result,
    });
  } catch (error) {
    console.error('Send message notification error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while sending message notification',
    });
  }
});

/**
 * @swagger
 * /api/notifications/test-match:
 *   post:
 *     summary: Send test match notification
 *     tags: [Notifications]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - userId1
 *               - userId2
 *             properties:
 *               userId1:
 *                 type: string
 *                 description: ID of the first user in the match
 *               userId2:
 *                 type: string
 *                 description: ID of the second user in the match
 *     responses:
 *       200:
 *         description: Match notification sent successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 data:
 *                   type: object
 *       400:
 *         description: Invalid input
 *       404:
 *         description: User not found
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
router.post('/test-match', validateInput({
  userId1: customValidators.objectId.required(),
  userId2: customValidators.objectId.required()
}), async (req, res) => {
  try {
    const { userId1, userId2 } = req.body;

    // Check if both users exist
    const user1 = await User.findById(userId1);
    const user2 = await User.findById(userId2);

    if (!user1 || !user2) {
      return res.status(404).json({
        success: false,
        message: 'One or both users not found',
      });
    }

    // Send match notification
    const result = await sendNewMatchNotification(userId1, userId2);

    res.json({
      success: true,
      message: 'Match notification sent successfully',
      data: result,
    });
  } catch (error) {
    console.error('Send match notification error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while sending match notification',
    });
  }
});

/**
 * @swagger
 * /api/notifications/test-like:
 *   post:
 *     summary: Send test like notification
 *     tags: [Notifications]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - likerUserId
 *               - likedUserId
 *             properties:
 *               likerUserId:
 *                 type: string
 *                 description: ID of the user who sent the like
 *               likedUserId:
 *                 type: string
 *                 description: ID of the liked user
 *     responses:
 *       200:
 *         description: Like notification sent successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 data:
 *                   type: object
 *       400:
 *         description: Invalid input
 *       404:
 *         description: Liked user not found
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
router.post('/test-like', validateInput({
  likerUserId: customValidators.objectId.required(),
  likedUserId: customValidators.objectId.required()
}), async (req, res) => {
  try {
    const { likerUserId, likedUserId } = req.body;

    // Check if liked user exists
    const likedUser = await User.findById(likedUserId);
    if (!likedUser) {
      return res.status(404).json({
        success: false,
        message: 'Liked user not found',
      });
    }

    // Send like notification
    const result = await sendLikeNotification(likerUserId, likedUserId);

    res.json({
      success: true,
      message: 'Like notification sent successfully',
      data: result,
    });
  } catch (error) {
    console.error('Send like notification error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while sending like notification',
    });
  }
});

module.exports = router;