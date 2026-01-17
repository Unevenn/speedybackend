const Trigger = require('../models/Trigger');
const User = require('../models/User');
const Scenario = require('../models/Scenario');
const Match = require('../models/Match');
const Notification = require('../models/Notification');
const CreditLog = require('../models/CreditLog');
const Message = require('../models/Message');
const Prompt = require('../models/Prompt');
const Media = require('../models/Media');
const { calculateZodiacSign, calculateAge } = require('../utils/zodiacUtils');
const { getCityFromUserLocation } = require('../utils/locationUtils');
const { sendNewMessageNotification, sendWelcomeNotification, sendPushToUser } = require('../middleware/sendNotification');
const { getSocketManager } = require('../models/Notification');
const { getLocalizedText, getUserLocale } = require('../utils/localization');
const aiService = require('./aiService');
const elevenLabsService = require('./elevenLabsService');
const { cleanMessageContent } = require('../utils/textCleaner');
const mongoose = require('mongoose');
const callManager = require('./CallManager');
const { monitorEventLoopDelay } = require('perf_hooks');
/**
 * Kullanıcının tam adından sadece ilk adını alır
 * @param {string} fullName - Kullanıcının tam adı
 * @returns {string} - Sadece ilk ad
 */
function extractFirstName(fullName) {
  if (!fullName || typeof fullName !== 'string') {
    return '';
  }

  // Servisi başlat
  const trimmedName = fullName.trim();
  if (!trimmedName) {
    return '';
  }

  // İlk boşluğa göre ayır; boşluk yoksa tüm string tek ad olur
  const firstName = trimmedName.split(' ')[0];

  // Ad en az 2 karakter olmalı
  if (firstName && firstName.length >= 2) {
    return firstName;
  }

  return '';
}
// Chat lifetime constants (6 hours)
const CHAT_LIFETIME_HOURS = 12;
const CHAT_LIFETIME_MS = CHAT_LIFETIME_HOURS * 60 * 60 * 1000;

class TriggerService {
  constructor() {
    this.isRunning = false;
    this.processingQueue = new Set();
    this.maxConcurrency = 200;
    this.activeWorkers = 0;
    this.pollTimeout = null;
    this.pollIntervalFast = 500;
    this.pollIntervalIdle = 2000;
    this.pollIntervalError = 5000;
    this.minConcurrency = 20;
    this.maxConcurrencyCap = 500;
    this.baseMaxConcurrency = this.maxConcurrency;
    this.eventLoopDelay = null;
    this.eld = null;
    this.perUserConcurrencyCap = 2;
    this.userActiveCounts = new Map();
    this.typePriority = {
      automatic_call_trigger: 90,
      ai_message_response: 80,
      registered_user_message: 70,
      credit_depleted_push1: 85,
      credit_depleted_offer: 85,
      credit_depleted_fomo: 85,
      credit_depleted_bonus: 90,
      missed_connections_like: 60,
      profile_photo_reminder: 65,
      automatic_scenario_trigger: 50,
      premium_scenario_trigger: 55,
      no_message_special_bot_message: 40,
      no_photo_special_bot_message: 30
    };

    // Local cache for remote config values to reduce API calls
    this.configCache = {
      baseBatchSize: 50,
      maxBatchSize: 200,
      batchProcessingInterval: 30,
      lastUpdated: 0,
      cacheDuration: 60 * 60 * 1000 // 1 hour cache
    };
  }

  // Servisi başlat
  async start() {
    if (this.isRunning) {
      console.log('⚠️ Trigger service is already running');
      return;
    }
    console.log('🚀 Starting Trigger Service...');
    this.isRunning = true;

    this.eld = monitorEventLoopDelay({ resolution: 10 });
    this.eld.enable();
    this.concurrencyAdjustInterval = setInterval(() => this.adjustConcurrency(), 5000);
    this.requeueInterval = setInterval(() => this.requeueStuckProcessingTriggers(), 120000);

    // Config cache’i sadece 1 saatte bir güncelle
    setInterval(() => {
      if (this.isRunning) this.updateConfigCache();
    }, this.configCache.cacheDuration);

    // Servis başlatılırken bir kez cache güncelle
    await this.updateConfigCache();





    // Sunucu başlatıldığında bekleyen tetiklemeleri yeniden çalıştır
    await this.restartPendingTriggers();




    await this.processPendingTriggers();
    console.log('✅ Trigger Service started successfully');
  }

  // Servisi durdur
  stop() {
    if (!this.isRunning) {
      console.log('⚠️ Trigger service is not running');
      return;
    }

    console.log('🛑 Stopping Trigger Service...');
    this.isRunning = false;
    if (this.pollTimeout) {
      clearTimeout(this.pollTimeout);
      this.pollTimeout = null;
    }
    if (this.concurrencyAdjustInterval) {
      clearInterval(this.concurrencyAdjustInterval);
      this.concurrencyAdjustInterval = null;
    }
    if (this.requeueInterval) {
      clearInterval(this.requeueInterval);
      this.requeueInterval = null;
    }
    if (this.eld) {
      try { this.eld.disable(); } catch (_) { }
      this.eld = null;
    }

    console.log('✅ Trigger Service stopped');
  }

  async updateConfigCache() {
    // Sabit değerleri kullan
    this.configCache.baseBatchSize = 50;
    this.configCache.maxBatchSize = 200;
    this.configCache.batchProcessingInterval = 30; // saniye cinsinden
    this.configCache.lastUpdated = Date.now();

    console.log('🔄 Config cache set with fixed values:', {
      baseBatchSize: this.configCache.baseBatchSize,
      maxBatchSize: this.configCache.maxBatchSize,
      batchProcessingInterval: this.configCache.batchProcessingInterval
    });
  }


  async processPendingTriggers() {
    if (!this.isRunning) return;

    try {
      const availableSlots = this.maxConcurrency - this.activeWorkers;
      if (availableSlots <= 0) {
        this.scheduleNextPoll(this.pollIntervalIdle);
        return;
      }

      const candidates = await Trigger.getPendingTriggers(availableSlots)
        .select('_id type scheduledAt userId')
        .lean();

      if (!candidates || candidates.length === 0) {
        this.scheduleNextPoll(this.pollIntervalIdle);
        return;
      }

      const tasks = [];
      const prioritized = candidates.sort((a, b) => {
        const pa = this.typePriority[a.type] || 0;
        const pb = this.typePriority[b.type] || 0;
        if (pa !== pb) return pb - pa;
        return new Date(a.scheduledAt) - new Date(b.scheduledAt);
      });

      for (const c of prioritized) {
        if (this.activeWorkers >= this.maxConcurrency) break;
        const uId = c.userId?.toString?.() || String(c.userId);
        const uCount = this.userActiveCounts.get(uId) || 0;
        if (uCount >= this.perUserConcurrencyCap) continue;

        const acquired = await Trigger.findOneAndUpdate(
          { _id: c._id, status: 'pending' },
          { $set: { status: 'processing' } },
          { new: true }
        );

        if (!acquired) continue;

        const id = acquired._id.toString();
        if (this.processingQueue.has(id)) continue;

        this.processingQueue.add(id);
        this.activeWorkers++;
        const auid = acquired.userId?.toString?.() || String(acquired.userId);
        this.userActiveCounts.set(auid, (this.userActiveCounts.get(auid) || 0) + 1);

        tasks.push(
          this.processTrigger(acquired)
            .catch(err => console.error(`❌ Trigger ${id} failed:`, err))
            .finally(() => {
              this.processingQueue.delete(id);
              this.activeWorkers = Math.max(0, this.activeWorkers - 1);
              const cur = this.userActiveCounts.get(auid) || 0;
              if (cur <= 1) this.userActiveCounts.delete(auid); else this.userActiveCounts.set(auid, cur - 1);
            })
        );
      }

      if (tasks.length > 0) {
        Promise.allSettled(tasks).catch(() => { });
      }

      this.scheduleNextPoll(this.pollIntervalFast);

    } catch (error) {
      console.error('❌ Error processing triggers:', error);
      this.scheduleNextPoll(this.pollIntervalError);
    }
  }
  scheduleNextPoll(ms) {
    if (!this.isRunning) return;
    if (this.pollTimeout) clearTimeout(this.pollTimeout);
    this.pollTimeout = setTimeout(() => this.processPendingTriggers(), ms);
  }



  notifyNewTrigger() {
    if (!this.isRunning) return;
    this.scheduleNextPoll(this.pollIntervalFast);
  }

  adjustConcurrency() {
    if (!this.isRunning || !this.eld) return;
    const delayNs = this.eld.mean || 0;
    const delayMs = delayNs / 1e6;
    if (!Number.isFinite(delayMs)) return;
    if (delayMs > 100) {
      this.maxConcurrency = Math.max(this.minConcurrency, Math.floor(this.maxConcurrency * 0.5));
    } else if (delayMs > 50) {
      this.maxConcurrency = Math.max(this.minConcurrency, Math.floor(this.maxConcurrency * 0.75));
    } else if (delayMs < 10) {
      this.maxConcurrency = Math.min(this.maxConcurrencyCap, this.maxConcurrency + 10);
    }
    this.eventLoopDelay = delayMs;
  }

  async requeueStuckProcessingTriggers() {
    if (!this.isRunning) return;
    try {
      const cutoff = new Date(Date.now() - 10 * 60 * 1000);
      await Trigger.updateMany({ status: 'processing', updatedAt: { $lt: cutoff } }, { $set: { status: 'pending' } });
    } catch (_) { }
  }


  // Tek bir tetiklemeyi işle (basitleştirilmiş)
  async processTrigger(trigger) {
    try {
      // Trigger'ın güncel durumunu kontrol et
      const currentTrigger = await Trigger.findById(trigger._id);
      if (!currentTrigger) {
        console.log(`⚠️ Trigger not found: ${trigger._id}`);
        return;
      }

      // Eğer trigger zaten completed ise, işleme alma
      if (currentTrigger.status === 'completed') {
        console.log(`✅ Trigger already completed, skipping: ${trigger._id}`);
        return;
      }

      // Eğer trigger failed ise, işleme alma
      if (currentTrigger.status === 'failed') {
        console.log(`❌ Trigger already failed, skipping: ${trigger._id}`);
        return;
      }

      // Tetiklemeyi işleme alındı olarak işaretle
      await currentTrigger.markAsProcessing();



      // Kullanıcıyı kontrol et
      const user = await User.findById(currentTrigger.userId);
      if (!user) {
        await currentTrigger.markAsFailed('User not found or inactive');
        return;
      }
      if (user.gender === 'female') {
        currentTrigger.status = 'cancelled';
        currentTrigger.lastError = 'Skipped for female user';
        await currentTrigger.save();
        return;
      }

      // Şimdilik sadece inactive_user_bot_message tipini destekle
      if (currentTrigger.type === 'registered_user_message') {
        // Kullanıcının deviceLocale bilgisini al
        const targetUser = await User.findById(currentTrigger.userId).select('deviceLocale ipInfo subscribeStatus');
        const userLocale = targetUser?.ipInfo?.countryLocale || targetUser?.deviceLocale || 'en';
        const isPremium = targetUser?.subscribeStatus && targetUser.subscribeStatus !== 'None';

        // İlk önce kullanıcının locale'ine uygun senaryoyu bul (userIds boş olmayan)
        let scenarios = await Scenario.find({
          type: "post_registration_bot",
          locale: userLocale,
          active: true,
          premiumOnly: !!isPremium,
          userIds: { $exists: true, $ne: [], $not: { $size: 0 } },
        });

        // Eğer kullanıcının locale'inde senaryo bulunamazsa, "en" ile tekrar dene
        if (scenarios.length === 0 && userLocale !== 'en') {

          scenarios = await Scenario.find({
            type: "post_registration_bot",
            locale: 'en',
            active: true,
            premiumOnly: !!isPremium,
            userIds: { $exists: true, $ne: [], $not: { $size: 0 } },
          });
        }

        if (scenarios.length === 0) {

          await currentTrigger.markAsFailed('No scenarios available');
          return;
        }

        // Random senaryo seç
        const randomScenario = scenarios[Math.floor(Math.random() * scenarios.length)];



        // Senaryodaki userIds'lerden uygun locale'e sahip botları filtrele
        const scenarioBots = await User.find({
          _id: { $in: randomScenario.userIds },
        });

        if (scenarioBots.length === 0) {

          await currentTrigger.markAsFailed('No suitable bots found in scenario');
          return;
        }

        // Senaryodaki botlardan random seç
        const selectedBot = scenarioBots[Math.floor(Math.random() * scenarioBots.length)];

        // Bot'un lastSeen'ini güncelle
        selectedBot.lastSeen = new Date();
        await selectedBot.save();


        // Scenario messages için yeni triggerlar oluştur
        await this.createScenarioMessageTriggers(currentTrigger.userId, randomScenario, selectedBot._id);

        // Senaryo ID'sini trigger data'sına kaydet
        currentTrigger.data = currentTrigger.data || {};
        currentTrigger.data.scenarioId = new mongoose.Types.ObjectId(randomScenario._id);
        await currentTrigger.save();

        await currentTrigger.markAsCompleted();

      } else if (currentTrigger.type === 'profile_photo_reminder') {
        const userWithPhotos = await User.findById(currentTrigger.userId).select('profileImages deviceLocale ipInfo pushToken');
        const photos = Array.isArray(userWithPhotos?.profileImages) ? userWithPhotos.profileImages : [];
        const hasManualPhoto = photos.some(url => typeof url === 'string' && !url.includes('googleusercontent'));
        if (hasManualPhoto) {
          await currentTrigger.markAsCompleted();
          return;
        }
        const userLocale = userWithPhotos?.ipInfo?.countryLocale || userWithPhotos?.deviceLocale || 'en';
        const title = getLocalizedText('profile_photo_reminder_title', userLocale);
        const message = getLocalizedText('profile_photo_reminder_body', userLocale);
        await Notification.createSystemNotification(currentTrigger.userId, title, message, { type: 'profile_photo_reminder' });
        if (userWithPhotos?.pushToken) {
          try {
            await sendPushToUser(currentTrigger.userId, { title, body: message }, { type: 'system', category: 'system' });
          } catch (_) { }
        }
        await currentTrigger.markAsCompleted();
      } else if (currentTrigger.type === 'credit_depleted_push1') {
        const u = await User.findById(currentTrigger.userId).select('deviceLocale ipInfo pushToken subscribeStatus');
        if (u?.subscribeStatus && u.subscribeStatus !== 'None') { await currentTrigger.markAsCompleted(); return; }
        const locale = u?.ipInfo?.countryLocale || u?.deviceLocale || 'en';
        const title = getLocalizedText('credit_depleted_push1_title', locale);
        const body = getLocalizedText('credit_depleted_push1_body', locale);
        await Notification.createSystemNotification(currentTrigger.userId, title, body, { segment: 'credit_depleted_campaign', variant: 'push1', showPurchaseButton: true });
        try { await sendPushToUser(currentTrigger.userId, { title, body }, { type: 'system', category: 'credit', segment: 'credit_depleted_campaign', variant: 'push1', showPurchaseButton: true }); } catch (_) { }
        await currentTrigger.markAsCompleted();
      } else if (currentTrigger.type === 'credit_depleted_offer') {
        const u = await User.findById(currentTrigger.userId).select('deviceLocale ipInfo pushToken subscribeStatus');
        if (u?.subscribeStatus && u.subscribeStatus !== 'None') { await currentTrigger.markAsCompleted(); return; }
        const locale = u?.ipInfo?.countryLocale || u?.deviceLocale || 'en';
        const title = getLocalizedText('credit_depleted_offer_title', locale);
        const body = getLocalizedText('credit_depleted_offer_body', locale);
        await Notification.createSystemNotification(currentTrigger.userId, title, body, { segment: 'credit_depleted_campaign', variant: 'offer', showPurchaseButton: true, customRegisterEvent: 'offer' });
        try { await sendPushToUser(currentTrigger.userId, { title, body }, { type: 'system', category: 'credit', segment: 'credit_depleted_campaign', variant: 'offer', showPurchaseButton: true, customRegisterEvent: 'offer' }); } catch (_) { }
        await currentTrigger.markAsCompleted();
      } else if (currentTrigger.type === 'credit_depleted_fomo') {
        const u = await User.findById(currentTrigger.userId).select('deviceLocale ipInfo pushToken subscribeStatus');
        if (u?.subscribeStatus && u.subscribeStatus !== 'None') { await currentTrigger.markAsCompleted(); return; }
        const locale = u?.ipInfo?.countryLocale || u?.deviceLocale || 'en';
        const title = getLocalizedText('credit_depleted_fomo_title', locale);
        const body = getLocalizedText('credit_depleted_fomo_body', locale);
        await Notification.createSystemNotification(currentTrigger.userId, title, body, { segment: 'credit_depleted_campaign', variant: 'fomo', showPurchaseButton: true });
        try { await sendPushToUser(currentTrigger.userId, { title, body }, { type: 'system', category: 'credit', segment: 'credit_depleted_campaign', variant: 'fomo', showPurchaseButton: true }); } catch (_) { }
        await currentTrigger.markAsCompleted();
      } else if (currentTrigger.type === 'credit_depleted_bonus') {
        try {
          const u = await User.findById(currentTrigger.userId).select('deviceLocale subscribeStatus credit');
          if (!u || (u.subscribeStatus && u.subscribeStatus !== 'None')) { await currentTrigger.markAsCompleted(); return; }
          const amount = 50;
          const before = u.credit || 0;
          u.credit = before + amount;
          await u.save();
          await CreditLog.create({ userId: u._id, action: 'credit_bonus', amount, balanceBefore: before, balanceAfter: u.credit, context: { source: 'credit_depleted_campaign' } });
          const locale = u.ipInfo?.countryLocale || u.deviceLocale || 'en';
          const title = getLocalizedText('credit_depleted_bonus_title', locale, { amount });
          const body = getLocalizedText('credit_depleted_bonus_body', locale, { amount });
          await Notification.createSystemNotification(currentTrigger.userId, title, body, { segment: 'credit_depleted_campaign', variant: 'bonus', bonusAmount: amount });
          try { await sendPushToUser(currentTrigger.userId, { title, body }, { type: 'system', category: 'credit', segment: 'credit_depleted_campaign', variant: 'bonus', bonusAmount: amount }); } catch (_) { }
        } catch (_) { }
        await currentTrigger.markAsCompleted();
      } else if (currentTrigger.type === 'scenario_new_message') {
        // Scenario mesaj gönderme işlemi
        const { scenarioId, botId, messageData, scenarioName } = currentTrigger.data;


        try {
          const result = await this.sendScenarioMessage(botId, currentTrigger.userId, messageData, scenarioId, scenarioName);
          if (result.success) {
            await currentTrigger.markAsCompleted();

          } else {
            await currentTrigger.markAsFailed(result.error);
          }
        } catch (error) {
          console.error(`❌ Error sending scenario message:`, error);
          await currentTrigger.markAsFailed(error.message);
        }
      } else if (currentTrigger.type === 'no_photo_special_bot_message') {
        // Kullanıcının fotoğraf yüklemiş mi kontrol et
        const userWithPhotos = await User.findById(currentTrigger.userId).select('profileImages');

        if (userWithPhotos && userWithPhotos.profileImages && userWithPhotos.profileImages.length > 0) {
          // Kullanıcı fotoğraf yüklemiş, tetiklemeyi iptal et
          await currentTrigger.markAsCompleted();
          console.log(`✅ User ${currentTrigger.userId} has photos, skipping trigger`);
          return;
        }

        // Kullanıcının deviceLocale bilgisini al
        const targetUser = await User.findById(currentTrigger.userId).select('deviceLocale ipInfo subscribeStatus');
        const userLocale = targetUser?.ipInfo?.countryLocale || targetUser?.deviceLocale || 'en';
        const isPremium = targetUser?.subscribeStatus && targetUser.subscribeStatus !== 'None';

        // İlk önce kullanıcının locale'ine uygun senaryoyu bul (userIds boş olmayan)
        let scenarios = await Scenario.find({
          type: "profile_photo_trigger",
          locale: userLocale,
          active: true,
          premiumOnly: !!isPremium,
          userIds: { $exists: true, $ne: [], $not: { $size: 0 } }
        });

        // Eğer kullanıcının locale'inde senaryo bulunamazsa, "en" ile tekrar dene
        if (scenarios.length === 0 && userLocale !== 'en') {

          scenarios = await Scenario.find({
            type: "profile_photo_trigger",
            locale: 'en',
            active: true,
            premiumOnly: !!isPremium,
            userIds: { $exists: true, $ne: [], $not: { $size: 0 } }
          });
        }

        if (scenarios.length === 0) {

          await currentTrigger.markAsFailed('No scenarios available');
          return;
        }

        // Random senaryo seç
        const randomScenario = scenarios[Math.floor(Math.random() * scenarios.length)];


        // Senaryodaki userIds'lerden uygun locale'e sahip botları filtrele
        const scenarioBots = await User.find({
          _id: { $in: randomScenario.userIds },
        });

        if (scenarioBots.length === 0) {

          await currentTrigger.markAsFailed('No suitable bots found in scenario');
          return;
        }

        // Senaryodaki botlardan random seç
        const selectedBot = scenarioBots[Math.floor(Math.random() * scenarioBots.length)];


        // Scenario messages için yeni triggerlar oluştur
        await this.createScenarioMessageTriggers(currentTrigger.userId, randomScenario, selectedBot._id);

        // Senaryo ID'sini trigger data'sına kaydet
        currentTrigger.data = currentTrigger.data || {};
        currentTrigger.data.scenarioId = new mongoose.Types.ObjectId(randomScenario._id);
        await currentTrigger.save();

        await currentTrigger.markAsCompleted();
        console.log(`✅ No photo special bot trigger completed for user ${currentTrigger.userId}`);
      } else if (currentTrigger.type === 'no_message_special_bot_message') {
        // Kullanıcının hiç mesaj atıp atmadığını kontrol et
        const messageCount = await Message.countDocuments({ senderId: currentTrigger.userId });

        if (messageCount > 0) {
          // Kullanıcı mesaj atmış, tetiklemeyi tamamla
          await currentTrigger.markAsCompleted();
          console.log(`✅ User ${currentTrigger.userId} has sent messages, skipping no message trigger`);
          return;
        }

        // Kullanıcının deviceLocale bilgisini al
        const targetUser = await User.findById(currentTrigger.userId).select('deviceLocale ipInfo subscribeStatus');
        const userLocale = targetUser?.ipInfo?.countryLocale || targetUser?.deviceLocale || 'en';
        const isPremium = targetUser?.subscribeStatus && targetUser.subscribeStatus !== 'None';

        // İlk önce kullanıcının locale'ine uygun senaryoyu bul (userIds boş olmayan)
        let scenarios = await Scenario.find({
          type: "inactive_user_trigger",
          locale: userLocale,
          active: true,
          premiumOnly: !!isPremium,
          userIds: { $exists: true, $ne: [], $not: { $size: 0 } }
        });

        // Eğer kullanıcının locale'inde senaryo bulunamazsa, "en" ile tekrar dene
        if (scenarios.length === 0 && userLocale !== 'en') {

          scenarios = await Scenario.find({
            type: "inactive_user_trigger",
            locale: 'en',
            active: true,
            premiumOnly: !!isPremium,
            userIds: { $exists: true, $ne: [], $not: { $size: 0 } }
          });
        }

        if (scenarios.length === 0) {

          await currentTrigger.markAsFailed('No scenarios available');
          return;
        }

        // Random senaryo seç
        const randomScenario = scenarios[Math.floor(Math.random() * scenarios.length)];


        // Senaryodaki userIds'lerden uygun locale'e sahip botları filtrele
        const scenarioBots = await User.find({
          _id: { $in: randomScenario.userIds },
        });

        if (scenarioBots.length === 0) {

          await currentTrigger.markAsFailed('No suitable bots found in scenario');
          return;
        }

        // Senaryodaki botlardan random seç
        const selectedBot = scenarioBots[Math.floor(Math.random() * scenarioBots.length)];



        // Scenario messages için yeni triggerlar oluştur
        await this.createScenarioMessageTriggers(currentTrigger.userId, randomScenario, selectedBot._id);

        // Senaryo ID'sini trigger data'sına kaydet
        currentTrigger.data = currentTrigger.data || {};
        currentTrigger.data.scenarioId = new mongoose.Types.ObjectId(randomScenario._id);
        await currentTrigger.save();

        await currentTrigger.markAsCompleted();

      } else if (currentTrigger.type === 'ai_message_response') {
        const { matchId, botId, senderId, originalMessageId, context } = currentTrigger.data;

        console.log(`🤖 Processing AI message response from bot ${botId} to user ${senderId}`);

        // Aynı kullanıcı-bot-match için bekleyen diğer tetikleyicileri iptal et (koruyucu önlem)
        try {
          const cancelled = await Trigger.updateMany({
            _id: { $ne: currentTrigger._id },
            type: 'ai_message_response',
            userId: currentTrigger.userId,
            status: 'pending',
            'data.matchId': matchId,
            'data.botId': botId
          }, {
            $set: { status: 'cancelled', lastError: 'Cancelled due to active AI response trigger' }
          });
          if (cancelled?.modifiedCount) {
            console.log(`🧹 Cancelled ${cancelled.modifiedCount} duplicate pending AI response triggers for user ${senderId}`);
          }
        } catch (cleanupError) {
          console.warn('⚠️ Error while cancelling duplicate AI response triggers:', cleanupError);
        }

        try {
          const result = await this.sendAIBotResponse(botId, senderId, matchId, originalMessageId, context);
          if (result.success) {
            await currentTrigger.markAsCompleted();
            console.log(`✅ AI message response trigger completed for user ${senderId}`);
          } else {
            await currentTrigger.markAsFailed(result.error);
          }
        } catch (error) {
          console.error(`❌ Error sending AI bot response:`, error);
          await currentTrigger.markAsFailed(error.message);
        }
      } else if (currentTrigger.type === 'missed_connections_like') {
        // Kaçırdıklarım beğeni gönderme işlemi


        try {
          const result = await this.sendMissedConnectionsLike(currentTrigger.userId);
          if (result.success) {
            await currentTrigger.markAsCompleted();

          } else {
            await currentTrigger.markAsFailed(result.error);
          }
        } catch (error) {
          console.error(`❌ Error sending missed connections like:`, error);
          await currentTrigger.markAsFailed(error.message);
        }
      } else if (currentTrigger.type === 'premium_scenario_trigger') {
        // Premium specific scenario sending
        try {
          if (!currentTrigger.data || !currentTrigger.data.scenarioId) {
            throw new Error('No scenarioId in trigger data');
          }
          const result = await this.sendSpecificPremiumScenario(currentTrigger.userId, currentTrigger.data.scenarioId);
          if (result.success) {
            await currentTrigger.markAsCompleted();
          } else {
            await currentTrigger.markAsFailed(result.error);
          }
        } catch (error) {
          console.error(`❌ Error sending premium scenario:`, error);
          await currentTrigger.markAsFailed(error.message);
        }
      } else if (currentTrigger.type === 'automatic_scenario_trigger') {
        // Otomatik senaryo gönderme işlemi


        try {
          const result = await this.sendAutomaticScenario(currentTrigger.userId);
          if (result.success) {
            // Senaryo ID'sini trigger data'sına kaydet
            if (result.scenarioId) {
              currentTrigger.data = currentTrigger.data || {};
              currentTrigger.data.scenarioId = new mongoose.Types.ObjectId(result.scenarioId);
              await currentTrigger.save();
            }
            await currentTrigger.markAsCompleted();

          } else {
            await currentTrigger.markAsFailed(result.error);
          }
        } catch (error) {
          console.error(`❌ Error sending automatic scenario:`, error);
          await currentTrigger.markAsFailed(error.message);
        }
      } else if (currentTrigger.type === 'automatic_call_trigger') {

        try {
          const result = await this.sendAutomaticCall(currentTrigger.userId);
          if (result.success) {
            await currentTrigger.markAsCompleted();

          } else {
            await currentTrigger.markAsFailed(result.error);
          }
        } catch (error) {
          console.error(`❌ Error sending automatic call:`, error);
          await currentTrigger.markAsFailed(error.message);
        }
      } else {
        console.warn(`⚠️ Unsupported trigger type: ${currentTrigger.type}`);
        await currentTrigger.markAsFailed('Unsupported trigger type');
      }

    } catch (error) {
      console.error(`❌ Error processing trigger ${trigger._id}:`, error);
      await trigger.markAsFailed(error.message);
    }
  }



  // Sunucu başlatıldığında bekleyen tetiklemeleri yeniden çalıştır
  async restartPendingTriggers() {
    try {


      // İşleme alınmış ama tamamlanmamış tetiklemeleri pending'e çevir
      await Trigger.updateMany(
        { status: 'processing' },
        { $set: { status: 'pending' } }
      );

      // Bekleyen tetiklemeleri hemen işle
      await this.processPendingTriggers();


    } catch (error) {
      console.error('❌ Error restarting pending triggers:', error);
    }
  }

  // Eski tetiklemeleri temizle
  async cleanupOldTriggers() {
    try {


      const result = await Trigger.cleanupOldTriggers(30); // 30 gün öncesini temizle


    } catch (error) {
      console.error('❌ Error cleaning up old triggers:', error);
    }
  }

  // Kullanıcı kayıt sonrası tetiklemeler oluştur
  async createUserRegistrationTriggers(userId) {
    try {


      await Trigger.createUserRegistrationTriggers(userId);


    } catch (error) {
      console.error(`❌ Error creating registration triggers for user ${userId}:`, error);
      throw error;
    }
  }

  // Senaryo mesaj tetiklemelerini oluştur
  async createScenarioMessageTriggers(userId, scenario, botId) {
    try {
      if (!scenario.messages || !Array.isArray(scenario.messages)) {
        console.warn('⚠️ No messages found in scenario');
        return;
      }



      for (const message of scenario.messages) {
        if (!message.minute || typeof message.minute !== 'number') {
          console.warn('⚠️ Message missing minute field, skipping:', message);
          continue;
        }

        const triggerTime = new Date();
        triggerTime.setMinutes(triggerTime.getMinutes() + message.minute);

        const triggerData = {
          userId: userId,
          type: 'scenario_new_message',
          scheduledAt: triggerTime,
          data: {
            scenarioId: scenario._id,
            botId: botId,
            messageData: message,
            scenarioName: scenario.name
          }
        };

        const trigger = new Trigger(triggerData);
        await trigger.save();


      }

    } catch (error) {
      console.error('❌ Error creating scenario message triggers:', error);
      throw error;
    }
  }

  // Senaryo güncellendikten sonra yeni mesajları karşılaştır ve trigger oluştur
  async handleScenarioUpdate(scenarioId, oldMessages, newMessages) {
    try {
      console.log(`🔄 Handling scenario update for scenario: ${scenarioId}`);

      // Eski ve yeni mesajları karşılaştır
      const newlyAddedMessages = this.compareMessages(oldMessages, newMessages);

      if (newlyAddedMessages.length === 0) {
        console.log('📝 No new messages found in scenario update');
        return;
      }

      console.log(`📝 Found ${newlyAddedMessages.length} new messages in scenario update`);

      // Bu senaryoya atanmış kullanıcıları bul
      const assignedUserIds = await Trigger.getUsersByScenarioId(scenarioId);

      if (assignedUserIds.length === 0) {
        console.log('👥 No users assigned to this scenario');
        return;
      }

      console.log(`👥 Found ${assignedUserIds.length} users assigned to scenario`);

      // Her kullanıcı için yeni mesajların trigger'larını oluştur
      for (const userId of assignedUserIds) {
        await this.createNewMessageTriggers(userId, scenarioId, newlyAddedMessages);
      }

    } catch (error) {
      console.error('❌ Error handling scenario update:', error);
      throw error;
    }
  }

  // Eski ve yeni mesajları karşılaştır, yeni eklenen mesajları döndür
  compareMessages(oldMessages, newMessages) {
    if (!oldMessages || !Array.isArray(oldMessages)) {
      return newMessages || [];
    }

    if (!newMessages || !Array.isArray(newMessages)) {
      return [];
    }

    // Eski mesajları minute ve content'e göre map'e çevir
    const oldMessageMap = new Map();
    oldMessages.forEach(msg => {
      if (msg.minute && msg.content) {
        const key = `${msg.minute}_${msg.content}`;
        oldMessageMap.set(key, msg);
      }
    });

    // Yeni mesajlardan eski mesajlarda olmayanları filtrele
    const newlyAddedMessages = newMessages.filter(msg => {
      if (!msg.minute || !msg.content) {
        return false;
      }
      const key = `${msg.minute}_${msg.content}`;
      return !oldMessageMap.has(key);
    });

    return newlyAddedMessages;
  }

  // Yeni mesajlar için trigger'lar oluştur
  async createNewMessageTriggers(userId, scenarioId, newMessages) {
    try {
      console.log(`📝 Creating ${newMessages.length} new message triggers for user: ${userId}`);

      // Kullanıcının bu senaryoya ait mevcut trigger'larını bul
      const existingTriggers = await Trigger.find({
        userId: userId,
        'data.scenarioId': new mongoose.Types.ObjectId(scenarioId)
      });

      // Mevcut trigger'ların bot ID'sini al (ilk trigger'dan)
      let botId = null;
      if (existingTriggers.length > 0 && existingTriggers[0].data.botId) {
        botId = existingTriggers[0].data.botId;
      }

      for (const message of newMessages) {
        if (!message.minute || typeof message.minute !== 'number') {
          console.warn('⚠️ Message missing minute field, skipping:', message);
          continue;
        }

        const triggerTime = new Date();
        triggerTime.setMinutes(triggerTime.getMinutes() + message.minute);

        const triggerData = {
          userId: userId,
          type: 'scenario_new_message',
          scheduledAt: triggerTime,
          data: {
            scenarioId: new mongoose.Types.ObjectId(scenarioId),
            botId: botId,
            messageData: message,
            scenarioName: `Updated Scenario Message`
          }
        };

        const trigger = new Trigger(triggerData);
        await trigger.save();


      }

    } catch (error) {
      console.error('❌ Error creating new message triggers:', error);
      throw error;
    }
  }

  async sendAIBotResponse(botId, senderId, matchId, originalMessageId, context) {
    try {
      console.log(`🤖 sendAIBotResponse START: bot=${botId}, sender=${senderId}, match=${matchId}`);

      // Bot kullanıcısını al
      const botUser = await User.findById(botId);
      if (!botUser) {
        console.error(`❌ Bot user not found: ${botId}`);
        return { success: false, error: 'Bot user not found' };
      }

      // Hedef kullanıcıyı al
      const senderUser = await User.findById(senderId);
      if (!senderUser) {
        console.error(`❌ Sender user not found: ${senderId}`);
        return { success: false, error: 'Sender user not found' };
      }

      try {
        const matchDoc = await Match.findById(matchId);
        if (!matchDoc) {
          console.error(`❌ Match not found: ${matchId}`);
          return { success: false, error: 'Match not found' };
        }

        if (Array.isArray(matchDoc.blocks)) {
          if (matchDoc.blocks.length > 0) {
            console.log(`⚠️ Match is blocked: ${matchId}`);
            return { success: false, error: 'Messaging blocked' };
          }
        }
      } catch (e) {
        console.error('Block check error (AI response):', e);
      }

      // Bot'un lastSeen'ini güncelle
      try {
        botUser.lastSeen = new Date();
        await botUser.save();


        // Bot'un tüm match'lerine presence_updated eventi gönder
        const botMatches = await Match.find({
          $or: [
            { senderId: botId },
            { receiverId: botId }
          ],
        });

        const socketManager = getSocketManager();
        if (socketManager) {
          for (const match of botMatches) {
            const otherUserId = match.senderId.toString() === botId ? match.receiverId : match.senderId;
            const otherUserSocketId = socketManager.connectedUsers?.get(otherUserId.toString());
            if (otherUserSocketId) {
              socketManager.io.to(otherUserSocketId).emit('presence_updated', {
                userId: botId,
                isOnline: true,
                lastSeen: botUser.lastSeen
              });

            }
          }
        }
      } catch (error) {
        console.error('Error updating bot lastSeen and presence:', error);
      }

      // 1. Önce mesajı görüntülenmiş olarak işaretle (bot mesajı gördü)
      console.log(`👀 Bot is viewing the message...`);

      // Gerçekçi görüntüleme süresi (500ms - 1.5 saniye)
      const viewingDelay = Math.random() * 1000 + 500;
      await new Promise(resolve => setTimeout(resolve, viewingDelay));

      // 2. Orijinal mesajı okundu olarak işaretle ve message_updated gönder
      if (originalMessageId) {
        try {
          const originalMessage = await Message.findById(originalMessageId);
          if (originalMessage) {
            originalMessage.isRead = true;
            originalMessage.readAt = new Date();
            await originalMessage.save();

            const socketManager = getSocketManager();
            if (socketManager) {
              const senderSocketId = socketManager.connectedUsers?.get(senderId.toString());
              if (senderSocketId) {
                socketManager.io.to(senderSocketId).emit('message_updated', originalMessage);

              }
            }
          }
        } catch (error) {
          console.error('Error updating original message read status:', error);
        }
      }

      if (botUser.otherConfig && botUser.otherConfig.disableAutoReply === true) {
        console.log(`🤐 Auto reply disabled for bot ${botId}. Skipping AI response.`);
        return { success: true, message: 'Auto reply disabled' };
      }

      // 3. Mesajı okuduktan sonra düşünme süresi (gerçek kullanıcı davranışı)
      const thinkingDelay = Math.random() * 2000 + 1000; // 1-3 saniye düşünme
      console.log(`🤔 Bot is thinking for ${Math.round(thinkingDelay)}ms...`);
      await new Promise(resolve => setTimeout(resolve, thinkingDelay));

      // 4. AI yanıtını hazırla (typing başlamadan önce)
      console.log(`🧠 Preparing AI response...`);

      const recentMessages = await Message.find({ matchId })
        .sort({ createdAt: -1 })
        .limit(80);

      console.log(`📚 Found ${recentMessages.length} previous messages for context`);

      const senderLanguage = senderUser.ipInfo?.countryLocale || senderUser.deviceLocale || 'en';
      let messageHistory = aiService.formatMessageHistory(botId, recentMessages.reverse(), senderLanguage);

      let prompt = await this.getPromptForMatch(matchId, senderId, botId);

      if (!prompt) {
        console.log(`❌ No prompt found for match ${matchId}`);
        return { success: false, error: 'No prompt available' };
      }

      const contextType = context && context.type ? String(context.type) : null;
      console.log(`ℹ️ Context type: ${contextType}`);

      if (contextType === 'credit_depleted_nudge') {
        // Instead of appending to prompt, we add a SYSTEM instruction as the very last message in history
        // This tricks the LLM into thinking this is an immediate system directive right after the conversation
        const systemInstructionContent = getLocalizedText('ai_credit_depleted_nudge_system_instruction', senderLanguage || 'en');

        messageHistory.push({
          role: 'system',
          content: systemInstructionContent
        });

        console.log(`➕ Added credit depleted nudge context to message history as SYSTEM role`);
      }

      // 5. Typing start eventi gönder (yazmaya başladı)
      const socketManager = getSocketManager();
      if (socketManager) {
        const senderSocketId = socketManager.connectedUsers?.get(senderId.toString());
        if (senderSocketId) {
          socketManager.io.to(senderSocketId).emit('typing_start', {
            userId: botId,
            matchId: matchId,
            receiverId: senderId,
            isTyping: true
          });
          console.log(`⌨️ Typing indicator sent to user ${senderId}`);
        } else {
          console.log(`⚠️ User ${senderId} is not connected, typing indicator not sent`);
        }
      }

      let includeBlockFlag = false;
      let includeVoiceFlag = false;
      let promptDoc = null;
      try {
        const matchDoc = await Match.findById(matchId).populate('promptId');
        promptDoc = matchDoc?.promptId || null;
        includeBlockFlag = !!(promptDoc && promptDoc.allowBlock === true);
        includeVoiceFlag = !!(promptDoc && promptDoc.allowVoice === true);
      } catch (_) { }
      console.log('🎛 AI structured response flags', { includeBlockFlag, includeVoiceFlag, voiceId: promptDoc?.voiceId || '', voiceModelId: promptDoc?.voiceModelId || '' });

      const maxEmptyRetries = (() => {
        const v = process.env.AI_STRUCTURED_EMPTY_MAX_RETRIES;
        const n = v ? parseInt(v, 10) : 2;
        return Number.isFinite(n) && n >= 0 ? n : 2;
      })();
      const emptyRetryDelayMs = (() => {
        const v = process.env.AI_STRUCTURED_EMPTY_RETRY_DELAY_MS;
        const n = v ? parseInt(v, 10) : null;
        if (Number.isFinite(n) && n >= 0) return n;
        return typeof aiService.togetherRetryDelayMs === 'number' ? aiService.togetherRetryDelayMs : 1500;
      })();

      let structured = null;
      for (let attempt = 0; attempt <= maxEmptyRetries; attempt++) {
        structured = await aiService.sendMessageStructured(
          prompt,
          messageHistory,
          senderLanguage,
          { includeBlockFlag, includeVoiceFlag }
        );
        const hasSegments = !!(structured && Array.isArray(structured.segments) && structured.segments.length > 0);
        if (hasSegments) break;

        const details = structured?._error
          ? aiService.truncateString(structured._error, 1200)
          : '';
        const tryLabel = `attempt=${attempt + 1}/${maxEmptyRetries + 1}`;
        if (attempt < maxEmptyRetries) {
          const expDelay = Math.min(emptyRetryDelayMs * Math.max(1, 2 ** attempt), 10000);
          console.warn(`⏳ Empty AI structured response (${tryLabel}), retry in ${expDelay}ms`, details || '');
          await new Promise(r => setTimeout(r, expDelay));
          continue;
        }

        const errorMessage = details
          ? `No AI response received: ${details}`
          : 'No AI response received';
        console.error('❌ No valid segments in AI response', structured?._error || null);

        if (socketManager) {
          const senderSocketId = socketManager.connectedUsers?.get(senderId.toString());
          if (senderSocketId) {
            socketManager.io.to(senderSocketId).emit('typing_stop', {
              userId: botId,
              matchId: matchId,
              receiverId: senderId,
              isTyping: false
            });
          }
        }

        return { success: false, error: errorMessage };
      }

      console.log(`📝 Generated ${structured.segments.length} segments`);

      const contextTypeForMessage = context && context.type ? String(context.type) : null;
      const baseMetadata = contextTypeForMessage
        ? {
          isAiMessage: true,
          context: contextTypeForMessage, // Changed from contextType to context to match schema index
          contextType: contextTypeForMessage // Keep for backward compatibility if needed
        }
        : { isAiMessage: true };

      for (let i = 0; i < structured.segments.length; i++) {
        const seg = structured.segments[i];
        const baseTypingTime = 900;
        const typingSpeed = 75;
        const randomFactor = Math.random() * 0.6 + 1.0;
        const maxTypingDuration = 25000;
        const segTyping = Math.min(Math.max(baseTypingTime, (seg.content.length || 0) * typingSpeed * randomFactor), maxTypingDuration);

        const waitMs = Math.max(0, Number(seg.delayMs || 0)) + segTyping;
        console.log(`⌛ Segment[${i + 1}/${structured.segments.length}] type=${seg.type} len=${seg.content.length} delayMs=${seg.delayMs} typingMs=${Math.round(segTyping)} waitMs=${Math.round(waitMs)}`)
        if (waitMs > 0) {
          await new Promise(resolve => setTimeout(resolve, waitMs));
        }

        if (socketManager) {
          const senderSocketId = socketManager.connectedUsers?.get(senderId.toString());
          if (senderSocketId) {
            socketManager.io.to(senderSocketId).emit('typing_stop', {
              userId: botId,
              matchId: matchId,
              receiverId: senderId,
              isTyping: false
            });
          }
        }

        let aiMessage;
        console.log(seg)
        if ((seg.type || 'text') === 'voice') {
          // Check if content is already a URL (prevent TTS on URLs)
          const isContentUrl = /^https?:\/\//i.test(seg.content);

          if (isContentUrl) {
            console.log(`🔗 Segment content is URL, skipping TTS. URL=${seg.content}`);
            const fullAudioUrl = seg.content;
            const audioFormat = 'mp3'; // Default to mp3 as we can't easily detect without HEAD request
            
            const ttsMetadata = {
              provider: 'external_url',
              voiceId: promptDoc?.voiceId || undefined,
              modelId: promptDoc?.voiceModelId || undefined,
              url: fullAudioUrl,
              cloudUrl: fullAudioUrl,
              format: audioFormat
            };

            aiMessage = new Message({
              matchId,
              senderId: botId,
              receiverId: senderId,
              content: fullAudioUrl,
              messageType: 'voice',
              isDelivered: true,
              deliveredAt: new Date(),
              attachments: [{
                type: 'audio',
                url: fullAudioUrl,
                text: '', // No transcript available since content was URL
                filename: fullAudioUrl.split('/').pop()?.split('?')[0] || 'audio.mp3',
                mimeType: `audio/${audioFormat}`
              }],
              metadata: { ...baseMetadata, text: '', transcript: '', tts: ttsMetadata }
            });

          } else {
            try {
              console.log(`🎤 TTS start seg=${i + 1}/${structured.segments.length} len=${seg.content.length} voiceId=${promptDoc?.voiceId || ''} modelId=${promptDoc?.voiceModelId || ''}`);
              const uploadRes = await elevenLabsService.textToSpeechAndUpload(seg.content, {
                voiceId: promptDoc?.voiceId || undefined,
                modelId: promptDoc?.voiceModelId || undefined,
              }, { maxRetries: 2, timeoutInSeconds: 60 });
              console.log('🎧 TTS result payload', { localBytes: uploadRes?.local?.bytes, localUrl: uploadRes?.local?.url, cloudUrl: uploadRes?.cloudinary?.url, publicId: uploadRes?.cloudinary?.publicId, format: uploadRes?.cloudinary?.format, size: uploadRes?.cloudinary?.size, error: uploadRes?.error });
              const audioUrl = uploadRes?.cloudinary?.url || uploadRes?.local?.url || '';
              const appUrl = (process.env.APP_URL || '').replace(/\/+$/, '');
              const fullAudioUrl = /^https?:\/\//.test(audioUrl) ? audioUrl : (appUrl ? `${appUrl}${audioUrl}` : audioUrl);
              const audioSize = uploadRes?.cloudinary?.size || uploadRes?.local?.bytes || undefined;
              const audioFormat = uploadRes?.cloudinary?.format || 'mp3';

              const ttsMetadata = {
                provider: uploadRes?.tts?.provider || 'elevenlabs',
                voiceId: uploadRes?.tts?.voiceId || promptDoc?.voiceId || undefined,
                modelId: uploadRes?.tts?.modelId || promptDoc?.voiceModelId || undefined,
                outputFormat: uploadRes?.tts?.outputFormat || undefined,
                container: uploadRes?.tts?.container || undefined,
                sampleRateHz: uploadRes?.tts?.sampleRateHz || undefined,
                bitrateKbps: uploadRes?.tts?.bitrateKbps || undefined,
                durationSeconds: uploadRes?.tts?.durationSeconds ?? uploadRes?.local?.durationSeconds ?? undefined,
                durationSource: uploadRes?.tts?.durationSource ?? uploadRes?.local?.durationSource ?? undefined,
                sizeBytes: audioSize,
                format: audioFormat,
                url: fullAudioUrl,
                localUrl: uploadRes?.local?.url || undefined,
                cloudUrl: uploadRes?.cloudinary?.url || undefined,
                publicId: uploadRes?.cloudinary?.publicId || undefined,
              };
              if (!fullAudioUrl) {
                aiMessage = new Message({
                  matchId,
                  senderId: botId,
                  receiverId: senderId,
                  content: seg.content,
                  messageType: 'text',
                  isDelivered: true,
                  deliveredAt: new Date(),
                  metadata: { ...baseMetadata, tts: ttsMetadata }
                });
              } else {
                aiMessage = new Message({
                  matchId,
                  senderId: botId,
                  receiverId: senderId,
                  content: fullAudioUrl,
                  messageType: 'voice',
                  isDelivered: true,
                  deliveredAt: new Date(),
                  attachments: [{
                    type: 'audio',
                    url: fullAudioUrl,
                    text: seg.content,
                    filename: uploadRes?.cloudinary?.publicId || undefined,
                    size: audioSize,
                    mimeType: `audio/${audioFormat}`
                  }],
                  metadata: { ...baseMetadata, text: seg.content, transcript: seg.content, tts: ttsMetadata }
                });
              }
            } catch (ttsErr) {
              console.error('❌ TTS error', ttsErr);
              aiMessage = new Message({
                matchId,
                senderId: botId,
                receiverId: senderId,
                content: seg.content,
                messageType: 'text',
                isDelivered: true,
                deliveredAt: new Date(),
                metadata: {
                  ...baseMetadata,
                  tts: {
                    provider: 'elevenlabs',
                    voiceId: promptDoc?.voiceId || undefined,
                    modelId: promptDoc?.voiceModelId || undefined,
                  },
                  ttsError: String(ttsErr?.message || ttsErr)
                }
              });
            }
          }
        } else {
          aiMessage = new Message({
            matchId,
            senderId: botId,
            receiverId: senderId,
            content: seg.content,
            messageType: (seg.type || 'text'),
            isDelivered: true,
            deliveredAt: new Date(),
            metadata: baseMetadata
          });
        }

        await aiMessage.save();
        console.log(`✅ Segment saved: messageId=${aiMessage._id}`)

        await Match.findByIdAndUpdate(matchId, {
          lastMessage: {
            content: aiMessage.content,
            senderId: aiMessage.senderId,
            sentAt: aiMessage.createdAt
          },
          lastMessageAt: aiMessage.createdAt
        });

        if (socketManager) {
          const senderSocketId = socketManager.connectedUsers?.get(senderId.toString());
          if (senderSocketId) {
            socketManager.io.to(senderSocketId).emit('message_created', aiMessage);
            console.log(`📡 Socket emit message_created to senderSocketId=${senderSocketId}`)
            socketManager.io.to(senderSocketId).emit('typing_stop', {
              userId: botId,
              matchId: matchId,
              receiverId: senderId,
              isTyping: false
            });
          }
        }

        try {
          await sendNewMessageNotification(
            botId,
            senderId,
            seg.content,
            matchId,
            (seg.type || 'text')
          );
          console.log(`🔔 Push notification sent for segment type=${seg.type}`)
        } catch (notificationError) {
          console.error('❌ Push error for segment:', notificationError);
        }

        const readingDelay = Math.random() * 1500 + 500;
        setTimeout(async () => {
          try {
            aiMessage.isRead = true;
            aiMessage.readAt = new Date();
            await aiMessage.save();
            if (socketManager) {
              const senderSocketId = socketManager.connectedUsers?.get(senderId.toString());
              if (senderSocketId) {
                socketManager.io.to(senderSocketId).emit('message_updated', aiMessage);
                console.log(`📖 Segment read updated: messageId=${aiMessage._id}`)
              }
            }
          } catch (_) { }
        }, readingDelay);

        if (i < structured.segments.length - 1 && socketManager) {
          const senderSocketId = socketManager.connectedUsers?.get(senderId.toString());
          if (senderSocketId) {
            socketManager.io.to(senderSocketId).emit('typing_start', {
              userId: botId,
              matchId: matchId,
              receiverId: senderId,
              isTyping: true
            });
            console.log(`✍️ Typing start for next segment on socketId=${senderSocketId}`)
          }
        }
      }

      if (structured.shouldBlock === true) {
        await new Promise(r => setTimeout(r, 1500));
        try {
          const match = await Match.findById(matchId);
          if (match) {
            const botUserFull = await User.findById(botId).select('name profileImages other deviceLocale pushToken deviceTokens blockedUsers');
            const otherUserFull = await User.findById(senderId).select('name profileImages other deviceLocale pushToken deviceTokens blockedUsers');

            if (botUserFull && otherUserFull) {
              const botAlreadyBlocked = Array.isArray(botUserFull.blockedUsers) && botUserFull.blockedUsers.some(id => id.toString() === otherUserFull._id.toString());
              if (!botAlreadyBlocked) {
                botUserFull.blockedUsers = Array.isArray(botUserFull.blockedUsers) ? botUserFull.blockedUsers : [];
                botUserFull.blockedUsers.push(otherUserFull._id);
                await botUserFull.save({ validateBeforeSave: false });
              }

              const hasBlockEntry = (Array.isArray(match.blocks) ? match.blocks : []).some(b => b.blockedBy?.toString() === botUserFull._id.toString() && b.blockedUser?.toString() === otherUserFull._id.toString());
              if (!hasBlockEntry) {
                match.blocks = Array.isArray(match.blocks) ? match.blocks : [];
                match.blocks.push({
                  blockedBy: botUserFull._id,
                  blockedUser: otherUserFull._id,
                  blockedAt: new Date()
                });
              }

              await match.save();

              const otherLocale = getUserLocale(otherUserFull);
              const title = getLocalizedText('user_blocked_title', otherLocale);
              const body = getLocalizedText('user_blocked_body_named', otherLocale, { name: botUserFull.name || 'Speedy' });

              try {
                const msg = await Message.create({
                  matchId: match._id,
                  senderId: botUserFull._id,
                  receiverId: otherUserFull._id,
                  content: body,
                  messageType: 'user_blocked',
                  metadata: { systemEvent: 'block' }
                });

                const socketManager2 = getSocketManager();
                if (socketManager2) {
                  try {
                    socketManager2.sendToUser(otherUserFull._id.toString(), 'message_created', msg);
                    socketManager2.sendToUser(botUserFull._id.toString(), 'message_created', msg);
                  } catch (_) { }
                }
              } catch (_) { }

              try {
                await Notification.createMessageNotification(otherUserFull._id, botUserFull, body, 'user_blocked');
              } catch (_) { }

              try {
                await sendPushToUser(otherUserFull._id, { title, body }, { type: 'message', category: 'user_blocked' });
              } catch (_) { }
            }
          }
        } catch (blockErr) {
          console.error('❌ Error auto-blocking user via AI flag:', blockErr);
        }
      }

      return { success: true };

    } catch (error) {
      console.error(`❌ Error in sendAIBotResponse:`, error);

      // Hata durumunda typing stop eventi gönder
      const socketManager = getSocketManager();
      if (socketManager) {
        const senderSocketId = socketManager.connectedUsers?.get(senderId.toString());
        if (senderSocketId) {
          socketManager.io.to(senderSocketId).emit('typing_stop', {
            userId: botId,
            matchId: matchId,
            receiverId: senderId,
            isTyping: false
          });
          console.log(`⌨️ Typing stop event sent (AI error) to user ${senderId}`);
        }
      }

      return { success: false, error: error.message };
    }
  }

  // Scenario mesajı gönder
  async sendScenarioMessage(botId, userId, messageData, scenarioId, scenarioName) {
    try {
      // Bot kullanıcısını al
      const botUser = await User.findById(botId);
      if (!botUser) {
        console.error(`❌ Bot user not found: ${botId}`);
        return { success: false, error: 'Bot user not found' };
      }

      // Hedef kullanıcıyı al
      const targetUser = await User.findById(userId);
      if (!targetUser) {
        console.error(`❌ Target user not found: ${userId}`);
        return { success: false, error: 'Target user not found' };
      }

      try {
        const existingMatch = await Match.findMatchBetweenUsers(botId, userId);
        if (existingMatch && Array.isArray(existingMatch.blocks)) {

          if (existingMatch.blocks.length > 0) {
            return { success: false, error: 'Messaging blocked' };
          }
        }
      } catch (e) {
        console.error('Block check error (scenario):', e);
      }

      // Mesaj içeriğini al - messageData.type'a göre
      let messageContent;
      if (messageData.type === 'text') {
        messageContent = messageData.content;
      } else {
        // messageData.type text değilse imageUrls arrayinden ilkini content olarak ata
        messageContent = messageData.imageUrls && messageData.imageUrls.length > 0
          ? messageData.imageUrls[0]
          : messageData.content;
      }

      if (!messageContent) {
        console.error(`❌ No message content found in messageData`);
        return { success: false, error: 'No message content' };
      }

      // Kullanıcı bilgileriyle placeholder'ları değiştir - sadece messageData.type text ise
      let processedContent = messageContent;


      try {
        // %isim% placeholder'ını değiştir - sadece ilk adı kullan
        if (processedContent.includes('%isim%')) {
          const firstName = extractFirstName(targetUser.name);
          processedContent = processedContent.replace(/%isim%/g, firstName);
        }


        if (processedContent.includes('%sehir%')) {
          let userCity = '';
          if (targetUser.location && targetUser.location.coordinates) {
            try {
              userCity = await getCityFromUserLocation(targetUser.location);
            } catch (error) {
              console.error('Error getting city from location:', error);
              userCity = '';
            }
          } else if (targetUser.ipInfo && targetUser.ipInfo.city && targetUser.ipInfo.city !== 'Unknown' && targetUser.ipInfo.city !== 'Local') {
            userCity = targetUser.ipInfo.city;
          }
          processedContent = processedContent.replace(/%sehir%/g, userCity);
        }

        // %yas% placeholder'ını değiştir - birthDate'den hesapla
        if (processedContent.includes('%yas%')) {
          let userAge = 'Bilinmeyen yaş';
          if (targetUser.birthDate) {
            const calculatedAge = calculateAge(targetUser.birthDate);
            if (calculatedAge !== null) {
              userAge = calculatedAge;
            }
          }
          processedContent = processedContent.replace(/%yas%/g, userAge);
        }

        // %burc% placeholder'ını değiştir - birthDate'den hesapla
        if (processedContent.includes('%burc%')) {
          let userZodiac = 'Bilinmeyen burç';
          if (targetUser.birthDate) {
            const calculatedZodiac = calculateZodiacSign(targetUser.birthDate);
            if (calculatedZodiac !== null) {
              userZodiac = calculatedZodiac;
            }
          }
          processedContent = processedContent.replace(/%burc%/g, userZodiac);
        }



      } catch (error) {
        console.error(`❌ Error during placeholder replacement for user ${userId}:`, error);
        // Hata durumunda orijinal içeriği kullan
        processedContent = messageContent;
      }

      let processedCaption = null;
      if (messageData.type !== 'text' && messageData.content && messageData.content.trim() !== '') {
        processedCaption = messageData.content;
        try {
          if (processedCaption.includes('%isim%')) {
            const firstName = extractFirstName(targetUser.name);
            processedCaption = processedCaption.replace(/%isim%/g, firstName);
          }
          if (processedCaption.includes('%sehir%')) {
            let userCity = '';
            if (targetUser.location && targetUser.location.coordinates) {
              try {
                userCity = await getCityFromUserLocation(targetUser.location);
              } catch (error) {
                userCity = '';
              }
            } else if (targetUser.ipInfo && targetUser.ipInfo.city && targetUser.ipInfo.city !== 'Unknown' && targetUser.ipInfo.city !== 'Local') {
              userCity = targetUser.ipInfo.city;
            }
            processedCaption = processedCaption.replace(/%sehir%/g, userCity);
          }
          if (processedCaption.includes('%yas%')) {
            let userAge = 'Bilinmeyen yaş';
            if (targetUser.birthDate) {
              const calculatedAge = calculateAge(targetUser.birthDate);
              if (calculatedAge !== null) {
                userAge = calculatedAge;
              }
            }
            processedCaption = processedCaption.replace(/%yas%/g, userAge);
          }
          if (processedCaption.includes('%burc%')) {
            let userZodiac = 'Bilinmeyen burç';
            if (targetUser.birthDate) {
              const calculatedZodiac = calculateZodiacSign(targetUser.birthDate);
              if (calculatedZodiac !== null) {
                userZodiac = calculatedZodiac;
              }
            }
            processedCaption = processedCaption.replace(/%burc%/g, userZodiac);
          }
        } catch (_) {
          processedCaption = messageData.content;
        }
      }


      // Bu iki kullanıcı arasında match var mı kontrol et
      let match = await Match.findMatchBetweenUsers(botId, userId);

      if (!match) {
        // Match yoksa yeni match oluştur

        match = new Match({
          senderId: botId,
          receiverId: userId,
          status: 'matched',
          isMatched: true,
          matchedAt: new Date(),
          chatLifetime: new Date(Date.now() + CHAT_LIFETIME_MS), // 6 hours
          chatStartedAt: new Date(),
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
        });
        await match.save();

      } else {

      }

      // Mesaj oluştur
      let messageType = messageData.type || 'text';
      if (messageType === 'audio') {
        messageType = 'voice';
      }

      const message = new Message({
        senderId: botId,
        receiverId: userId,
        matchId: match._id,
        content: processedContent.trim(), // Placeholder'ları değiştirilmiş içeriği kullan
        messageType: messageType,
        metadata: {
          isScenarioMessage: true,
          scenarioId: scenarioId,
          scenarioName: scenarioName,
          messageOrder: messageData.order || 0,
          ...(messageData.singleSend && messageData.singleSend !== null && messageData.singleSend !== undefined && messageData.singleSend !== false && { viewOnce: true }),
          // messageData.type text değilse ve messageData.content boş değilse text parametresi ekle
          ...(messageData.type !== 'text' && processedCaption && processedCaption.trim() !== '' && { text: processedCaption.trim() })
        },
        isDelivered: true,
        deliveredAt: new Date(),
      });

      await message.save();


      // Bot kullanıcısının lastSeen'ini güncelle
      botUser.lastSeen = new Date();
      await botUser.save();


      // Match'in son mesaj bilgilerini güncelle ve chatLifetime'ı 5 dakika arttır
      match.lastMessage = {
        content: messageContent.trim(),
        senderId: botId,
        sentAt: new Date()
      };
      match.lastMessageAt = new Date();

      // ChatLifetime'ı 6 hours olarak ayarla
      if (match.chatLifetime) {
        match.chatLifetime = new Date(Date.now() + CHAT_LIFETIME_MS);
      } else {
        // Eğer chatLifetime yoksa şu andan itibaren 6 saat ekle
        match.chatLifetime = new Date(Date.now() + CHAT_LIFETIME_MS);
      }

      await match.save();


      // Socket ile typing ve mesaj gönderimi
      const socketManager = getSocketManager();
      if (socketManager) {
        const receiverSocketId = socketManager.connectedUsers?.get(userId.toString());
        if (receiverSocketId) {
          // Typing start emit et
          socketManager.io.to(receiverSocketId).emit('typing_start', {
            matchId: match._id.toString(),
            userId: botId.toString(),
            receiverId: userId.toString()
          });


          // Mesaj uzunluğuna göre dinamik delay hesapla (minimum 1 saniye, maksimum 5 saniye)
          const messageLength = messageContent.length;
          const baseDelay = 1000; // 1 saniye
          const charDelay = 50; // Her karakter için 50ms
          const maxDelay = 5000; // Maksimum 5 saniye
          const typingDelay = Math.min(baseDelay + (messageLength * charDelay), maxDelay);

          // Delay sonrası typing stop ve mesaj gönder
          setTimeout(async () => {
            // Typing stop emit et
            socketManager.io.to(receiverSocketId).emit('typing_stop', {
              matchId: match._id.toString(),
              userId: botId.toString(),
              receiverId: userId.toString()
            });


            socketManager.io.to(receiverSocketId).emit('message_created', message);

            try {
              let notificationContent = processedContent.trim();
              if (messageData.type !== 'text') {
                const { getLocalizedText, getUserLocale } = require('../utils/localization');
                const receiverLocale = getUserLocale(targetUser);
                switch (messageData.type) {
                  case 'image':
                    notificationContent = getLocalizedText('new_image_message_body', receiverLocale);
                    break;
                  case 'video':
                    notificationContent = getLocalizedText('new_video_message_body', receiverLocale);
                    break;
                  case 'audio':
                  case 'voice':
                    notificationContent = getLocalizedText('new_voice_message_body', receiverLocale);
                    break;
                  default:
                    notificationContent = processedContent.trim();
                    break;
                }
              }
              await sendNewMessageNotification(
                botId,
                userId,
                notificationContent,
                match._id,
                messageData.type || 'text'
              );
            } catch (notificationError) {
              console.error('❌ Error sending push notification:', notificationError);
            }

          }, typingDelay);
        } else {
          try {
            let notificationContent = processedContent.trim();
            if (messageData.type !== 'text') {
              const { getLocalizedText, getUserLocale } = require('../utils/localization');
              const receiverLocale = getUserLocale(targetUser);
              switch (messageData.type) {
                case 'image':
                  notificationContent = getLocalizedText('new_image_message_body', receiverLocale);
                  break;
                case 'video':
                  notificationContent = getLocalizedText('new_video_message_body', receiverLocale);
                  break;
                case 'audio':
                case 'voice':
                  notificationContent = getLocalizedText('new_voice_message_body', receiverLocale);
                  break;
                default:
                  notificationContent = processedContent.trim();
                  break;
              }
            }
            await sendNewMessageNotification(
              botId,
              userId,
              notificationContent,
              match._id,
              messageData.type || 'text'
            );
          } catch (notificationError) {
            console.error('❌ Error sending push notification:', notificationError);
          }
        }
      }



      return { success: true, message: message, match: match };

    } catch (error) {

      return { success: false, error: error.message };
    }
  }

  async createAIMessageResponseTrigger(matchId, botId, senderId, originalMessageId, context) {
    try {
      // Check if match has a promptId assigned
      const match = await Match.findById(matchId).populate('promptId');
      let delaySeconds = 120; // Default 2 minutes (120 seconds)

      if (match && match.promptId && match.promptId.seconds) {
        // Use prompt's seconds value if available
        delaySeconds = match.promptId.seconds;

      } else {

      }

      const triggerTime = new Date();
      triggerTime.setSeconds(triggerTime.getSeconds() + delaySeconds);

      // Aynı kullanıcı-bot-match üçlüsü için bekleyen veya işlenen tetikleyicileri kontrol et
      const pendingFilter = {
        type: 'ai_message_response',
        userId: senderId,
        status: 'pending',
        'data.matchId': matchId,
        'data.botId': botId
      };

      const processingFilter = {
        type: 'ai_message_response',
        userId: senderId,
        status: 'processing',
        'data.matchId': matchId,
        'data.botId': botId
      };

      // Eğer zaten processing durumunda bir tetikleyici varsa, yenisini oluşturma
      const processingExisting = await Trigger.findOne(processingFilter);
      if (processingExisting) {

        return processingExisting;
      }

      // Bekleyen tetikleyicileri bul (aynı kullanıcı-bot-match için)
      const existingPendingTriggers = await Trigger.find(pendingFilter).sort({ scheduledAt: 1 });

      if (existingPendingTriggers && existingPendingTriggers.length > 0) {
        // En eski bekleyen tetikleyiciyi yeniden zamanla ve son mesajı referans alacak şekilde güncelle
        const triggerToUpdate = existingPendingTriggers[0];
        triggerToUpdate.scheduledAt = triggerTime;
        triggerToUpdate.data = {
          ...(triggerToUpdate.data || {}),
          matchId: matchId,
          botId: botId,
          senderId: senderId,
          originalMessageId: originalMessageId,
          context: context || null
        };
        await triggerToUpdate.save();

        // Varsa diğer bekleyen duplicate tetikleyicileri iptal et
        const duplicateCount = existingPendingTriggers.length - 1;
        if (duplicateCount > 0) {
          for (let i = 1; i < existingPendingTriggers.length; i++) {
            const dup = existingPendingTriggers[i];
            dup.status = 'cancelled';
            dup.lastError = 'Duplicate ai_message_response trigger cancelled';
            await dup.save();

          }
        }


        return triggerToUpdate;
      }

      // Bekleyen tetikleyici yoksa yeni oluştur
      const triggerData = {
        userId: senderId, // Trigger'ı alan kullanıcı
        type: 'ai_message_response',
        scheduledAt: triggerTime,
        data: {
          matchId: matchId,
          botId: botId,
          senderId: senderId,
          originalMessageId: originalMessageId,
          context: context || null
        }
      };

      const trigger = new Trigger(triggerData);
      await trigger.save();


      return trigger;
    } catch (error) {
      console.error('❌ Error creating AI message response trigger:', error);
      throw error;
    }
  }

  // Özel tetikleme oluştur
  async createCustomTrigger(triggerData) {
    try {
      const trigger = new Trigger(triggerData);
      await trigger.save();


      return trigger;
    } catch (error) {
      console.error('❌ Error creating custom trigger:', error);
      throw error;
    }
  }

  // Tetikleme iptal et
  async cancelTrigger(triggerId) {
    try {
      const trigger = await Trigger.findById(triggerId);
      if (!trigger) {
        throw new Error('Trigger not found');
      }

      trigger.status = 'cancelled';
      await trigger.save();


      return trigger;
    } catch (error) {
      console.error(`❌ Error cancelling trigger ${triggerId}:`, error);
      throw error;
    }
  }

  // Servis durumunu getir
  getStatus() {
    return {
      isRunning: this.isRunning,
      processingQueueSize: this.processingQueue.size,
      activeWorkers: this.activeWorkers,
      maxConcurrency: this.maxConcurrency
    };
  }

  isRunning() {
    return this.isRunning;
  }

  async getStats() {
    const [pending, processing, completed, failed] = await Promise.all([
      Trigger.countDocuments({ status: 'pending' }),
      Trigger.countDocuments({ status: 'processing' }),
      Trigger.countDocuments({ status: 'completed' }),
      Trigger.countDocuments({ status: 'failed' })
    ]);
    return {
      pending,
      processing,
      completed,
      failed,
      activeWorkers: this.activeWorkers,
      maxConcurrency: this.maxConcurrency
    };
  }

  /**
   * Kaçırdıklarım beğeni gönderme fonksiyonu
   * Kullanıcıya rastgele bir beğeni botundan beğeni gönderir
   * @param {string} userId - Hedef kullanıcı ID'si
   * @returns {Promise<Object>} İşlem sonucu
   */
  async sendMissedConnectionsLike(userId) {
    try {


      // Remote config'den beğeni aralığını al
      const intervalMinutes = 5;

      // Hedef kullanıcıyı al
      const targetUser = await User.findById(userId);
      if (!targetUser) {
        console.log(`❌ Target user not found: ${userId}`);
        return { success: false, error: 'Target user not found' };
      }

      // Beğeni botu seç (güvenlik kontrolleri ile)
      const likeBot = await this.selectLikeBot(userId);
      if (!likeBot) {
        // // Yeni trigger oluştur (bir sonraki döngü için)
        await this.scheduleNextMissedConnectionsLike(userId, intervalMinutes);
        return { success: false, error: 'No suitable like bot found' };
      }

      // selectLikeBot fonksiyonu zaten eşleşmemiş botları seçiyor, 
      // bu yüzden burada tekrar kontrol etmeye gerek yok

      // Yeni match oluştur
      const match = new Match({
        senderId: likeBot._id,
        receiverId: userId,
        interactions: {
          sender: {
            liked: true,
            likedAt: new Date()
          },
          receiver: {
            liked: false
          }
        },
        status: 'pending',
        isMatched: false
      });

      // Mesafe hesapla (eğer her iki kullanıcının da lokasyonu varsa)
      if (likeBot.location && targetUser.location &&
        likeBot.location.lat && likeBot.location.long &&
        targetUser.location.lat && targetUser.location.long) {
        try {
          const { calculateDistance } = require('../utils/geoUtils');
          match.distance = calculateDistance(
            { latitude: likeBot.location.lat, longitude: likeBot.location.long },
            { latitude: targetUser.location.lat, longitude: targetUser.location.long }
          );
        } catch (error) {
          console.log('Distance calculation skipped for missed connections like:', error.message);
        }
      }

      // Ortak ilgi alanlarını bul
      if (likeBot.interests && targetUser.interests) {
        match.commonInterests = likeBot.interests.filter(
          interest => targetUser.interests.includes(interest)
        );
      }

      await match.save();

      // Beğeni bildirimi oluştur
      await Notification.createLikeNotification(userId, likeBot);

      // Bot'un lastSeen'ini güncelle
      likeBot.lastSeen = new Date();


      await Promise.all([
        likeBot.save({ validateBeforeSave: false }),
        targetUser.save({ validateBeforeSave: false })
      ]);

      // Socket bildirimi gönder
      const socketManager = getSocketManager();
      if (socketManager) {
        // Match objesini senderId ile populate et (tüm user bilgileri)
        await match.populate('senderId');
        socketManager.sendToUser(userId.toString(), 'match_created', match);
      }



      // Bir sonraki trigger'ı zamanla
      await this.scheduleNextMissedConnectionsLike(userId, intervalMinutes);

      return {
        success: true,
        message: 'Missed connections like sent successfully',
        data: {
          botId: likeBot._id,
          botName: likeBot.name,
          matchId: match._id
        }
      };

    } catch (error) {
      console.error(`❌ Error sending missed connections like for user ${userId}:`, error);

      // Hata durumunda da bir sonraki trigger'ı zamanla
      try {
        const intervalMinutes = 5;
        await this.scheduleNextMissedConnectionsLike(userId, intervalMinutes);
      } catch (scheduleError) {
        console.error('Error scheduling next missed connections like:', scheduleError);
      }

      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Beğeni botu seçimi (güvenlik kontrolleri ile)
   * @param {string} userId - Hedef kullanıcı ID'si
   * @returns {Promise<Object|null>} Seçilen beğeni botu veya null
   */
  async selectLikeBot(userId) {
    try {
      // Hedef kullanıcıyı al
      const targetUser = await User.findById(userId);
      if (!targetUser) {
        return null;
      }

      // Beğeni botu kriterleri
      const botCriteria = {
        other: true, // Bot kullanıcı
        'otherConfig.isLikeBot': true // Beğeni botu olarak işaretlenmiş
      };

      const userLocale = targetUser?.ipInfo?.countryLocale || targetUser?.deviceLocale || 'en';
      botCriteria.$or = [
        { deviceLocale: userLocale },
      ];

      // Engellenen botları hariç tut
      if (targetUser.blockedUsers && targetUser.blockedUsers.length > 0) {
        botCriteria._id = { $nin: targetUser.blockedUsers };
      }

      // Önceden etkileşime girilen botları hariç tut (Match tablosundan)
      const existingMatches = await Match.find({
        $or: [
          { senderId: userId },
          { receiverId: userId }
        ]
      });

      // Bu kullanıcı ile etkileşime girmiş tüm bot ID'lerini topla
      const excludedBotIds = [];
      existingMatches.forEach(match => {
        if (match.senderId.toString() !== userId.toString()) {
          excludedBotIds.push(match.senderId);
        }
        if (match.receiverId.toString() !== userId.toString()) {
          excludedBotIds.push(match.receiverId);
        }
      });

      if (excludedBotIds.length > 0) {
        if (botCriteria._id) {
          botCriteria._id.$nin = [...botCriteria._id.$nin, ...excludedBotIds];
        } else {
          botCriteria._id = { $nin: excludedBotIds };
        }
      }

      let availableBots = await User.aggregate([
        { $match: botCriteria },
        { $sample: { size: 1 } }
      ]);

      if (!availableBots || availableBots.length === 0) {
        if (userLocale !== 'en') {
          const fallbackCriteria = { ...botCriteria, $or: [{ deviceLocale: 'en' }] };
          availableBots = await User.aggregate([
            { $match: fallbackCriteria },
            { $sample: { size: 1 } }
          ]);
          if (!availableBots || availableBots.length === 0) {
            return null;
          }
        } else {
          return null;
        }
      }

      // Mongoose document olarak döndür
      const botUser = await User.findById(availableBots[0]._id);
      return botUser;

    } catch (error) {
      console.error('Error selecting like bot:', error);
      return null;
    }
  }

  /**
   * Bir sonraki kaçırdıklarım beğeni trigger'ını zamanla
   * @param {string} userId - Kullanıcı ID'si
   * @param {number} intervalMinutes - Aralık (dakika) - kullanılmıyor, rastgele aralık hesaplanıyor
   */
  async scheduleNextMissedConnectionsLike(userId, intervalMinutes = 5) {
    try {
      const now = new Date();
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const baseMin = 30;
      const baseMax = 60;
      const multiplier = 2;
      const backoffMax = 120;
      const dailyMax = 1;
      const pauseMinutes = 240;

      const recent = await Trigger.find({ userId, type: 'missed_connections_like' })
        .sort({ createdAt: -1 })
        .limit(20)
        .select('status createdAt');

      let consecutiveFailures = 0;
      for (const t of recent) {
        if (t.status === 'failed') consecutiveFailures += 1; else break;
      }

      const failCountToday = await Trigger.countDocuments({
        userId,
        type: 'missed_connections_like',
        status: 'failed',
        createdAt: { $gte: oneDayAgo }
      });

      let intervalToUse;
      if (failCountToday >= dailyMax) {
        intervalToUse = pauseMinutes;
      } else if (consecutiveFailures > 0) {
        const computed = Math.min(backoffMax, Math.ceil(baseMin * Math.pow(multiplier, consecutiveFailures)));
        const jitter = 0.8 + Math.random() * 0.4;
        intervalToUse = Math.max(baseMin, Math.floor(computed * jitter));
      } else {
        intervalToUse = Math.floor(Math.random() * (baseMax - baseMin + 1)) + baseMin;
      }

      const nextScheduleTime = new Date(now.getTime() + intervalToUse * 60 * 1000);

      const existingPending = await Trigger.findOne({
        userId,
        type: 'missed_connections_like',
        status: 'pending',
        scheduledAt: { $gt: now }
      }).sort({ scheduledAt: 1 });

      if (existingPending) {
        if (nextScheduleTime < existingPending.scheduledAt) {
          existingPending.scheduledAt = nextScheduleTime;
          existingPending.data = {
            ...(existingPending.data || {}),
            isRecurring: true,
            intervalMinutes: intervalToUse,
            backoffFailures: consecutiveFailures
          };
          await existingPending.save();
        }
        return;
      }

      const nextTrigger = new Trigger({
        type: 'missed_connections_like',
        userId,
        scheduledAt: nextScheduleTime,
        data: {
          isRecurring: true,
          intervalMinutes: intervalToUse,
          backoffFailures: consecutiveFailures
        }
      });

      await nextTrigger.save();


    } catch (error) {
      console.error('Error scheduling next missed connections like:', error);
    }
  }

  /**
   * Eşleşmemiş bot seçimi (otomatik senaryo için)
   * @param {string} userId - Hedef kullanıcı ID'si
   * @returns {Promise<Object|null>} Seçilen bot veya null
   */
  async selectUnmatchedBot(userId) {
    try {
      // Hedef kullanıcıyı al
      const targetUser = await User.findById(userId);
      if (!targetUser) {
        return null;
      }

      // Bot kriterleri
      const botCriteria = {
        other: true // Bot kullanıcı
      };

      // Engellenen botları hariç tut
      if (targetUser.blockedUsers && targetUser.blockedUsers.length > 0) {
        botCriteria._id = { $nin: targetUser.blockedUsers };
      }

      // Önceden etkileşime girilen botları hariç tut (Match tablosundan)
      const existingMatches = await Match.find({
        $or: [
          { senderId: userId },
          { receiverId: userId }
        ]
      });

      // Bu kullanıcı ile etkileşime girmiş tüm bot ID'lerini topla
      const excludedBotIds = [];
      existingMatches.forEach(match => {
        if (match.senderId.toString() !== userId.toString()) {
          excludedBotIds.push(match.senderId);
        }
        if (match.receiverId.toString() !== userId.toString()) {
          excludedBotIds.push(match.receiverId);
        }
      });

      if (excludedBotIds.length > 0) {
        if (botCriteria._id) {
          botCriteria._id.$nin = [...botCriteria._id.$nin, ...excludedBotIds];
        } else {
          botCriteria._id = { $nin: excludedBotIds };
        }
      }

      // Rastgele bot seç
      const availableBots = await User.aggregate([
        { $match: botCriteria },
        { $sample: { size: 1 } }
      ]);

      if (!availableBots || availableBots.length === 0) {
        return null;
      }

      // Mongoose document olarak döndür
      const botUser = await User.findById(availableBots[0]._id);
      return botUser;

    } catch (error) {
      console.error('Error selecting unmatched bot:', error);
      return null;
    }
  }

  /**
   * Otomatik senaryo gönderme fonksiyonu
   * Kullanıcıya eşleşmemiş bir bottan otomatik senaryo gönderir
   * @param {string} userId - Hedef kullanıcı ID'si
   * @returns {Promise<Object>} İşlem sonucu
   */
  async sendAutomaticScenario(userId) {
    try {


      // Remote config'den senaryo aralığını al
      const remoteConfigService = require('./remoteConfigService');
      const intervalMinutes = 20;

      // Hedef kullanıcıyı al
      const targetUser = await User.findById(userId);
      if (!targetUser) {
        console.log(`❌ Target user not found: ${userId}`);
        return { success: false, error: 'Target user not found' };
      }

      // Kullanıcının deviceLocale bilgisini al
      const userLocale = targetUser?.ipInfo?.countryLocale || targetUser?.deviceLocale || 'en';
      const isPremium = targetUser?.subscribeStatus && targetUser.subscribeStatus !== 'None';
      const userAgeMinutes = Math.floor((Date.now() - new Date(targetUser.createdAt).getTime()) / (60 * 1000));

      // Bu kullanıcı için daha önce tamamlanmış automatic_scenario_trigger'ları bul
      const completedTriggers = await Trigger.find({
        userId: userId,
        type: 'automatic_scenario_trigger',
        status: 'completed',
        'data.scenarioId': { $exists: true }
      }).select('data.scenarioId');

      // Tamamlanmış senaryo ID'lerini çıkar
      const completedScenarioIds = completedTriggers.map(trigger => trigger.data.scenarioId).filter(id => id);

      // Bu kullanıcı ile daha önce etkileşime girmiş bot ID'lerini bul (Match tablosundan)
      const existingMatches = await Match.find({
        $or: [
          { senderId: userId },
          { receiverId: userId }
        ]
      });

      // Bu kullanıcı ile etkileşime girmiş tüm bot ID'lerini topla
      const excludedBotIds = [];
      existingMatches.forEach(match => {
        if (match.senderId.toString() !== userId.toString()) {
          excludedBotIds.push(match.senderId);
        }
        if (match.receiverId.toString() !== userId.toString()) {
          excludedBotIds.push(match.receiverId);
        }
      });

      // İlk önce kullanıcının locale'ine uygun senaryoyu bul (userIds boş olmayan, tamamlanmamış ve etkileşim kurmamış bot içeren)
      let scenarios = await Scenario.find({
        type: "automatic_scenario_triggers",
        locale: userLocale,
        active: true,
        premiumOnly: !!isPremium,
        userIds: {
          $exists: true,
          $ne: [],
          $not: { $size: 0 },
          $nin: excludedBotIds
        },
        _id: { $nin: completedScenarioIds }
      });

      // Eğer kullanıcının locale'inde senaryo bulunamazsa, "en" ile tekrar dene
      if (scenarios.length === 0 && userLocale !== 'en') {

        scenarios = await Scenario.find({
          type: "automatic_scenario_triggers",
          locale: 'en',
          active: true,
          premiumOnly: !!isPremium,
          userIds: {
            $exists: true,
            $ne: [],
            $not: { $size: 0 },
            $nin: excludedBotIds
          },
          _id: { $nin: completedScenarioIds }
        });
      }

      if (scenarios.length === 0) {

        await this.scheduleNextAutomaticScenario(userId, intervalMinutes);
        return { success: false, error: 'No automatic scenarios available' };
      }

      // minutes gate: kullanıcının kayıt tarihinden itibaren gereken süre geçti mi?
      const withMinutes = scenarios.map(s => ({
        ...s.toObject(),
        minutesRequired: Number(s.minutes) || 0
      }));
      const eligible = withMinutes.filter(s => s.minutesRequired <= userAgeMinutes);
      if (eligible.length === 0) {
        // En erken uygun olacak senaryoya göre planla
        const remainingList = withMinutes
          .filter(s => s.minutesRequired > userAgeMinutes)
          .map(s => s.minutesRequired - userAgeMinutes);
        const minRemaining = remainingList.length > 0 ? Math.max(1, Math.min(...remainingList)) : intervalMinutes;
        await this.scheduleNextAutomaticScenario(userId, intervalMinutes, minRemaining);
        return { success: false, error: 'No scenarios eligible due to minutes gate' };
      }

      // Random senaryo seç (yalnızca uygunlar arasından)
      const randomScenario = eligible[Math.floor(Math.random() * eligible.length)];


      // Senaryonun userIds array'inden bot seç (genelde bir tane bot var)
      if (!randomScenario.userIds || randomScenario.userIds.length === 0) {
        console.log(`❌ No bot IDs found in scenario userIds: ${randomScenario._id}`);
        await this.scheduleNextAutomaticScenario(userId, intervalMinutes);
        return { success: false, error: 'No bot IDs in scenario' };
      }

      // İlk bot ID'sini al (genelde array'de tek bot var)
      const botId = randomScenario.userIds[0];


      // Bot'u veritabanından al
      const scenarioBot = await User.findById(botId);
      if (!scenarioBot) {
        console.log(`❌ Bot not found: ${botId}`);
        await this.scheduleNextAutomaticScenario(userId, intervalMinutes);
        return { success: false, error: 'Scenario bot not found' };
      }

      // Scenario messages için yeni triggerlar oluştur
      await this.createScenarioMessageTriggers(userId, randomScenario, scenarioBot._id);

      await scenarioBot.save({ validateBeforeSave: false });



      // Bir sonraki trigger'ı zamanla
      await this.scheduleNextAutomaticScenario(userId, intervalMinutes);

      return {
        success: true,
        scenarioId: randomScenario._id, // Senaryo ID'sini döndür
        message: 'Automatic scenario sent successfully',
        data: {
          botId: scenarioBot._id,
          botName: scenarioBot.name,
          scenarioId: randomScenario._id,
          scenarioName: randomScenario.name
        }
      };

    } catch (error) {
      console.error(`❌ Error sending automatic scenario for user ${userId}:`, error);

      // Hata durumunda da bir sonraki trigger'ı zamanla
      try {
        const remoteConfigService = require('./remoteConfigService');
        const intervalMinutes = await remoteConfigService.getValue('automatic_scenario_interval', 20);
        await this.scheduleNextAutomaticScenario(userId, intervalMinutes);
      } catch (scheduleError) {
        console.error('Error scheduling next automatic scenario:', scheduleError);
      }

      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Premium otomatik senaryo gönderme fonksiyonu
   * Premium kullanıcıya eşleşmemiş bir bottan otomatik senaryo gönderir
   * @param {string} userId - Hedef kullanıcı ID'si
   * @returns {Promise<Object>} İşlem sonucu
   */
  /**
   * Schedules all premium scenarios for a user after subscription
   * @param {string} userId - Target user ID
   */
  async schedulePremiumScenarios(userId) {
    try {
      const user = await User.findById(userId);
      if (!user) return;

      const userLocale = user.ipInfo?.countryLocale || user.deviceLocale || 'en';

      // Find all active premium scenarios for this locale
      let scenarios = await Scenario.find({
        type: "premium_scenario_triggers",
        locale: userLocale,
        active: true,
        premiumOnly: true
      });

      // Fallback to EN if none found
      if (scenarios.length === 0 && userLocale !== 'en') {
        scenarios = await Scenario.find({
          type: "premium_scenario_triggers",
          locale: 'en',
          active: true,
          premiumOnly: true
        });
      }

      if (scenarios.length === 0) {
        console.log(`No premium scenarios found for user ${userId} (locale: ${userLocale})`);
        return;
      }

      // Check existing scheduled/completed to avoid duplicates
      const existingTriggers = await Trigger.find({
        userId,
        type: 'premium_scenario_trigger'
      });

      const processedScenarioIds = existingTriggers
        .map(t => t.data?.scenarioId?.toString())
        .filter(id => id);

      const now = new Date();
      let scheduledCount = 0;

      for (const scenario of scenarios) {
        if (processedScenarioIds.includes(scenario._id.toString())) {
          continue;
        }

        const scheduledAt = new Date(now.getTime() + (scenario.minutes || 0) * 60000);

        const trigger = new Trigger({
          type: 'premium_scenario_trigger',
          userId,
          scheduledAt,
          data: { scenarioId: scenario._id }
        });

        await trigger.save();
        scheduledCount++;
      }

      console.log(`Scheduled ${scheduledCount} premium scenarios for user ${userId}`);

    } catch (error) {
      console.error('Error scheduling premium scenarios:', error);
    }
  }

  /**
   * Sends a specific premium scenario to a user
   * @param {string} userId - Target user ID
   * @param {string} scenarioId - Scenario ID to send
   */
  async sendSpecificPremiumScenario(userId, scenarioId) {
    try {
      const scenario = await Scenario.findById(scenarioId);
      if (!scenario) {
        return { success: false, error: 'Scenario not found' };
      }

      // Find existing matches to exclude matched bots
      const existingMatches = await Match.find({
        $or: [
          { senderId: userId },
          { receiverId: userId }
        ]
      });

      const excludedBotIds = [];
      existingMatches.forEach(match => {
        if (match.senderId.toString() !== userId.toString()) excludedBotIds.push(match.senderId.toString());
        if (match.receiverId.toString() !== userId.toString()) excludedBotIds.push(match.receiverId.toString());
      });

      // Filter available bots in scenario
      if (!scenario.userIds || scenario.userIds.length === 0) {
        return { success: false, error: 'No bot IDs in scenario' };
      }

      const availableBotIds = scenario.userIds.filter(botId => !excludedBotIds.includes(botId.toString()));

      if (availableBotIds.length === 0) {
        return { success: false, error: 'No unmatched bots available for this scenario' };
      }

      // Pick the first available bot
      const botId = availableBotIds[0];
      const bot = await User.findById(botId);

      if (!bot) {
        return { success: false, error: 'Bot user not found' };
      }

      // Create message triggers
      await this.createScenarioMessageTriggers(userId, scenario, bot._id);

      return { success: true };

    } catch (error) {
      console.error(`Error sending specific premium scenario ${scenarioId} to ${userId}:`, error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Bir sonraki otomatik senaryo trigger'ını zamanla
   * @param {string} userId - Kullanıcı ID'si
   * @param {number} intervalMinutes - Aralık (dakika) - kullanılmıyor, rastgele aralık hesaplanıyor
   */
  async scheduleNextAutomaticScenario(userId, intervalMinutes = 20, overrideMinutes = null) {
    try {
      const now = new Date();
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

      const baseMin = 5;
      const baseMax = 15;
      const multiplier = 2;
      const backoffMax = 120;
      const dailyMax = 1;
      const pauseMinutes = 240;

      const recent = await Trigger.find({ userId, type: 'automatic_scenario_trigger' })
        .sort({ createdAt: -1 })
        .limit(20)
        .select('status createdAt');

      let consecutiveFailures = 0;
      for (const t of recent) {
        if (t.status === 'failed') consecutiveFailures += 1; else break;
      }

      const failCountToday = await Trigger.countDocuments({
        userId,
        type: 'automatic_scenario_trigger',
        status: 'failed',
        createdAt: { $gte: oneDayAgo }
      });

      let intervalToUse;
      if (typeof overrideMinutes === 'number' && overrideMinutes > 0) {
        intervalToUse = Math.ceil(overrideMinutes);
      } else {
        if (failCountToday >= dailyMax) {
          intervalToUse = pauseMinutes;
        } else if (consecutiveFailures > 0) {
          const computed = Math.min(backoffMax, Math.ceil(baseMin * Math.pow(multiplier, consecutiveFailures)));
          const jitter = 0.8 + Math.random() * 0.4;
          intervalToUse = Math.max(baseMin, Math.floor(computed * jitter));
        } else {
          intervalToUse = Math.floor(Math.random() * (baseMax - baseMin + 1)) + baseMin;
        }
      }

      const nextScheduleTime = new Date(now.getTime() + intervalToUse * 60 * 1000);

      const existingPending = await Trigger.findOne({
        userId,
        type: 'automatic_scenario_trigger',
        status: 'pending',
        scheduledAt: { $gt: now }
      }).sort({ scheduledAt: 1 });

      if (existingPending) {
        if (nextScheduleTime < existingPending.scheduledAt) {
          existingPending.scheduledAt = nextScheduleTime;
          existingPending.data = {
            ...(existingPending.data || {}),
            isRecurring: true,
            intervalMinutes: intervalToUse,
            backoffFailures: consecutiveFailures
          };
          await existingPending.save();
        }
        return;
      }

      const nextTrigger = new Trigger({
        type: 'automatic_scenario_trigger',
        userId,
        scheduledAt: nextScheduleTime,
        data: {
          isRecurring: true,
          intervalMinutes: intervalToUse,
          backoffFailures: consecutiveFailures
        }
      });

      await nextTrigger.save();


    } catch (error) {
      console.error('Error scheduling next automatic scenario:', error);
    }
  }

  async getPromptForMatch(matchId, senderId, botId) {
    try {
      // Get match and check if it already has a prompt
      const match = await Match.findById(matchId).populate('promptId');
      if (!match) {
        console.log(`❌ Match not found: ${matchId}`);
        return null;
      }

      // If match already has a prompt reference
      if (match.promptId) {
        // If populated document exists, use it
        if (typeof match.promptId === 'object' && match.promptId.text) {
          const processedText = await this.replacePlaceholders(match.promptId.text, senderId, matchId);
          return processedText;
        }
        // Otherwise the referenced prompt document may have been deleted.
        // Clear promptId so we can assign a new one below
        match.promptId = undefined;
      }

      // Get sender's device locale and other info
      const sender = await User.findById(senderId).select('deviceLocale ipInfo name age');
      if (!sender) {
        console.log(`❌ Sender not found: ${senderId}`);
        return null;
      }

      const userLocale = (sender?.ipInfo?.countryLocale) || sender.deviceLocale || 'en';

      let selectedPrompt = null;
      if (botId) {
        selectedPrompt = await this.getRandomPromptByBot(botId, userLocale);
      }
      if (!selectedPrompt) {
        selectedPrompt = await this.getRandomPromptByLocale(userLocale);
      }

      // If no prompt found in user's locale, try 'en'
      if (!selectedPrompt && userLocale !== 'en') {
        console.log(`⚠️ No prompt found for locale ${userLocale}, trying 'en'`);
        selectedPrompt = await this.getRandomPromptByLocale('en');
      }

      // If still no prompt found, return null
      if (!selectedPrompt) {
        console.log(`❌ No prompt found for any locale`);
        return null;
      }

      // Save the selected prompt to the match
      match.promptId = selectedPrompt._id;
      await match.save();



      // Process placeholders before returning
      const processedText = await this.replacePlaceholders(selectedPrompt.text, senderId, matchId);
      return processedText;

    } catch (error) {
      console.error('Error getting prompt for match:', error);
      return null;
    }
  }

  async getRandomPromptByBot(botId, locale) {
    try {
      // Try with requested locale
      if (locale) {
        const byLocale = await Prompt.aggregate([
          { $match: { userId: new mongoose.Types.ObjectId(botId), locale } },
          { $sample: { size: 1 } }
        ]);
        if (byLocale.length > 0) return byLocale[0];
        if (locale !== 'en') {
          const byEn = await Prompt.aggregate([
            { $match: { userId: new mongoose.Types.ObjectId(botId), locale: 'en' } },
            { $sample: { size: 1 } }
          ]);
          if (byEn.length > 0) return byEn[0];
        }
      }
      // Fallback to any prompt of the bot
      const any = await Prompt.aggregate([
        { $match: { userId: new mongoose.Types.ObjectId(botId) } },
        { $sample: { size: 1 } }
      ]);
      return any.length > 0 ? any[0] : null;
    } catch (error) {
      console.error(`Error getting random prompt for bot ${botId}:`, error);
      return null;
    }
  }

  async getRandomPromptByLocale(locale) {
    try {
      const prompts = await Prompt.aggregate([
        {
          $match: {
            locale: locale,
            $or: [
              { userId: { $exists: false } },
              { userId: null },
              { userId: '' }
            ]
          }
        },
        { $sample: { size: 1 } }
      ]);

      return prompts.length > 0 ? prompts[0] : null;
    } catch (error) {
      console.error(`Error getting random prompt for locale ${locale}:`, error);
      return null;
    }
  }

  // Force run - belirli bir trigger'ı zamanı gelmeden çalıştır
  async forceRunTrigger(triggerId) {
    try {
      const trigger = await Trigger.getTriggerForForceRun(triggerId);
      if (!trigger) {
        return {
          success: false,
          error: 'Trigger not found or not in pending status'
        };
      }

      const claimed = await Trigger.findOneAndUpdate(
        { _id: trigger._id, status: 'pending' },
        { $set: { status: 'processing' } },
        { new: true }
      );

      if (!claimed) {
        return {
          success: false,
          error: 'Trigger is not in pending status'
        };
      }

      await this.processTrigger(claimed);

      return {
        success: true,
        message: 'Trigger force run completed successfully'
      };

    } catch (error) {
      console.error(`❌ Error in force run for trigger ${triggerId}:`, error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  // Kullanıcının pending trigger'larını force run
  async forceRunUserTriggers(userId) {
    try {
      console.log(`🚀 Force running all pending triggers for user: ${userId}`);

      // Kullanıcının pending trigger'larını al
      const triggers = await Trigger.getUserPendingTriggersForForce(userId);
      if (triggers.length === 0) {
        return {
          success: false,
          error: 'No pending triggers found for user'
        };
      }
      const results = [];

      for (const trigger of triggers) {
        try {
          const claimed = await Trigger.findOneAndUpdate(
            { _id: trigger._id, status: 'pending' },
            { $set: { status: 'processing' } },
            { new: true }
          );

          if (!claimed) {
            results.push({ triggerId: trigger._id, success: false, error: 'Not pending' });
            continue;
          }

          await this.processTrigger(claimed);
          results.push({ triggerId: trigger._id, success: true });
        } catch (error) {
          results.push({ triggerId: trigger._id, success: false, error: error.message });
        }
      }

      console.log(`✅ Force run completed for ${triggers.length} triggers of user: ${userId}`);
      return {
        success: true,
        message: `Processed ${triggers.length} triggers`,
        results: results
      };

    } catch (error) {
      console.error(`❌ Error in force run for user ${userId}:`, error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  // Görüntülü arama mesajı gönder
  async sendCallMessage(userId) {
    try {
      console.log(`📹 Sending call message to user: ${userId}`);

      // Kullanıcıyı kontrol et
      const user = await User.findById(userId);
      if (!user || !user.isActive) {
        return { success: false, error: 'User not found or inactive' };
      }

      // Rastgele video veya audio medya seç
      const selectedMedia = await Media.getRandomMedia(null, true);
      if (!selectedMedia || !['video', 'audio'].includes(selectedMedia.type)) {

        return { success: false, error: 'No video or audio media available' };
      }



      // Bot seçimi
      let selectedBot;
      if (selectedMedia.userId) {
        // Medyada userId tanımlıysa o botu kullan
        selectedBot = await User.findById(selectedMedia.userId);
        if (!selectedBot || !selectedBot.other || !selectedBot.isActive) {

          // Fallback: rastgele bot seç
          selectedBot = await this.selectRandomBot(userId);
        }
      } else {
        // Medyada userId yoksa rastgele bot seç
        selectedBot = await this.selectRandomBot(userId);
      }

      if (!selectedBot) {
        return { success: false, error: 'No suitable bot found' };
      }



      // Bot'un lastSeen'ini güncelle
      selectedBot.lastSeen = new Date();
      await selectedBot.save();

      // Match kontrolü ve oluşturma
      let match = await Match.findOne({
        $or: [
          { senderId: userId, receiverId: selectedBot._id },
          { senderId: selectedBot._id, receiverId: userId }
        ]
      });

      if (!match) {
        // Yeni match oluştur - doğru yapı ile
        match = new Match({
          senderId: selectedBot._id,
          receiverId: userId,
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
        await match.save();
        console.log(`💕 New match created: ${match._id}`);
      } else {
        // Mevcut match'i güncelle - chat lifetime'ı yenile
        match.chatLifetime = new Date(Date.now() + CHAT_LIFETIME_MS); // 6 hours
        if (match.status !== 'matched') {
          match.status = 'matched';
          match.isMatched = true;
        }
        await match.save();
        console.log(`💕 Existing match updated: ${match._id}`);
      }

      // Görüntülü arama mesajı oluştur
      const callMessage = new Message({
        senderId: selectedBot._id,
        receiverId: userId,
        matchId: match._id,
        messageType: 'call_dialed',
        content: selectedMedia.url,
        metadata: {
          mediaId: selectedMedia._id,
          mediaType: selectedMedia.type,
          mediaUrl: selectedMedia.url,
          callType: selectedMedia.type === 'video' ? 'video' : 'voice', // video veya audio
          callStatus: 'dialed'
        }
      });

      await callMessage.save();
      console.log(`📞 Video call message created: ${callMessage._id}`);

      // Start call tracking with CallManager
      try {
        const callData = {
          senderId: selectedBot._id.toString(),
          receiverId: userId.toString(),
          matchId: match._id.toString(),
          callType: 'video'
        };
        callManager.startCall(callMessage._id.toString(), callData);

      } catch (callManagerError) {
        console.error('❌ Error starting call tracking:', callManagerError);
        // Call tracking error doesn't prevent message sending
      }

      // Bildirim gönder
      try {
        // Get user locale for localized notification
        const targetUser = await User.findById(userId);
        const userLocale = getUserLocale(targetUser);

        // Determine localized notification content based on media type
        let notificationContent;
        if (selectedMedia.type === 'video') {
          notificationContent = getLocalizedText('new_video_call_body', userLocale);
        } else if (selectedMedia.type === 'audio') {
          notificationContent = getLocalizedText('new_voice_call_body', userLocale);
        } else {
          notificationContent = selectedMedia.url; // fallback
        }

        await sendNewMessageNotification(
          selectedBot._id,    // senderId (bot)
          userId,             // receiverId (user)
          notificationContent, // messageContent (localized call message)
          match._id,          // chatId (match ID)
          "calling" // messageType with call type
        );
        console.log(`🔔 Video call notification sent to user: ${userId}`);
      } catch (notificationError) {
        console.error('❌ Error sending video call notification:', notificationError);
        // Bildirim hatası mesaj gönderimini engellemez
      }

      // Send real-time socket notification
      try {
        const socketManager = getSocketManager();
        if (socketManager) {
          // Populate message with sender info for socket
          await callMessage.populate('senderId');
          socketManager.sendToUser(userId.toString(), 'message_created', callMessage);

        }
      } catch (socketError) {
        console.error('❌ Error sending socket notification:', socketError);
        // Socket error doesn't prevent message sending
      }

      return {
        success: true,
        matchId: match._id,
        messageId: callMessage._id,
        botId: selectedBot._id,
        mediaId: selectedMedia._id
      };

    } catch (error) {
      console.error('❌ Error sending video call message:', error);
      return { success: false, error: error.message };
    }
  }

  async sendCreditDepletedImmediateCall(userId, options = {}) {
    try {
      const ignorePreviousMediaCheck = options.ignorePreviousMediaCheck !== false;

      const targetUser = await User.findById(userId);
      if (!targetUser || !targetUser.isActive) {
        return { success: false, error: 'User not found or inactive' };
      }

      if (Number(targetUser.credit) !== 0) {
        return { success: false, error: 'User credit is not depleted' };
      }

      if (targetUser.subscribeStatus && targetUser.subscribeStatus !== 'None') {
        return { success: false, error: 'User is premium' };
      }

      const userLocale = targetUser?.ipInfo?.countryLocale || targetUser?.deviceLocale || 'en';

      let selectedMedia = await Media.aggregate([
        {
          $match: {
            isActive: true,
            type: { $in: ['video', 'audio'] },
            locale: userLocale,
          },
        },
        { $sample: { size: 1 } },
      ]);
      selectedMedia = selectedMedia?.[0] || null;

      if (!selectedMedia && userLocale !== 'en') {
        let fallback = await Media.aggregate([
          {
            $match: {
              isActive: true,
              type: { $in: ['video', 'audio'] },
              locale: 'en',
            },
          },
          { $sample: { size: 1 } },
        ]);
        selectedMedia = fallback?.[0] || null;
      }

      if (!selectedMedia) {
        return { success: false, error: 'No video or audio media available' };
      }

      let selectedBot;
      if (selectedMedia.userId) {
        selectedBot = await User.findById(selectedMedia.userId);
        if (!selectedBot || !selectedBot.other || !selectedBot.isActive) {
          selectedBot = await this.selectRandomBot(userId);
        }
      } else {
        selectedBot = await this.selectRandomBot(userId);
      }

      if (!selectedBot) {
        return { success: false, error: 'No suitable bot found' };
      }

      selectedBot.lastSeen = new Date();
      await selectedBot.save();

      let match = await Match.findOne({
        $or: [
          { senderId: userId, receiverId: selectedBot._id },
          { senderId: selectedBot._id, receiverId: userId },
        ],
      });

      if (!match) {
        match = new Match({
          senderId: selectedBot._id,
          receiverId: userId,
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
          chatLifetime: new Date(Date.now() + CHAT_LIFETIME_MS),
          chatStartedAt: new Date(),
        });
        await match.save();
      } else {
        match.chatLifetime = new Date(Date.now() + CHAT_LIFETIME_MS);
        if (match.status !== 'matched') {
          match.status = 'matched';
          match.isMatched = true;
        }
        await match.save();
      }

      const callMessage = new Message({
        senderId: selectedBot._id,
        receiverId: userId,
        matchId: match._id,
        messageType: 'call_dialed',
        content: selectedMedia.url,
        metadata: {
          mediaId: selectedMedia._id,
          mediaType: selectedMedia.type,
          mediaUrl: selectedMedia.url,
          callType: selectedMedia.type === 'video' ? 'video' : 'voice',
          callStatus: 'dialed',
          isCreditDepleted: true,
          ignorePreviousMediaCheck,
        },
      });

      await callMessage.save();

      try {
        const callData = {
          senderId: selectedBot._id.toString(),
          receiverId: userId.toString(),
          matchId: match._id.toString(),
          callType: selectedMedia.type === 'video' ? 'video' : 'voice',
        };
        callManager.startCall(callMessage._id.toString(), callData);
      } catch (callManagerError) {
        console.error('❌ Error starting call tracking:', callManagerError);
      }

      try {
        let notificationContent;
        if (selectedMedia.type === 'video') {
          notificationContent = getLocalizedText('new_video_call_body', userLocale);
        } else if (selectedMedia.type === 'audio') {
          notificationContent = getLocalizedText('new_voice_call_body', userLocale);
        } else {
          notificationContent = selectedMedia.url;
        }

        await sendNewMessageNotification(
          selectedBot._id,
          userId,
          notificationContent,
          match._id,
          'calling'
        );
      } catch (notificationError) {
        console.error('❌ Error sending credit depleted call notification:', notificationError);
      }

      try {
        const socketManager = getSocketManager();
        if (socketManager) {
          await callMessage.populate('senderId');
          socketManager.sendToUser(userId.toString(), 'message_created', callMessage);
        }
      } catch (socketError) {
        console.error('❌ Error sending socket notification:', socketError);
      }

      return {
        success: true,
        matchId: match._id,
        messageId: callMessage._id,
        botId: selectedBot._id,
        mediaId: selectedMedia._id,
      };
    } catch (error) {
      console.error('❌ Error sending credit depleted immediate call:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Otomatik görüntülü arama gönder
   * @param {string} userId - Hedef kullanıcı ID'si
   */
  async sendAutomaticCall(userId) {
    try {

      // Remote config'den call aralığını al ve rastgele interval hesapla
      const remoteConfigService = require('./remoteConfigService');


      // Rastgele aralık: 5-15 dakika arası
      const minMinutes = 5;
      const maxMinutes = 15;
      const intervalMinutes = Math.floor(Math.random() * (maxMinutes - minMinutes + 1)) + minMinutes;

      // Hedef kullanıcıyı al
      const targetUser = await User.findById(userId);
      if (!targetUser) {
        console.log(`❌ Target user not found: ${userId}`);
        return { success: false, error: 'Target user not found' };
      }

      const userAgeMinutes = Math.floor((Date.now() - new Date(targetUser.createdAt).getTime()) / (60 * 1000));
      const userLocale = targetUser?.ipInfo?.countryLocale || targetUser?.deviceLocale || 'en';


      // Kullanıcıya daha önce gönderilen mediaId'leri bul
      const previousCallMessages = await Message.find({
        receiverId: userId,
        messageType: 'call_dialed',
        'metadata.mediaId': { $exists: true },
        'metadata.isAutomatic': true // Sadece otomatik call'ları say
      }).select('metadata.mediaId');

      const excludedMediaIds = previousCallMessages.map(msg => msg.metadata.mediaId);


      let candidateMedias = await Media.find({
        isActive: true,
        type: { $in: ['video', 'audio'] },
        _id: { $nin: excludedMediaIds },
        locale: userLocale
      });
      if (!candidateMedias || candidateMedias.length === 0) {
        if (userLocale !== 'en') {
          candidateMedias = await Media.find({
            isActive: true,
            type: { $in: ['video', 'audio'] },
            _id: { $nin: excludedMediaIds },
            locale: 'en'
          });
        }
      }

      if (!candidateMedias || candidateMedias.length === 0) {
        await this.scheduleNextAutomaticCall(userId, intervalMinutes);
        return { success: false, error: 'No video or audio media available' };
      }

      const withMinutes = candidateMedias.map(m => ({
        obj: m,
        minutesRequired: Number(m.minutes) || 0
      }));
      const eligible = withMinutes.filter(m => m.minutesRequired <= userAgeMinutes).map(m => m.obj);
      if (eligible.length === 0) {
        const remainingList = withMinutes
          .filter(m => m.minutesRequired > userAgeMinutes)
          .map(m => m.minutesRequired - userAgeMinutes);
        const minRemaining = remainingList.length > 0 ? Math.max(1, Math.min(...remainingList)) : intervalMinutes;
        await this.scheduleNextAutomaticCall(userId, intervalMinutes, minRemaining);
        return { success: false, error: 'No media eligible due to minutes gate' };
      }

      const selectedMedia = eligible[Math.floor(Math.random() * eligible.length)];


      // Bot seçimi - daha önce call yapmamış bot tercih et
      let selectedBot;
      if (selectedMedia.userId) {
        // Medyada userId tanımlıysa ve daha önce call yapmamışsa o botu kullan
        selectedBot = await User.findById(selectedMedia.userId);
        if (!selectedBot || !selectedBot.other || !selectedBot.isActive) {

          // Fallback: rastgele bot seç (exclude edilenler hariç)
          selectedBot = await this.selectRandomBot(userId);
        }
      } else {
        // Medyada userId yoksa veya daha önce call yapmışsa rastgele bot seç
        selectedBot = await this.selectRandomBot(userId);
      }

      if (!selectedBot) {

        await this.scheduleNextAutomaticCall(userId, intervalMinutes);
        return { success: false, error: 'No suitable bot found' };
      }

      // Bot'un lastSeen'ini güncelle
      selectedBot.lastSeen = new Date();
      await selectedBot.save();

      // Match kontrolü ve oluşturma
      let match = await Match.findOne({
        $or: [
          { senderId: userId, receiverId: selectedBot._id },
          { senderId: selectedBot._id, receiverId: userId }
        ]
      });

      if (!match) {
        // Yeni match oluştur - doğru yapı ile
        match = new Match({
          senderId: selectedBot._id,
          receiverId: userId,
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
        await match.save();
        console.log(`💕 New match created: ${match._id}`);
      } else {
        // Mevcut match'i güncelle - chat lifetime'ı yenile
        match.chatLifetime = new Date(Date.now() + CHAT_LIFETIME_MS); // 6 hours
        if (match.status !== 'matched') {
          match.status = 'matched';
          match.isMatched = true;
        }
        await match.save();

      }

      // Görüntülü arama mesajı oluştur
      const callMessage = new Message({
        senderId: selectedBot._id,
        receiverId: userId,
        matchId: match._id,
        messageType: 'call_dialed',
        content: selectedMedia.url,
        metadata: {
          mediaId: selectedMedia._id,
          mediaType: selectedMedia.type,
          mediaUrl: selectedMedia.url,
          callType: selectedMedia.type === 'video' ? 'video' : 'voice',
          callStatus: 'dialed',
          isAutomatic: true // Otomatik call olduğunu belirt
        }
      });

      await callMessage.save();


      // Start call tracking with CallManager
      try {
        const callData = {
          senderId: selectedBot._id.toString(),
          receiverId: userId.toString(),
          matchId: match._id.toString(),
          callType: selectedMedia.type === 'video' ? 'video' : 'voice'
        };
        callManager.startCall(callMessage._id.toString(), callData);

      } catch (callManagerError) {
        console.error('❌ Error starting call tracking:', callManagerError);
        // Call tracking error doesn't prevent message sending
      }

      // Bildirim gönder
      try {
        // Get user locale for localized notification
        const targetUser = await User.findById(userId);
        const userLocale = getUserLocale(targetUser);

        // Determine localized notification content based on media type
        let notificationContent;
        if (selectedMedia.type === 'video') {
          notificationContent = getLocalizedText('new_video_call_body', userLocale);
        } else if (selectedMedia.type === 'audio') {
          notificationContent = getLocalizedText('new_voice_call_body', userLocale);
        } else {
          notificationContent = selectedMedia.url; // fallback
        }

        await sendNewMessageNotification(
          selectedBot._id,    // senderId (bot)
          userId,             // receiverId (user)
          notificationContent, // messageContent (localized call message)
          match._id,          // chatId (match ID)
          selectedMedia.type === 'video' ? 'video_call_dialed' : 'voice_call_dialed' // messageType with call type
        );

      } catch (notificationError) {
        console.error('❌ Error sending automatic call notification:', notificationError);
        // Bildirim hatası mesaj gönderimini engellemez
      }

      // Send real-time socket notification
      try {
        const socketManager = getSocketManager();
        if (socketManager) {
          // Populate message with sender info for socket
          await callMessage.populate('senderId');
          socketManager.sendToUser(userId.toString(), 'message_created', callMessage);

        }
      } catch (socketError) {
        console.error('❌ Error sending socket notification:', socketError);
        // Socket error doesn't prevent message sending
      }



      // Bir sonraki trigger'ı zamanla
      await this.scheduleNextAutomaticCall(userId, intervalMinutes);

      return {
        success: true,
        message: 'Automatic call sent successfully',
        data: {
          matchId: match._id,
          messageId: callMessage._id,
          botId: selectedBot._id,
          botName: selectedBot.name,
          mediaId: selectedMedia._id,
          mediaType: selectedMedia.type
        }
      };

    } catch (error) {
      console.error(`❌ Error sending automatic call for user ${userId}:`, error);

      // Hata durumunda da bir sonraki trigger'ı zamanla
      try {
        // Rastgele aralık: 5-15 dakika arası
        const minMinutes = 5;
        const maxMinutes = 15;
        const intervalMinutes = Math.floor(Math.random() * (maxMinutes - minMinutes + 1)) + minMinutes;
        await this.scheduleNextAutomaticCall(userId, intervalMinutes);
      } catch (scheduleError) {
        console.error('Error scheduling next automatic call:', scheduleError);
      }

      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Bir sonraki otomatik call trigger'ını zamanla
   * @param {string} userId - Kullanıcı ID'si
   * @param {number} intervalMinutes - Aralık (dakika) - kullanılmıyor, rastgele aralık hesaplanıyor
   */
  async scheduleNextAutomaticCall(userId, intervalMinutes = 10, overrideMinutes = null) {
    try {
      const now = new Date();
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const baseMin = 5;
      const baseMax = 15;
      const multiplier = 2;
      const backoffMax = 120;
      const dailyMax = 1;
      const pauseMinutes = 240;

      const recent = await Trigger.find({ userId, type: 'automatic_call_trigger' })
        .sort({ createdAt: -1 })
        .limit(20)
        .select('status createdAt');

      let consecutiveFailures = 0;
      for (const t of recent) {
        if (t.status === 'failed') consecutiveFailures += 1; else break;
      }

      const failCountToday = await Trigger.countDocuments({
        userId,
        type: 'automatic_call_trigger',
        status: 'failed',
        createdAt: { $gte: oneDayAgo }
      });

      let intervalToUse;
      if (typeof overrideMinutes === 'number' && overrideMinutes > 0) {
        intervalToUse = Math.ceil(overrideMinutes);
      } else if (failCountToday >= dailyMax) {
        intervalToUse = pauseMinutes;
      } else if (consecutiveFailures > 0) {
        const computed = Math.min(backoffMax, Math.ceil(baseMin * Math.pow(multiplier, consecutiveFailures)));
        const jitter = 0.8 + Math.random() * 0.4;
        intervalToUse = Math.max(baseMin, Math.floor(computed * jitter));
      } else {
        intervalToUse = Math.floor(Math.random() * (baseMax - baseMin + 1)) + baseMin;
      }

      const nextScheduleTime = new Date(now.getTime() + intervalToUse * 60 * 1000);

      const existingPending = await Trigger.findOne({
        userId,
        type: 'automatic_call_trigger',
        status: 'pending',
        scheduledAt: { $gt: now }
      }).sort({ scheduledAt: 1 });

      if (existingPending) {
        if (nextScheduleTime < existingPending.scheduledAt) {
          existingPending.scheduledAt = nextScheduleTime;
          existingPending.data = {
            ...(existingPending.data || {}),
            isRecurring: true,
            intervalMinutes: intervalToUse,
            backoffFailures: consecutiveFailures
          };
          await existingPending.save();
        }
        return;
      }

      const nextTrigger = new Trigger({
        type: 'automatic_call_trigger',
        userId,
        scheduledAt: nextScheduleTime,
        data: {
          isRecurring: true,
          intervalMinutes: intervalToUse,
          backoffFailures: consecutiveFailures
        }
      });

      await nextTrigger.save();

    } catch (error) {
      console.error('Error scheduling next automatic call:', error);
    }
  }

  // Exclude edilmiş mediaId'leri hariç tutarak rastgele media seç
  async getRandomMediaExcluding(excludedMediaIds = [], types = ['video', 'audio']) {
    try {
      const query = {
        isActive: true,
        type: { $in: types }
      };

      // Exclude edilmiş mediaId'leri hariç tut
      if (excludedMediaIds.length > 0) {
        query._id = { $nin: excludedMediaIds };
      }

      const count = await Media.countDocuments(query);
      if (count === 0) {

        return null;
      }

      const random = Math.floor(Math.random() * count);
      const selectedMedia = await Media.findOne(query).skip(random);


      return selectedMedia;
    } catch (error) {
      console.error('Error selecting random media with exclusions:', error);
      return null;
    }
  }

  // Rastgele bot seç (video call için)
  async selectRandomBot(excludeUserId, excludedBotIds = []) {
    try {
      // Aktif bot kullanıcıları al (kendisi ve excluded botlar hariç)
      const excludeIds = [excludeUserId, ...excludedBotIds].filter(id => id);

      const bots = await User.find({
        other: true,
        _id: { $nin: excludeIds }
      }).limit(50);

      if (bots.length === 0) {

        return null;
      }

      // Rastgele bot seç
      const randomBot = bots[Math.floor(Math.random() * bots.length)];


      return randomBot;
    } catch (error) {
      console.error('❌ Error selecting random bot:', error);
      return null;
    }
  }

  /**
   * Replace placeholders in prompt text with actual values
   * @param {string} text - The text containing placeholders
   * @param {string} senderId - The sender's user ID
   * @param {string} matchId - The match ID
   * @returns {string} - Text with placeholders replaced
   */
  async replacePlaceholders(text, senderId, matchId) {
    try {
      if (!text) return text;

      let processedText = text;

      // Get sender information
      const sender = await User.findById(senderId).select('name birthDate location ipInfo');
      if (!sender) {
        console.log(`❌ Sender not found for placeholder replacement: ${senderId}`);
        return text;
      }

      // Get match information to find the bot
      const match = await Match.findById(matchId).populate('senderId receiverId');
      if (!match) {
        console.log(`❌ Match not found for placeholder replacement: ${matchId}`);
        return text;
      }

      // Determine which user is the bot (the one that's not the sender)
      const botUser = match.senderId._id.toString() === senderId ? match.receiverId : match.senderId;

      // Replace %userName% with sender's name
      if (sender.name) {
        const userName = extractFirstName(sender.name);
        processedText = processedText.replace(/%userName%/g, userName);
      }

      // Replace %botName% with bot's name
      if (botUser && botUser.name) {
        const botName = extractFirstName(botUser.name);
        processedText = processedText.replace(/%botName%/g, botName);
      }
      if (processedText.includes('%sehir%')) {
        let userCity = '';
        if (sender.location && sender.location.coordinates) {
          try {
            userCity = await getCityFromUserLocation(sender.location);
          } catch (error) {
            console.error('Error getting city from location:', error);
            userCity = '';
          }
        } else if (sender.ipInfo && sender.ipInfo.city && sender.ipInfo.city !== 'Unknown' && sender.ipInfo.city !== 'Local') {
          userCity = sender.ipInfo.city;
        }
        processedText = processedText.replace(/%sehir%/g, userCity);
      }

      // Replace %botAge% with bot's age, calculated from birthDate (similar to %yas% logic)
      if (processedText.includes('%botAge%') && botUser) {
        let botAgeText = 'Bilinmeyen yaş';
        if (botUser.birthDate) {
          const calculatedAge = calculateAge(botUser.birthDate);
          if (calculatedAge !== null) {
            botAgeText = calculatedAge.toString();
          }
        }
        processedText = processedText.replace(/%botAge%/g, botAgeText);
      }


      return processedText;

    } catch (error) {
      console.error('❌ Error replacing placeholders:', error);
      return text; // Return original text if error occurs
    }
  }

  async createCreditDepletedCampaignTriggers(userId) {
    try {
      const now = new Date();
      const cutoff = new Date(now.getTime() - 6 * 60 * 60 * 1000);
      const existing = await Trigger.findOne({ userId, type: { $in: ['credit_depleted_push1', 'credit_depleted_offer', 'credit_depleted_fomo'] }, status: { $in: ['pending', 'processing'] }, scheduledAt: { $gt: cutoff } });
      if (existing) return;
      const remoteConfigService = require('./remoteConfigService');
      const bonusEnabledRaw = await remoteConfigService.getValue('creditDepletedMiniBonusEnabled', false);
      const bonusEnabled = String(bonusEnabledRaw).toLowerCase() === 'true';
      const triggers = [
        { type: 'credit_depleted_push1', userId, scheduledAt: new Date(now.getTime() + 15 * 60 * 1000) },
        { type: 'credit_depleted_offer', userId, scheduledAt: new Date(now.getTime() + 60 * 60 * 1000) },
        { type: 'credit_depleted_fomo', userId, scheduledAt: new Date(now.getTime() + 3 * 60 * 60 * 1000) }
      ];
      if (bonusEnabled) {
        triggers.unshift({ type: 'credit_depleted_bonus', userId, scheduledAt: now });
      }
      await Trigger.insertMany(triggers);
      this.notifyNewTrigger();
    } catch (_) { }
  }
}

// Singleton instance
const triggerService = new TriggerService();

module.exports = triggerService;
