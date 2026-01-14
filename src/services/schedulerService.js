const cron = require('node-cron');
const mongoose = require('mongoose');
const SubscriptionController = require('../controllers/subscriptionController');
const RevenueCatTransactionService = require('../services/revenueCatTransactionService');
const RevenueCatTransactionController = require('../controllers/revenueCatTransactionController');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { sendPushToUser } = require('../middleware/sendNotification');
const { getLocalizedText, getUserLocale } = require('../utils/localization');
const Match = require('../models/Match');
const Message = require('../models/Message');
const Trigger = require('../models/Trigger');
const triggerService = require('../services/triggerService');

const MAX_CREDIT_DEPLETED_NUDGES_PER_MATCH = 2;

/**
 * Service for scheduling recurring tasks
 */
class SchedulerService {
  /**
   * Initialize all scheduled tasks
   */
  static initScheduledTasks() {
    this.scheduleSubscriptionVerification();
    this.scheduleSubscriptionSync();
    this.scheduleInactiveUserSegmentNotifications();
    this.schedulePremiumUpsellSegmentNotifications();
    this.scheduleCreditDepletedAiNudges();

  }

  /**
   * Schedule subscription verification to run daily at midnight
   * Cron format: second(0-59) minute(0-59) hour(0-23) day(1-31) month(1-12) weekday(0-6)
   */
  static scheduleSubscriptionVerification() {
    // Run every 15 minutes
    cron.schedule('*/15 * * * *', async () => {
      try {

        await SubscriptionController.runScheduledVerification();
      } catch (error) {
        console.error('Error in scheduled subscription verification:', error);
      }
    });


  }
  static scheduleSubscriptionSync() {
    // Run every 15 minutes
    cron.schedule('*/15 * * * *', async () => {
      try {
        console.log('Running scheduled sync...');
        await RevenueCatTransactionController.fetchAndProcessTransactions(100, false, null);
      } catch (error) {
        console.error('Error in scheduled sync:', error);
      }
    });
  }

  static scheduleInactiveUserSegmentNotifications() {
    cron.schedule('0 */3 * * *', async () => {
      try {
        await this.runInactiveUserSegment();
      } catch (error) {
        console.error('Error in inactive user segment notifications:', error);
      }
    });
  }

  static schedulePremiumUpsellSegmentNotifications() {
    cron.schedule('0 */4 * * *', async () => {
      try {
        await this.runPremiumUpsellSegment();
      } catch (error) {
        console.error('Error in premium upsell segment notifications:', error);
      }
    });
  }

  static scheduleCreditDepletedAiNudges() {
    cron.schedule('*/30 * * * *', async () => {
      try {
        await this.runCreditDepletedAiNudges();
      } catch (error) {
        console.error('Error in credit depleted AI nudges:', error);
      }
    });
  }

  static async runInactiveUserSegment() {
    const now = new Date();
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const users = await User.find({
      isBanned: false,
      other: { $ne: true },
      pushToken: { $exists: true, $ne: null, $ne: '' },
      lastSeen: { $lte: oneDayAgo, $gte: sevenDaysAgo }
    }).select('_id deviceLocale pushToken');

    const variants = [
      { key: 'nearby_new_women', titleKey: 'segment_inactive_nearby_new_women_title', bodyKey: 'segment_inactive_nearby_new_women_body' },
      { key: 'today_active_women_like', titleKey: 'segment_inactive_today_active_women_title', bodyKey: 'segment_inactive_today_active_women_body' },
      { key: 'premium_try', titleKey: 'segment_inactive_premium_try_title', bodyKey: 'segment_inactive_premium_try_body' },
      { key: 'activity_spike', titleKey: 'segment_inactive_activity_spike_title', bodyKey: 'segment_inactive_activity_spike_body' }
    ];

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    for (const u of users) {
      const sentToday = await Notification.countDocuments({
        userId: u._id,
        type: 'system',
        createdAt: { $gte: todayStart },
        'data.segment': 'inactive_24h'
      });
      if (sentToday >= 2) continue;

      const lastSeg = await Notification.findOne({
        userId: u._id,
        type: 'system',
        'data.segment': 'inactive_24h'
      }).sort({ createdAt: -1 }).select('data');
      const lastKey = lastSeg?.data?.variant;
      const pool = lastKey ? variants.filter(v => v.key !== lastKey) : variants;
      const chosenPool = pool.length > 0 ? pool : variants;
      const v = chosenPool[Math.floor(Math.random() * chosenPool.length)];
      const locale = getUserLocale(u);
      const title = getLocalizedText(v.titleKey, locale);
      const body = getLocalizedText(v.bodyKey, locale);

      await Notification.createSystemNotification(u._id, title, body, { segment: 'inactive_24h', variant: v.key, showPurchaseButton: true });
      try {
        await sendPushToUser(u._id, { title, body }, { type: 'purchase', category: 'segment', segment: 'inactive_24h', variant: v.key, showPurchaseButton: true });
      } catch (_) { }
    }
  }

  static async runPremiumUpsellSegment() {
    const now = new Date();
    const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
    const users = await User.find({
      isBanned: false,
      other: { $ne: true },
      subscribeStatus: 'None',
      pushToken: { $exists: true, $ne: null, $ne: '' },
      lastSeen: { $gte: threeDaysAgo }
    }).select('_id deviceLocale pushToken');

    const variants = [
      { key: 'upsell_5x', titleKey: 'segment_premium_upsell_5x_title', bodyKey: 'segment_premium_upsell_5x_body' },
      { key: 'upsell_benefits', titleKey: 'segment_premium_upsell_benefits_title', bodyKey: 'segment_premium_upsell_benefits_body' },
      { key: 'upsell_verify', titleKey: 'segment_premium_upsell_verify_title', bodyKey: 'segment_premium_upsell_verify_body' },
      { key: 'upsell_activity40', titleKey: 'segment_premium_upsell_activity40_title', bodyKey: 'segment_premium_upsell_activity40_body' },
      { key: 'upsell_8women', titleKey: 'segment_premium_upsell_8women_title', bodyKey: 'segment_premium_upsell_8women_body' },
      { key: 'upsell_boost', titleKey: 'segment_premium_upsell_boost_title', bodyKey: 'segment_premium_upsell_boost_body' },
      { key: 'upsell_priority', titleKey: 'segment_premium_upsell_priority_title', bodyKey: 'segment_premium_upsell_priority_body' }
    ];

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    for (const u of users) {
      const sentToday = await Notification.countDocuments({
        userId: u._id,
        type: 'system',
        createdAt: { $gte: todayStart },
        'data.segment': 'premium_upsell_active'
      });
      if (sentToday >= 3) continue;

      const lastSeg = await Notification.findOne({
        userId: u._id,
        type: 'system',
        'data.segment': 'premium_upsell_active'
      }).sort({ createdAt: -1 }).select('data');
      const lastKey = lastSeg?.data?.variant;
      const pool = lastKey ? variants.filter(v => v.key !== lastKey) : variants;
      const chosenPool = pool.length > 0 ? pool : variants;
      const v = chosenPool[Math.floor(Math.random() * chosenPool.length)];

      const locale = getUserLocale(u);
      const title = getLocalizedText(v.titleKey, locale);
      const body = getLocalizedText(v.bodyKey, locale);

      await Notification.createSystemNotification(u._id, title, body, { segment: 'premium_upsell_active', variant: v.key, showPurchaseButton: true });
      try {
        await sendPushToUser(u._id, { title, body }, { type: 'purchase', category: 'segment', segment: 'premium_upsell_active', variant: v.key, showPurchaseButton: true });
      } catch (_) { }
    }
  }

  static async runCreditDepletedAiNudges() {
    const now = new Date();
    const thirtyMinutesAgo = new Date(now.getTime() - 30 * 60 * 1000);
    const twoHoursAgo = new Date(now.getTime() - 120 * 60 * 1000);

    const users = await User.find({
      isBanned: false,
      other: { $ne: true },
      credit: { $lte: 0 },
      lastSeen: { $gte: twoHoursAgo, $lte: thirtyMinutesAgo }
    }).select('_id');

    if (!users || users.length === 0) return;

    for (const u of users) {
      await this.processCreditDepletedNudgeForUser(u._id);
    }
  }

  static async processCreditDepletedNudgeForUser(userId) {
    console.log(`[CreditDepletedNudge] Starting for user: ${userId}`);
    const startTime = Date.now();

    try {
      // Explicitly cast userId to ObjectId for safe querying
      const userObjectId = new mongoose.Types.ObjectId(userId);

      // Find active matches with messages, sorted by most recent activity
      // We limit to 20 most recent matches to keep performance high
      // This balances "most messaged" with "recent relevance"
      const matches = await Match.find({
        $and: [
          {
            $or: [
              { senderId: userObjectId },
              { receiverId: userObjectId }
            ]
          },
          { status: 'matched' },
          { lastMessageAt: { $exists: true } }, // Ensure there's activity
          {
            $or: [
              { blocks: { $exists: false } },
              { blocks: { $size: 0 } }
            ]
          }
        ]
      })
        .sort({ lastMessageAt: -1 }) // Prioritize most recent conversations
        .limit(20) // Inspect top 20 recent matches
        .populate('senderId', 'other')
        .populate('receiverId', 'other')
        .lean();

      console.log(`[CreditDepletedNudge] Found ${matches ? matches.length : 0} candidate matches`);

      if (!matches || matches.length === 0) {
        console.log('[CreditDepletedNudge] No active matches found');
        return { success: false, message: 'No active matches found' };
      }

      let bestMatch = null;
      let botUser = null;

      // Find the most recent active bot match
      for (const m of matches) {
        // Skip matches with missing users
        if (!m.senderId || !m.receiverId) {
          console.log(`[CreditDepletedNudge] Skipping match ${m._id} due to missing user references`);
          continue;
        }

        const isSenderUser = m.senderId._id.toString() === userId.toString();
        const otherUser = isSenderUser ? m.receiverId : m.senderId;

        console.log(`[CreditDepletedNudge] Inspecting match ${m._id}. Other user: ${otherUser._id} (IsBot: ${otherUser.other})`);

        // Check if other user is a bot (other: true)
        // isActive check removed as it doesn't exist on User
        if (otherUser && otherUser.other === true) {
          bestMatch = m;
          botUser = otherUser;
          console.log(`[CreditDepletedNudge] Found suitable bot match: ${m._id} with bot ${botUser._id}`);
          break; // Since matches are sorted by date, the first one is the most recent
        }
      }

      if (!bestMatch) {
        console.log('[CreditDepletedNudge] No active bot matches found in candidates');
        return { success: false, message: 'No active bot matches found' };
      }

      // Check if we have already sent enough nudges for this match
      const existingNudgesCount = await Trigger.countDocuments({
        'data.matchId': bestMatch._id,
        'data.context.type': 'credit_depleted_nudge'
      });

      if (existingNudgesCount >= MAX_CREDIT_DEPLETED_NUDGES_PER_MATCH) {
        console.log(`[CreditDepletedNudge] Skipping match ${bestMatch._id} - Max nudges reached (${existingNudgesCount}/${MAX_CREDIT_DEPLETED_NUDGES_PER_MATCH})`);
        return { success: false, message: 'Max nudges reached for this match' };
      }

      // Get the last actual message ID for the trigger context
      const lastMessage = await Message.findOne({
        matchId: bestMatch._id,
        isDeleted: false
      })
        .sort({ createdAt: -1 })
        .select('_id');

      const originalMessageId = lastMessage ? lastMessage._id : null;
      console.log(`[CreditDepletedNudge] Last message ID: ${originalMessageId}`);

      const context = {
        type: 'credit_depleted_nudge',
        reason: 'user_credit_zero_and_inactive_30_120_min',
        createdAt: new Date()
      };

      console.log('[CreditDepletedNudge] Creating AI message response trigger...');
      await triggerService.createAIMessageResponseTrigger(
        bestMatch._id,
        botUser._id,
        userId,
        originalMessageId,
        context
      );
      
      const duration = Date.now() - startTime;
      console.log(`[CreditDepletedNudge] Success! Duration: ${duration}ms`);

      return { 
        success: true, 
        message: 'Trigger created', 
        data: { 
          matchId: bestMatch._id, 
          botId: botUser._id,
          duration 
        } 
      };
    } catch (error) {
      console.error('[CreditDepletedNudge] Error processing credit depleted AI nudge for user', userId.toString(), error);
      return { success: false, error: error.message };
    }
  }
}

module.exports = SchedulerService;
