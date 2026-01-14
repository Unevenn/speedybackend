const express = require('express');
const Message = require('../models/Message');
const Match = require('../models/Match');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { auth } = require('../middleware/auth');
const { validateInput } = require('../middleware/validation');
const { upload, chatUpload } = require('../middleware/upload');
const { rateLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// Rate limiting for chat endpoints
const chatLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200, // 200 requests per window
});

// Stricter rate limiting for sending messages
const messageLimiter = rateLimiter({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // 30 messages per minute
});

/**
 * @swagger
 * components:
 *   schemas:
 *     SendMessageRequest:
 *       type: object
 *       required:
 *         - matchId
 *         - content
 *       properties:
 *         matchId:
 *           type: string
 *           example: "60d5ecb74b24a1234567890a"
 *         content:
 *           type: string
 *           minLength: 1
 *           maxLength: 1000
 *           example: "Hello! How are you?"
 *         messageType:
 *           type: string
 *           default: text
 *           example: "text"
 *         replyTo:
 *           type: string
 *           example: "60d5ecb74b24a1234567890b"
 *     
 *     MessageResponse:
 *       type: object
 *       properties:
 *         success:
 *           type: boolean
 *           example: true
 *         message:
 *           type: string
 *           example: "Message sent successfully"
 *         data:
 *           type: object
 *           properties:
 *             message:
 *               $ref: '#/components/schemas/Message'
 */

/**
 * @swagger
 * /api/chat/send:
 *   post:
 *     summary: Send a message
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/SendMessageRequest'
 *     responses:
 *       201:
 *         description: Message sent successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/MessageResponse'
 *       400:
 *         description: Bad request - Chat expired, blocked user, or invalid reply
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Access denied - Not part of this match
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

// @route   POST /api/chat/send
// @desc    Send a message
// @access  Private
router.post('/send', auth, messageLimiter, validateInput('message'), async (req, res) => {
  try {
    const { matchId, content, messageType = 'text', replyTo } = req.body;
    const senderId = req.user.id;

    // Verify match exists and user is part of it
    const match = await Match.findById(matchId);
    if (!match) {
      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }

    if (match.senderId.toString() !== senderId && match.receiverId.toString() !== senderId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    // Check if match is active and not expired
    if (!match.isActive || match.isChatExpired) {
      return res.status(400).json({
        success: false,
        message: 'Chat has expired or is inactive',
      });
    }

    // Determine receiver
    const receiverId = match.senderId.toString() === senderId ?
      match.receiverId : match.senderId;

    // Check if users are blocked
    const [sender, receiver] = await Promise.all([
      User.findById(senderId),
      User.findById(receiverId),
    ]);

    // Check User model blocked lists
    if (sender.blockedUsers.includes(receiverId) ||
      receiver.blockedUsers.includes(senderId)) {
      return res.status(400).json({
        success: false,
        message: 'Cannot send message to blocked user',
      });
    }

    // Check Match model blocks list
    const isBlocked = match.blocks && match.blocks.some(block =>
      (block.blockedBy.toString() === senderId && block.blockedUser.toString() === receiverId) ||
      (block.blockedBy.toString() === receiverId && block.blockedUser.toString() === senderId)
    );

    if (isBlocked) {
      return res.status(400).json({
        success: false,
        message: 'Cannot send message to blocked user',
      });
    }

    // Validate reply message if provided
    if (replyTo) {
      const replyMessage = await Message.findById(replyTo);
      if (!replyMessage || replyMessage.matchId.toString() !== matchId) {
        return res.status(400).json({
          success: false,
          message: 'Invalid reply message',
        });
      }
    }

    // Create message
    const message = new Message({
      matchId,
      senderId,
      receiverId,
      content: content.trim(),
      messageType,
      replyTo: replyTo || undefined,
    });

    await message.save();

    // Update match with new message
    const unreadField = match.senderId.toString() === senderId ?
      'unreadCount.receiver' : 'unreadCount.sender';
    const currentUnread = match.senderId.toString() === senderId ?
      (match.unreadCount?.receiver || 0) : (match.unreadCount?.sender || 0);

    await Match.findByIdAndUpdate(matchId, {
      lastMessage: {
        content: message.content,
        senderId: message.senderId,
        sentAt: message.createdAt
      },
      lastMessageAt: message.createdAt,
      [unreadField]: currentUnread + 1
    });

    // Create notification for receiver
    if (receiver && receiver.preferences && receiver.preferences.pushNotifications) {
      await Notification.createMessageNotification(receiverId, sender, message);
    }

    // Send push notification using notification middleware
    if (req.sendNotification) {
      try {
        await req.sendNotification.newMessage(
          senderId,
          receiverId,
          message.content,
          matchId
        );
      } catch (notificationError) {
        console.error('Push notification error:', notificationError);
        // Don't fail the message send if notification fails
      }
    }

    // Populate message for response
    const populatedMessage = await Message.findById(message._id)
      .populate('senderId', 'name profileImages')
      .populate('receiverId', 'name profileImages')
      .populate('replyTo', 'content senderId createdAt');

    // Emit real-time event (if using Socket.IO)
    if (req.io) {
      req.io.to(`user_${receiverId}`).emit('new_message', {
        message: populatedMessage,
        matchId,
        senderId,
      });
    }

    res.status(201).json({
      success: true,
      message: 'Message sent successfully',
      data: { message: populatedMessage },
    });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while sending message',
    });
  }
});

// @route   POST /api/chat/send-media
// @desc    Send a media message
// @access  Private
router.post('/send-media', auth, chatUpload.single('media'), async (req, res) => {
  try {
    const { matchId, messageType = 'image' } = req.body;
    const senderId = req.user.id;

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No media file provided',
      });
    }

    // Verify match
    const match = await Match.findById(matchId);
    if (!match) {
      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }

    if (match.senderId.toString() !== senderId && match.receiverId.toString() !== senderId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    if (!match.isActive || match.isChatExpired) {
      return res.status(400).json({
        success: false,
        message: 'Chat has expired or is inactive',
      });
    }

    const receiverId = match.senderId.toString() === senderId ?
      match.receiverId : match.senderId;

    // Create message with media attachment
    const message = new Message({
      matchId,
      senderId,
      receiverId,
      content: messageType === 'image' ? '📷 Photo' : '📎 Media',
      messageType,
      attachments: [{
        type: messageType,
        url: req.file.path,
        filename: req.file.originalname,
        size: req.file.size,
        mimeType: req.file.mimetype,
      }],
    });

    await message.save();

    // Update match with new message
    const unreadField = match.senderId.toString() === senderId ?
      'unreadCount.receiver' : 'unreadCount.sender';
    const currentUnread = match.senderId.toString() === senderId ?
      (match.unreadCount?.receiver || 0) : (match.unreadCount?.sender || 0);

    await Match.findByIdAndUpdate(matchId, {
      lastMessage: {
        content: message.content,
        senderId: message.senderId,
        sentAt: message.createdAt
      },
      lastMessageAt: message.createdAt,
      [unreadField]: currentUnread + 1
    });

    // Create notification
    const [sender, receiver] = await Promise.all([
      User.findById(senderId),
      User.findById(receiverId),
    ]);

    if (receiver && receiver.preferences && receiver.preferences.pushNotifications) {
      await Notification.createMessageNotification(receiverId, sender, message);
    }

    // Populate message for response
    const populatedMessage = await Message.findById(message._id)
      .populate('senderId', 'name profileImages')
      .populate('receiverId', 'name profileImages');

    // Emit real-time event
    if (req.io) {
      req.io.to(`user_${receiverId}`).emit('new_message', {
        message: populatedMessage,
        matchId,
        senderId,
      });
    }

    res.status(201).json({
      success: true,
      message: 'Media message sent successfully',
      data: { message: populatedMessage },
    });
  } catch (error) {
    console.error('Send media message error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while sending media message',
    });
  }
});

/**
 * @swagger
 * /api/chat/{matchId}/messages:
 *   get:
 *     summary: Get messages for a match
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *         description: Match ID
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *         description: Number of messages to return
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *         description: Page number
 *       - in: query
 *         name: before
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Get messages before this timestamp
 *     responses:
 *       200:
 *         description: Messages retrieved successfully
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
 *                     messages:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/MessageResponse'
 *                     total:
 *                       type: integer
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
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

// @route   GET /api/chat/:matchId/messages
// @desc    Get messages for a match
// @access  Private
router.get('/:matchId/messages', auth, chatLimiter, async (req, res) => {
  try {
    const { matchId } = req.params;
    const { limit = 50, page = 1, before } = req.query;

    // Verify match and user access
    const match = await Match.findById(matchId);
    if (!match) {
      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }

    if (match.senderId.toString() !== req.user.id &&
      match.receiverId.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    // Check if users are blocked
    const otherUserId = match.senderId.toString() === req.user.id ?
      match.receiverId.toString() : match.senderId.toString();

    const [currentUser, otherUser] = await Promise.all([
      User.findById(req.user.id),
      User.findById(otherUserId),
    ]);

    // Check User model blocked lists
    if (currentUser.blockedUsers.includes(otherUserId) ||
      otherUser.blockedUsers.includes(req.user.id)) {
      return res.status(400).json({
        success: false,
        message: 'Cannot access messages from blocked user',
      });
    }

    // Check Match model blocks list
    const isBlocked = match.blocks && match.blocks.some(block =>
      (block.blockedBy.toString() === req.user.id && block.blockedUser.toString() === otherUserId) ||
      (block.blockedBy.toString() === otherUserId && block.blockedUser.toString() === req.user.id)
    );

    if (isBlocked) {
      return res.status(400).json({
        success: false,
        message: 'Cannot access messages from blocked user',
      });
    }

    // Build query
    let query = { matchId, isDeleted: false };
    if (before) {
      query.createdAt = { $lt: new Date(before) };
    }

    // Get messages
    const messages = await Message.find(query)
      .populate('senderId', 'name profileImages')
      .populate('receiverId', 'name profileImages')
      .populate('replyTo', 'content senderId createdAt')
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    // Mark messages as read for current user
    await Message.markAllAsReadForUser(matchId, req.user.id);

    // Update match unread count
    const updateField = match.senderId.toString() === req.user.id ?
      'unreadCount.sender' : 'unreadCount.receiver';
    await Match.findByIdAndUpdate(matchId, { [updateField]: 0 });

    res.json({
      success: true,
      data: {
        messages: messages.reverse(), // Return in chronological order
        total: messages.length,
        page: parseInt(page),
        limit: parseInt(limit),
      },
    });
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching messages',
    });
  }
});

// @route   PUT /api/chat/:matchId/read
// @desc    Mark messages as read
// @access  Private
router.put('/:matchId/read', auth, async (req, res) => {
  try {
    const { matchId } = req.params;

    // Verify match access
    const match = await Match.findById(matchId);
    if (!match) {
      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }

    if (match.senderId.toString() !== req.user.id &&
      match.receiverId.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    // Mark messages as read
    await Message.markAllAsReadForUser(matchId, req.user.id);

    // Update match unread count
    const updateField = match.senderId.toString() === req.user.id ?
      'unreadCount.sender' : 'unreadCount.receiver';
    await Match.findByIdAndUpdate(matchId, { [updateField]: 0 });

    res.json({
      success: true,
      message: 'Messages marked as read',
    });
  } catch (error) {
    console.error('Mark as read error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while marking messages as read',
    });
  }
});

// @route   PUT /api/chat/:matchId/typing
// @desc    Set typing status
// @access  Private
router.put('/:matchId/typing', auth, async (req, res) => {
  try {
    const { matchId } = req.params;
    const { isTyping = false } = req.body;

    // Verify match access
    const match = await Match.findById(matchId);
    if (!match) {
      return res.status(404).json({
        success: false,
        message: 'Match not found',
      });
    }

    if (match.senderId.toString() !== req.user.id &&
      match.receiverId.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    // Emit real-time typing event
    const otherUserId = match.senderId.toString() === req.user.id ?
      match.receiverId : match.senderId;

    if (req.io) {
      req.io.to(`user_${otherUserId}`).emit('typing_status', {
        matchId,
        userId: req.user.id,
        isTyping,
      });
    }

    res.json({
      success: true,
      message: 'Typing status updated',
    });
  } catch (error) {
    console.error('Update typing status error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while updating typing status',
    });
  }
});

// @route   POST /api/chat/:messageId/react
// @desc    Add reaction to message
// @access  Private
router.post('/:messageId/react', auth, async (req, res) => {
  try {
    const { messageId } = req.params;
    const { emoji } = req.body;

    if (!emoji) {
      return res.status(400).json({
        success: false,
        message: 'Emoji is required',
      });
    }

    const message = await Message.findById(messageId);
    if (!message) {
      return res.status(404).json({
        success: false,
        message: 'Message not found',
      });
    }

    // Verify user is part of the match
    if (message.senderId.toString() !== req.user.id &&
      message.receiverId.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    await message.addReaction(req.user.id, emoji);

    // Emit real-time reaction event
    const otherUserId = message.senderId.toString() === req.user.id ?
      message.receiverId : message.senderId;

    if (req.io) {
      req.io.to(`user_${otherUserId}`).emit('message_reaction', {
        messageId,
        userId: req.user.id,
        emoji,
        action: 'add',
      });
    }

    res.json({
      success: true,
      message: 'Reaction added successfully',
    });
  } catch (error) {
    console.error('Add reaction error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while adding reaction',
    });
  }
});

// @route   DELETE /api/chat/:messageId/react
// @desc    Remove reaction from message
// @access  Private
router.delete('/:messageId/react', auth, async (req, res) => {
  try {
    const { messageId } = req.params;

    const message = await Message.findById(messageId);
    if (!message) {
      return res.status(404).json({
        success: false,
        message: 'Message not found',
      });
    }

    // Verify user is part of the match
    if (message.senderId.toString() !== req.user.id &&
      message.receiverId.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    await message.removeReaction(req.user.id);

    // Emit real-time reaction event
    const otherUserId = message.senderId.toString() === req.user.id ?
      message.receiverId : message.senderId;

    if (req.io) {
      req.io.to(`user_${otherUserId}`).emit('message_reaction', {
        messageId,
        userId: req.user.id,
        action: 'remove',
      });
    }

    res.json({
      success: true,
      message: 'Reaction removed successfully',
    });
  } catch (error) {
    console.error('Remove reaction error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while removing reaction',
    });
  }
});

// @route   DELETE /api/chat/:messageId
// @desc    Delete a message
// @access  Private
router.delete('/:messageId', auth, async (req, res) => {
  try {
    const { messageId } = req.params;

    const message = await Message.findById(messageId);
    if (!message) {
      return res.status(404).json({
        success: false,
        message: 'Message not found',
      });
    }

    // Only sender can delete their own messages
    if (message.senderId.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Can only delete your own messages',
      });
    }

    await message.softDelete(req.user.id);

    // Emit real-time delete event
    if (req.io) {
      req.io.to(`user_${message.receiverId}`).emit('message_deleted', {
        messageId,
        matchId: message.matchId,
      });
    }

    res.json({
      success: true,
      message: 'Message deleted successfully',
    });
  } catch (error) {
    console.error('Delete message error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while deleting message',
    });
  }
});

/**
 * @swagger
 * /api/chat/unread-count:
 *   get:
 *     summary: Get total unread message count
 *     tags: [Chat]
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
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     unreadCount:
 *                       type: integer
 *                       example: 5
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */

/**
 * @swagger
 * /api/chat/messages/{matchId}:
 *   get:
 *     summary: Get messages for a specific match
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *         description: The match ID
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *         description: Page number for pagination
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *         description: Number of messages per page
 *     responses:
 *       200:
 *         description: Messages retrieved successfully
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
 *                     messages:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/Message'
 *                     page:
 *                       type: integer
 *                       example: 1
 *                     hasMore:
 *                       type: boolean
 *                       example: true
 *       403:
 *         description: Access denied - Not part of this match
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

// @route   GET /api/chat/messages/:matchId
// @desc    Get messages for a specific match
// @access  Private
router.get('/messages/:matchId', auth, chatLimiter, async (req, res) => {
  try {
    const { matchId } = req.params;
    const { page = 1, limit = 20 } = req.query;
    const userId = req.user.id;

    // // Verify match exists and user is part of it
    // const match = await Match.findById(matchId);
    // if (!match) {
    //   return res.status(404).json({
    //     success: false,
    //     message: 'Match not found',
    //   });
    // }

    // if (match.senderId.toString() !== userId && match.receiverId.toString() !== userId) {
    //   return res.status(403).json({
    //     success: false,
    //     message: 'Access denied - Not part of this match',
    //   });
    // }

    // Calculate pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Get messages with pagination
    const messages = await Message.find({ matchId: matchId })
      .sort({ createdAt: -1 }) // Latest first for pagination
      .skip(skip)
      .limit(parseInt(limit));

    res.json({
      success: true,
      data: {
        messages,
        page: parseInt(page),
        hasMore: messages.length === parseInt(limit),
      },
    });
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching messages',
    });
  }
});

// @route   GET /api/chat/unread-count
// @desc    Get total unread message count
// @access  Private
router.get('/unread-count', auth, async (req, res) => {
  try {
    const unreadCount = await Message.getTotalUnreadCountForUser(req.user.id);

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

module.exports = router;