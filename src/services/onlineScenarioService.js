const User = require('../models/User');
const Scenario = require('../models/Scenario');
const triggerService = require('./triggerService');
const mongoose = require('mongoose');

class OnlineScenarioService {
  /**
   * Checks and triggers online scenarios for a user who just came online.
   * @param {string} userId - The ID of the user who came online.
   * @param {Date} previousLastSeen - The user's lastSeen timestamp BEFORE they came online.
   */
  async checkAndTrigger(userId, previousLastSeen) {
    try {
      if (!previousLastSeen) {
        // If no previous lastSeen, we can't calculate difference.
        // It might be their first time online, or data migration.
        return;
      }

      const now = new Date();
      const diffMs = now.getTime() - new Date(previousLastSeen).getTime();
      const diffMinutes = diffMs / (1000 * 60);

      console.log(`ℹ️ [OnlineScenario] User ${userId} online. Last seen: ${previousLastSeen}, Diff: ${diffMinutes.toFixed(2)} mins.`);

      // Find user to get locale/premium status
      const user = await User.findById(userId).select('deviceLocale ipInfo subscribeStatus');
      if (!user) return;

      const userLocale = user.ipInfo?.countryLocale || user.deviceLocale || 'en';
      const isPremium = user.subscribeStatus && user.subscribeStatus !== 'None';

      // Base query for scenarios
      const query = {
        type: 'online_scenario_trigger',
        active: true,
        minutes: { $lte: diffMinutes },
        userIds: { $exists: true, $ne: [], $not: { $size: 0 } },
      };

      // Find matching scenarios for user's locale
      let scenarios = await Scenario.find({
        ...query,
        locale: userLocale,
        premiumOnly: !!isPremium
      });

      // Fallback to English if no scenarios found for locale
      if (scenarios.length === 0 && userLocale !== 'en') {
        scenarios = await Scenario.find({
          ...query,
          locale: 'en',
          premiumOnly: !!isPremium
        });
      }

      // Filter out scenarios already completed by this user
      // We assume online scenarios should only trigger once per scenario definition to avoid repetition
      scenarios = scenarios.filter(s => !s.completedByUsers?.some(id => id.toString() === userId.toString()));

      if (scenarios.length === 0) {
        return;
      }

      // Pick one random scenario from the candidates
      const scenario = scenarios[Math.floor(Math.random() * scenarios.length)];
      
      console.log(`✅ [OnlineScenario] Triggering scenario "${scenario.name}" (ID: ${scenario._id}) for user ${userId}`);

      // Pick a random bot from the scenario's assigned bots
      const bots = await User.find({ _id: { $in: scenario.userIds } });
      if (bots.length === 0) {
        console.warn(`⚠️ [OnlineScenario] No bots found for scenario ${scenario._id}`);
        return;
      }
      const bot = bots[Math.floor(Math.random() * bots.length)];

      // Update bot's lastSeen to make it look alive
      bot.lastSeen = new Date();
      await bot.save();

      // Use TriggerService to create message triggers
      // This will schedule messages based on their 'minute' offset
      await triggerService.createScenarioMessageTriggers(userId, scenario, bot._id);

      // Mark scenario as completed for this user
      await Scenario.findByIdAndUpdate(scenario._id, {
        $addToSet: { completedByUsers: userId }
      });

    } catch (error) {
      console.error('❌ [OnlineScenario] Error:', error);
    }
  }
}

module.exports = new OnlineScenarioService();
