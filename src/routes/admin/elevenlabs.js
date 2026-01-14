const express = require('express');
const router = express.Router();
const Message = require('../../models/Message');
const { protectAdminRoute } = require('../../middleware/adminAuth');

router.use(protectAdminRoute);

router.get('/stats', async (req, res) => {
  try {
    const now = new Date();
    const todayStart = new Date(now.setHours(0, 0, 0, 0));
    const yesterdayStart = new Date(new Date().setDate(now.getDate() - 1));
    yesterdayStart.setHours(0, 0, 0, 0);
    const yesterdayEnd = new Date(todayStart);
    
    const weekStart = new Date(new Date().setDate(now.getDate() - 7));
    const monthStart = new Date(new Date().setMonth(now.getMonth() - 1));

    const getStats = async (startDate, endDate) => {
      const matchStage = {
       'metadata.tts.provider': 'elevenlabs',
        createdAt: { $gte: startDate },
        'metadata.transcript': { $exists: true, $nin: [null, ''] }
      };
      if (endDate) matchStage.createdAt.$lt = endDate;

      const result = await Message.aggregate([
        { $match: matchStage },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            totalDuration: { $sum: '$metadata.tts.durationSeconds' }
          }
        }
      ]);
      return result[0] || { count: 0, totalDuration: 0 };
    };

    const [today, yesterday, week, month] = await Promise.all([
      getStats(todayStart),
      getStats(yesterdayStart, yesterdayEnd),
      getStats(weekStart),
      getStats(monthStart)
    ]);

    res.json({
      success: true,
      data: {
        today,
        yesterday,
        week,
        month
      }
    });
  } catch (error) {
    console.error('Error fetching ElevenLabs stats:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// @route   GET /api/admin/elevenlabs/messages
// @desc    Get all ElevenLabs generated messages
// @access  Private (Admin only)
router.get('/messages', async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const skip = (page - 1) * limit;

    const query = {
      messageType: 'voice',
    //   'metadata.tts.provider': 'elevenlabs',
      'metadata.transcript': { $exists: true, $nin: [null, ''] },
    };

    const messages = await Message.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .populate('senderId', 'name email profileImages')
      .populate('receiverId', 'name email profileImages');

    const total = await Message.countDocuments(query);

    res.json({
      success: true,
      data: messages,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Error fetching ElevenLabs messages:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

module.exports = router;
