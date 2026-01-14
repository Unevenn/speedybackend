const mongoose = require('mongoose');
const { getLocalizedText, getUserLocale } = require('../utils/localization');

// Global socketManager referansı
let socketManager = null;

// SocketManager'ı set etmek için fonksiyon
const setSocketManager = (manager) => {
  socketManager = manager;
};

// SocketManager'ı get etmek için fonksiyon
const getSocketManager = () => {
  return socketManager;
};

const notificationSchema = new mongoose.Schema({
  // Hedef kullanıcı
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  
  // Bildirim içeriği
  title: {
    type: String,
    required: true,
    maxlength: 100,
    trim: true,
  },
  message: {
    type: String,
    required: true,
    maxlength: 300,
    trim: true,
  },
  
  // Bildirim türü
  type: {
    type: String,
    required: true,
  },
  
  // Okunma durumu
  isRead: {
    type: Boolean,
    default: false,
  },
  // Ek veri
  data: {
    type: mongoose.Schema.Types.Mixed,
  },
  
}, {
  timestamps: true,
});

// Performans için indexler
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, isRead: 1 });

// Okundu olarak işaretle
notificationSchema.methods.markAsRead = function() {
  this.isRead = true;
  return this.save();
};

// Kullanıcı için bildirimleri getir
notificationSchema.statics.findForUser = function(userId, limit = 20) {
  return this.find({ userId })
    .sort({ createdAt: -1 })
    .limit(limit);
};

// Okunmamış bildirim sayısı
notificationSchema.statics.getUnreadCount = function(userId) {
  return this.countDocuments({ userId, isRead: false });
};

// Tüm bildirimleri okundu olarak işaretle
notificationSchema.statics.markAllAsRead = function(userId) {
  return this.updateMany(
    { userId, isRead: false },
    { $set: { isRead: true } }
  );
};

// Eşleşme bildirimi oluştur
notificationSchema.statics.createMatchNotification = async function(userId, matchedUser) {
  // Get user's locale for localization
  const user = await mongoose.model('User').findById(userId).select('deviceLocale');
  const userLocale = getUserLocale(user);
  
  const notification = await this.create({
    userId,
    title: getLocalizedText('new_match_title', userLocale),
    message: getLocalizedText('new_match_message', userLocale, { name: matchedUser.name }),
    type: 'match',
    relatedUser: matchedUser._id,
    data: {
      matchedUserId: matchedUser._id,
      matchedUserName: matchedUser.name,
      photo: matchedUser.profileImages?.[0] || '',
    },
  });

  // Socket emit işlemi
  const socketManager = getSocketManager();
  if (socketManager) {
    socketManager.sendToUser(userId.toString(), 'notification_created', {
      notification: notification.toObject(),
      type: 'match'
    });
  }

  return notification;
};

// Mesaj bildirimi oluştur
notificationSchema.statics.createMessageNotification = async function(userId, sender, messageContent, messageType = 'text') {
  // Get user's locale for localization
  const user = await mongoose.model('User').findById(userId).select('deviceLocale');
  const userLocale = getUserLocale(user);
  
  // Determine message body and title based on message type
  let messageBody;
  let messageTitle;
  
  switch (messageType) {
    case 'user_blocked': {
      messageBody = messageContent || getLocalizedText('user_blocked_body_named', userLocale, { name: sender.name || getLocalizedText('user_placeholder', userLocale) });
      messageTitle = getLocalizedText('user_blocked_title', userLocale);
      break;
    }
    case 'user_unblocked': {
      messageBody = messageContent || getLocalizedText('user_unblocked_body_named', userLocale, { name: sender.name || getLocalizedText('user_placeholder', userLocale) });
      messageTitle = getLocalizedText('user_unblocked_title', userLocale);
      break;
    }
    case 'image':
      messageBody = getLocalizedText('new_image_message_body', userLocale);
      messageTitle = getLocalizedText('new_message_title', userLocale, { name: sender.name || getLocalizedText('user_placeholder', userLocale) });
      break;
    case 'video':
      messageBody = getLocalizedText('new_video_message_body', userLocale);
      messageTitle = getLocalizedText('new_message_title', userLocale, { name: sender.name || getLocalizedText('user_placeholder', userLocale) });
      break;
    case 'voice':
      messageBody = getLocalizedText('new_voice_message_body', userLocale);
      messageTitle = getLocalizedText('new_message_title', userLocale, { name: sender.name || getLocalizedText('user_placeholder', userLocale) });
      break;
    case 'call_dialed':
    case 'video_call_dialed':
      messageBody = getLocalizedText('new_video_call_body', userLocale);
      messageTitle = getLocalizedText('new_video_call_title', userLocale, { name: sender.name || getLocalizedText('user_placeholder', userLocale) });
      break;
    case 'voice_call_dialed':
      messageBody = getLocalizedText('new_voice_call_body', userLocale);
      messageTitle = getLocalizedText('new_voice_call_title', userLocale, { name: sender.name || getLocalizedText('user_placeholder', userLocale) });
      break;
    default:
      messageBody = messageContent || getLocalizedText('new_message_body', userLocale);
      messageTitle = getLocalizedText('new_message_title', userLocale, { name: sender.name || getLocalizedText('user_placeholder', userLocale) });
  }

  const safeTitle = typeof messageTitle === 'string' ? (messageTitle.length > 100 ? messageTitle.slice(0, 100) : messageTitle) : '';
  const safeBody = typeof messageBody === 'string' ? (messageBody.length > 300 ? messageBody.slice(0, 300) : messageBody) : '';
  
  const notification = await this.create({
    userId,
    title: safeTitle,
    message: safeBody,
    type: 'message',
    relatedUser: sender._id,
    data: {
      senderId: sender._id,
      senderName: sender.name,
      photo: sender.profileImages?.[0] || '',
      messageType: messageType
    },
  });

  // Socket emit işlemi
  const socketManager = getSocketManager();
  if (socketManager) {
    socketManager.sendToUser(userId.toString(), 'notification_created', {
      notification: notification.toObject(),
      type: 'message'
    });
  }

  return notification;
};

// Beğeni bildirimi oluştur
notificationSchema.statics.createLikeNotification = async function(userId, liker) {
  // Get user's locale for localization
  const user = await mongoose.model('User').findById(userId).select('deviceLocale');
  const userLocale = getUserLocale(user);
  
  const notification = await this.create({
    userId,
    title: getLocalizedText('new_like_title', userLocale),
    message: getLocalizedText('new_like_message', userLocale, { name: liker.name || getLocalizedText('user_placeholder', userLocale) }),
    type: 'like',
    relatedUser: liker._id,
    data: {
      likerId: liker._id,
      likerName: liker.name,
      photo: liker.profileImages?.[0] || '',
    },
  });

  // Socket emit işlemi
  const socketManager = getSocketManager();
  if (socketManager) {
    socketManager.sendToUser(userId.toString(), 'notification_created', {
      notification: notification.toObject(),
      type: 'like'
    });
  }

  // Push notification gönder
  try {
    const { sendPushToUser } = require('../middleware/sendNotification');
    
    const pushNotification = {
      title: getLocalizedText('new_like_title', userLocale),
      body: getLocalizedText('new_like_message', userLocale, { name: liker.name }),
      imageUrl: liker.profileImages?.[0] || null
    };

    const pushData = {
      type: 'like',
      likerId: liker._id.toString(),
      category: 'like',
      userImage:  liker.profileImages?.[0] || '',
    };

    await sendPushToUser(userId, pushNotification, pushData);
  } catch (error) {
    console.error('Error sending push notification for like:', error);
  }

  return notification;
};

// Sistem bildirimi oluştur
notificationSchema.statics.createSystemNotification = async function(userId, title, message, data = {}) {
  const notification = await this.create({
    userId,
    title,
    message,
    type: 'system',
    data,
  });

  // Socket emit işlemi
  const socketManager = getSocketManager();
  if (socketManager) {
    socketManager.sendToUser(userId.toString(), 'notification_created', {
      notification: notification.toObject(),
      type: 'system'
    });
  }

  return notification;
};

// Hoş geldin bildirimi oluştur
notificationSchema.statics.createWelcomeNotification = async function(userId, message, userLocale = 'en') {
  const localizedTitle = getLocalizedText('welcome_title', userLocale);
  
  const notification = await this.create({
    userId,
    title: localizedTitle,
    message,
    type: 'welcome',
    data: {
      type: 'welcome'
    },
  });

  // Socket emit işlemi
  const socketManager = getSocketManager();
  if (socketManager) {
    socketManager.sendToUser(userId.toString(), 'notification_created', {
      notification: notification.toObject(),
      type: 'welcome'
    });
  }

  return notification;
};

// Süper beğeni bildirimi oluştur
notificationSchema.statics.createSuperLikeNotification = async function(userId, superLiker, userLocale = 'en') {
  const localizedTitle = getLocalizedText('new_super_like_title', userLocale);
  const localizedMessage = getLocalizedText('new_super_like_message', userLocale, { name: superLiker.name });
  
  const notification = await this.create({
    userId,
    title: localizedTitle,
    message: localizedMessage,
    type: 'super_like',
    relatedUser: superLiker._id,
    data: {
      superLikerId: superLiker._id,
      superLikerName: superLiker.name,
      photo: superLiker.profileImages?.[0] || '',
    },
  });

  // Socket emit işlemi
  const socketManager = getSocketManager();
  if (socketManager) {
    socketManager.sendToUser(userId.toString(), 'notification_created', {
      notification: notification.toObject(),
      type: 'super_like'
    });
  }

  return notification;
};

const NotificationModel = mongoose.model('Notification', notificationSchema);

// Export model ve helper fonksiyonları
module.exports = NotificationModel;
module.exports.setSocketManager = setSocketManager;
module.exports.getSocketManager = getSocketManager;
