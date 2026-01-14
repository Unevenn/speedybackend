const mongoose = require('mongoose');
const { getLocalizedText } = require('./localization');

const LEVEL_DEFINITIONS = [
  { level: 1, threshold: 100, name: 'Yeni Başlayan' },
  { level: 2, threshold: 500, name: 'Meraklı' },
  { level: 3, threshold: 1000, name: 'Sohbet Ustası' },
  { level: 4, threshold: 5000, name: 'Popüler' },
  { level: 5, threshold: 12500, name: 'Flörtöz' },
  { level: 6, threshold: 25000, name: 'Gözde' },
  { level: 7, threshold: 50000, name: 'Kalp Hırsızı' },
  { level: 8, threshold: 125000, name: 'Aşk Gurusu' },
  { level: 9, threshold: 250000, name: 'Speedy Yıldızı' }
];

const calculateLevel = (totalSpent) => {
  let level = 0;
  for (const def of LEVEL_DEFINITIONS) {
    if (totalSpent >= def.threshold) {
      level = def.level;
    } else {
      break;
    }
  }
  return level;
};

const getLevelDefinitions = () => LEVEL_DEFINITIONS;

const processCoinSpend = async (userId, amount) => {
  try {
    if (amount <= 0) return;

    const User = mongoose.model('User');
    const Notification = mongoose.model('Notification');
    const { sendPushToUser } = require('../middleware/sendNotification');

    const user = await User.findById(userId);
    if (!user) return;

    user.totalSpentCoin = (user.totalSpentCoin || 0) + amount;
    const newLevel = calculateLevel(user.totalSpentCoin);

    if (newLevel > (user.highestLevel || 0)) {
      user.highestLevel = newLevel;

      // Get level name
      const levelDef = LEVEL_DEFINITIONS.find(def => def.level === newLevel);
      const levelName = levelDef ? levelDef.name : `Seviye ${newLevel}`;

      // Create system notification
      const userLocale = user.deviceLocale || 'tr'; // Default to tr as level names are in tr
      const title = getLocalizedText('rosette_level_up_title', userLocale);
      const message = getLocalizedText('rosette_level_up_message', userLocale, { levelName });
      
      try {
        await Notification.createSystemNotification(
          userId, 
          title, 
          message, 
          { type: 'level_up', level: newLevel, levelName }
        );

        // Send push notification
        await sendPushToUser(userId, {
          title,
          body: message,
        }, {
          type: 'level_up',
          click_action: 'FLUTTER_NOTIFICATION_CLICK',
          level: newLevel.toString()
        });
      } catch (notifError) {
        console.error('Error sending level up notification:', notifError);
        // Continue execution to save user progress even if notification fails
      }
    }

    await user.save({ validateBeforeSave: false });
  } catch (error) {
    console.error(`Error processing coin spend for user ${userId}:`, error);
  }
};

// No-op for compatibility if needed, or remove
const assignPremiumRosette = async (userId) => {
  // Premium status is tracked in User model
  return true;
};

module.exports = {
  calculateLevel,
  getLevelDefinitions,
  processCoinSpend,
  assignPremiumRosette,
  LEVEL_DEFINITIONS
};
