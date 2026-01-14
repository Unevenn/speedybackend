const express = require('express');
const { protectAdminRoute } = require('../../middleware/adminAuth');
const { asyncHandler } = require('../../utils/asyncHandler');
const Trigger = require('../../models/Trigger');
const triggerService = require('../../services/triggerService');
const SchedulerService = require('../../services/schedulerService');
const { body, validationResult } = require('express-validator');

const router = express.Router();

// Apply admin protection to all routes
router.use(protectAdminRoute);

// @route   GET /api/admin/triggers
// @desc    Get all triggers with pagination and filters
// @access  Private (Admin only)
router.get('/', asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 20;
  const skip = (page - 1) * limit;

  // Build query based on filters
  const query = {};
  
  if (req.query.status) {
    query.status = req.query.status;
  }
  
  if (req.query.type) {
    query.type = req.query.type;
  }
  
  if (req.query.userId) {
    query.userId = req.query.userId;
  }

  // Date range filter
  if (req.query.startDate || req.query.endDate) {
    query.scheduledAt = {};
    if (req.query.startDate) {
      query.scheduledAt.$gte = new Date(req.query.startDate);
    }
    if (req.query.endDate) {
      query.scheduledAt.$lte = new Date(req.query.endDate);
    }
  }

  // Execute query with pagination
  const [triggers, total] = await Promise.all([
    Trigger.find(query)
      .populate('userId', 'name email')
      .sort({ scheduledAt: -1 })
      .skip(skip)
      .limit(limit),
    Trigger.countDocuments(query)
  ]);

  res.json({
    success: true,
    data: {
      triggers,
      pagination: {
        total,
        page,
        pages: Math.ceil(total / limit),
        limit
      }
    }
  });
}));

// @route   GET /api/admin/triggers/stats
// @desc    Get trigger statistics
// @access  Private (Admin only)
router.get('/stats', asyncHandler(async (req, res) => {
  const now = new Date();
  
  // Date ranges
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  
  const thisWeekStart = new Date(today);
  thisWeekStart.setDate(today.getDate() - today.getDay());
  
  const lastWeekStart = new Date(thisWeekStart);
  lastWeekStart.setDate(thisWeekStart.getDate() - 7);
  
  const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);

  // Basic counts
  const [totalTriggers, pendingTriggers, completedTriggers, failedTriggers, processingTriggers] = await Promise.all([
    Trigger.countDocuments(),
    Trigger.countDocuments({ status: 'pending' }),
    Trigger.countDocuments({ status: 'completed' }),
    Trigger.countDocuments({ status: 'failed' }),
    Trigger.countDocuments({ status: 'processing' })
  ]);

  // Daily stats
  const [todayTotal, todayCompleted, todayFailed, yesterdayTotal, yesterdayCompleted, yesterdayFailed] = await Promise.all([
    Trigger.countDocuments({ createdAt: { $gte: today } }),
    Trigger.countDocuments({ status: 'completed', executedAt: { $gte: today } }),
    Trigger.countDocuments({ status: 'failed', executedAt: { $gte: today } }),
    Trigger.countDocuments({ createdAt: { $gte: yesterday, $lt: today } }),
    Trigger.countDocuments({ status: 'completed', executedAt: { $gte: yesterday, $lt: today } }),
    Trigger.countDocuments({ status: 'failed', executedAt: { $gte: yesterday, $lt: today } })
  ]);

  // Weekly stats
  const [thisWeekTotal, thisWeekCompleted, thisWeekFailed, lastWeekTotal, lastWeekCompleted, lastWeekFailed] = await Promise.all([
    Trigger.countDocuments({ createdAt: { $gte: thisWeekStart } }),
    Trigger.countDocuments({ status: 'completed', executedAt: { $gte: thisWeekStart } }),
    Trigger.countDocuments({ status: 'failed', executedAt: { $gte: thisWeekStart } }),
    Trigger.countDocuments({ createdAt: { $gte: lastWeekStart, $lt: thisWeekStart } }),
    Trigger.countDocuments({ status: 'completed', executedAt: { $gte: lastWeekStart, $lt: thisWeekStart } }),
    Trigger.countDocuments({ status: 'failed', executedAt: { $gte: lastWeekStart, $lt: thisWeekStart } })
  ]);

  // Monthly stats
  const [thisMonthTotal, thisMonthCompleted, thisMonthFailed, lastMonthTotal, lastMonthCompleted, lastMonthFailed] = await Promise.all([
    Trigger.countDocuments({ createdAt: { $gte: thisMonthStart } }),
    Trigger.countDocuments({ status: 'completed', executedAt: { $gte: thisMonthStart } }),
    Trigger.countDocuments({ status: 'failed', executedAt: { $gte: thisMonthStart } }),
    Trigger.countDocuments({ createdAt: { $gte: lastMonthStart, $lte: lastMonthEnd } }),
    Trigger.countDocuments({ status: 'completed', executedAt: { $gte: lastMonthStart, $lte: lastMonthEnd } }),
    Trigger.countDocuments({ status: 'failed', executedAt: { $gte: lastMonthStart, $lte: lastMonthEnd } })
  ]);

  // Get trigger types distribution
  const triggerTypes = await Trigger.aggregate([
    {
      $group: {
        _id: '$type',
        count: { $sum: 1 },
        completed: {
          $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] }
        },
        failed: {
          $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] }
        },
        pending: {
          $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] }
        }
      }
    },
    {
      $sort: { count: -1 }
    }
  ]);

  // Success rate calculation
  const totalExecuted = completedTriggers + failedTriggers;
  const successRate = totalExecuted > 0 ? ((completedTriggers / totalExecuted) * 100).toFixed(2) : 0;

  // Daily success rate
  const todayExecuted = todayCompleted + todayFailed;
  const todaySuccessRate = todayExecuted > 0 ? ((todayCompleted / todayExecuted) * 100).toFixed(2) : 0;

  // Get hourly distribution for today
  const hourlyStats = await Trigger.aggregate([
    {
      $match: {
        executedAt: { $gte: today }
      }
    },
    {
      $group: {
        _id: { $hour: '$executedAt' },
        completed: {
          $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] }
        },
        failed: {
          $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] }
        }
      }
    },
    {
      $sort: { '_id': 1 }
    }
  ]);

  // Get recent errors (last 10 failed triggers)
  const recentErrors = await Trigger.find({ 
    status: 'failed',
    lastError: { $exists: true, $ne: null }
  })
  .select('type lastError executedAt userId')
  .populate('userId', 'name email')
  .sort({ executedAt: -1 })
  .limit(10);

  res.json({
    success: true,
    data: {
      // Overall stats
      overview: {
        totalTriggers,
        pendingTriggers,
        completedTriggers,
        failedTriggers,
        processingTriggers,
        successRate: parseFloat(successRate)
      },
      
      // Daily comparison
      daily: {
        today: {
          total: todayTotal,
          completed: todayCompleted,
          failed: todayFailed,
          successRate: parseFloat(todaySuccessRate)
        },
        yesterday: {
          total: yesterdayTotal,
          completed: yesterdayCompleted,
          failed: yesterdayFailed,
          successRate: yesterdayTotal > 0 ? parseFloat(((yesterdayCompleted / (yesterdayCompleted + yesterdayFailed)) * 100).toFixed(2)) : 0
        }
      },
      
      // Weekly comparison
      weekly: {
        thisWeek: {
          total: thisWeekTotal,
          completed: thisWeekCompleted,
          failed: thisWeekFailed
        },
        lastWeek: {
          total: lastWeekTotal,
          completed: lastWeekCompleted,
          failed: lastWeekFailed
        }
      },
      
      // Monthly comparison
      monthly: {
        thisMonth: {
          total: thisMonthTotal,
          completed: thisMonthCompleted,
          failed: thisMonthFailed
        },
        lastMonth: {
          total: lastMonthTotal,
          completed: lastMonthCompleted,
          failed: lastMonthFailed
        }
      },
      
      // Type distribution
      triggerTypes,
      
      // Hourly distribution for today
      hourlyStats,
      
      // Recent errors
      recentErrors
    }
  });
}));

// @route   GET /api/admin/triggers/:id
// @desc    Get single trigger details
// @access  Private (Admin only)
router.get('/:id', asyncHandler(async (req, res) => {
  const trigger = await Trigger.findById(req.params.id)
    .populate('userId', 'name email profileImages');

  if (!trigger) {
    return res.status(404).json({
      success: false,
      message: 'Trigger not found'
    });
  }

  res.json({
    success: true,
    data: { trigger }
  });
}));

// @route   POST /api/admin/triggers/:id/retry
// @desc    Retry a failed trigger
// @access  Private (Admin only)
router.post('/:id/retry', asyncHandler(async (req, res) => {
  const trigger = await Trigger.findById(req.params.id);

  if (!trigger) {
    return res.status(404).json({
      success: false,
      message: 'Trigger not found'
    });
  }

  if (trigger.status !== 'failed') {
    return res.status(400).json({
      success: false,
      message: 'Only failed triggers can be retried'
    });
  }

  // Reset trigger status and schedule for immediate execution
  trigger.status = 'pending';
  trigger.scheduledAt = new Date();
  trigger.lastError = null;
  trigger.attempts = 0;
  await trigger.save();
  if (triggerService && typeof triggerService.notifyNewTrigger === 'function') {
    try { triggerService.notifyNewTrigger(); } catch (e) {}
  }

  res.json({
    success: true,
    message: 'Trigger scheduled for retry',
    data: { trigger }
  });
}));

// @route   DELETE /api/admin/triggers/:id
// @desc    Delete a trigger
// @access  Private (Admin only)
router.delete('/:id', asyncHandler(async (req, res) => {
  const trigger = await Trigger.findById(req.params.id);

  if (!trigger) {
    return res.status(404).json({
      success: false,
      message: 'Trigger not found'
    });
  }

  // Don't allow deletion of processing triggers
  if (trigger.status === 'processing') {
    return res.status(400).json({
      success: false,
      message: 'Cannot delete a trigger that is currently processing'
    });
  }

  await Trigger.findByIdAndDelete(req.params.id);

  res.json({
    success: true,
    message: 'Trigger deleted successfully'
  });
}));

// @route   POST /api/admin/triggers/cleanup
// @desc    Cleanup old completed/failed triggers
// @access  Private (Admin only)
router.post('/cleanup', asyncHandler(async (req, res) => {
  const { olderThanDays = 30 } = req.body;
  
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - olderThanDays);

  const result = await Trigger.deleteMany({
    status: { $in: ['completed', 'failed'] },
    executedAt: { $lt: cutoffDate }
  });

  res.json({
    success: true,
    message: `Cleaned up ${result.deletedCount} old triggers`,
    data: {
      deletedCount: result.deletedCount,
      cutoffDate
    }
  });
}));

// @route   POST /api/admin/triggers/user/:userId
// @desc    Create manual triggers for a user
// @access  Private (Admin only)
router.post('/user/:userId', [
  body('type').isIn(['welcome_notification', 'bot_message', 'reminder_1h', 'reminder_24h', 'reminder_7d']).withMessage('Invalid trigger type'),
  body('scheduledAt').optional().isISO8601().withMessage('Invalid scheduled date'),
  body('data').optional().isObject().withMessage('Data must be an object')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array()
    });
  }

  const { type, scheduledAt, data } = req.body;
  const { userId } = req.params;

  // Check if user exists
  const User = require('../../models/User');
  const user = await User.findById(userId);
  if (!user) {
    return res.status(404).json({
      success: false,
      message: 'User not found'
    });
  }

  const trigger = new Trigger({
    type,
    userId,
    scheduledAt: scheduledAt ? new Date(scheduledAt) : new Date(),
    data: data || {},
    status: 'pending'
  });

  await trigger.save();
  if (triggerService && typeof triggerService.notifyNewTrigger === 'function') {
    try { triggerService.notifyNewTrigger(); } catch (e) {}
  }

  res.status(201).json({
    success: true,
    message: 'Trigger created successfully',
    data: { trigger }
  });
}));

// @route   GET /api/admin/triggers/service/status
// @desc    Get trigger service status
// @access  Private (Admin only)
router.get('/service/status', asyncHandler(async (req, res) => {
  const isRunning = triggerService.isRunning();
  const stats = triggerService.getStats();

  res.json({
    success: true,
    data: {
      isRunning,
      stats
    }
  });
}));

// @route   POST /api/admin/triggers/service/restart
// @desc    Restart trigger service
// @access  Private (Admin only)
router.post('/service/restart', asyncHandler(async (req, res) => {
  try {
    await triggerService.stop();
    await triggerService.start();
    
    res.json({
      success: true,
      message: 'Trigger service restarted successfully'
    });
  } catch (error) {
    console.error('Failed to restart trigger service:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to restart trigger service'
    });
  }
}));

// @route   POST /api/admin/triggers/:id/force-run
// @desc    Force run a specific pending trigger
// @access  Private (Admin only)
router.post('/:id/force-run', asyncHandler(async (req, res) => {
  try {
    const { id } = req.params;
    
    // Validate trigger ID
    if (!id || !id.match(/^[0-9a-fA-F]{24}$/)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid trigger ID'
      });
    }

    // Get trigger and check if it's pending
    const trigger = await Trigger.getTriggerForForceRun(id);
    
    if (!trigger) {
      return res.status(404).json({
        success: false,
        message: 'Trigger not found or not in pending status'
      });
    }

    // Force run the trigger
    const result = await triggerService.forceRunTrigger(id);
    
    if (result.success) {
      res.json({
        success: true,
        message: 'Trigger executed successfully',
        data: {
          triggerId: id,
          executedAt: new Date(),
          result: result.result
        }
      });
    } else {
      res.status(500).json({
        success: false,
        message: result.message || 'Failed to execute trigger'
      });
    }
  } catch (error) {
    console.error('Force run trigger error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error while forcing trigger execution'
    });
  }
}));

// @route   POST /api/admin/triggers/user/:userId/force-run
// @desc    Force run all pending triggers for a specific user
// @access  Private (Admin only)
router.post('/user/:userId/force-run', asyncHandler(async (req, res) => {
  try {
    const { userId } = req.params;
    
    // Validate user ID
    if (!userId || !userId.match(/^[0-9a-fA-F]{24}$/)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid user ID'
      });
    }

    // Get pending triggers for user
    const triggers = await Trigger.getUserPendingTriggersForForce(userId);
    
    if (!triggers || triggers.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'No pending triggers found for this user'
      });
    }

    // Force run all user triggers
    const result = await triggerService.forceRunUserTriggers(userId);
    
    if (result.success) {
      res.json({
        success: true,
        message: `Successfully executed ${result.executedCount} triggers for user`,
        data: {
          userId,
          executedCount: result.executedCount,
          executedAt: new Date(),
          results: result.results
        }
      });
    } else {
      res.status(500).json({
        success: false,
        message: result.message || 'Failed to execute user triggers'
      });
    }
  } catch (error) {
    console.error('Force run user triggers error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error while forcing user triggers execution'
    });
  }
}));

/**
 * @swagger
 * /api/admin/triggers/test-credit-nudge:
 *   post:
 *     summary: Test credit depleted nudge for a specific user
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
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
 *                 description: The ID of the user to test the nudge for
 *     responses:
 *       200:
 *         description: Test executed successfully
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
 *         description: Validation error or invalid user ID
 */
// @route   POST /api/admin/triggers/test-credit-nudge
// @desc    Test credit depleted nudge for a specific user
// @access  Private (Admin only)
router.post('/test-credit-nudge', [
  body('userId').isMongoId().withMessage('Valid user ID is required')
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { userId } = req.body;
  
  const result = await SchedulerService.processCreditDepletedNudgeForUser(userId);
  
  res.json({
    success: result.success,
    data: result.data,
    message: result.message,
    error: result.error
  });
}));

module.exports = router;