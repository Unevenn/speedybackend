const NotificationService = require('../services/notificationService');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { getLocalizedText, getUserLocale } = require('../utils/localization');

// Initialize notification service
let notificationService = null;

// URL validation helper function
const isValidImageUrl = (url) => {
  if (!url || typeof url !== 'string') return false;
  try {
    const urlObj = new URL(url);
    const isValidProtocol = (urlObj.protocol === 'http:' || urlObj.protocol === 'https:');
    const hasValidLength = url.length > 0 && url.length < 2048; // Firebase has URL length limits
    const isNotEmpty = url.trim().length > 0;
    
    return isValidProtocol && hasValidLength && isNotEmpty;
  } catch (error) {

    return false;
  }
};

const initializeNotificationService = (socketManager = null) => {
  if (!notificationService) {
    notificationService = new NotificationService(socketManager);
  }
  return notificationService;
};

// Send push notification to specific user
const sendPushToUser = async (userId, notification, data = {}) => {
  try {
    if (!notificationService) {
      console.warn('Notification service not initialized');
      return { success: false, error: 'Service not initialized' };
    }

    // Get user's push token
    const user = await User.findById(userId).select('pushToken notificationSettings preferences');
    if (!user || !user.pushToken) {

      return { success: false, error: 'No push token' };
    }

    // Send push notification
    const result = await notificationService.sendPushNotification(
      [user.pushToken],
      notification,
      {
        ...data,
        userId: userId.toString(),
        timestamp: new Date().toISOString()
      }
    );

    
    return result;
  } catch (error) {
    console.error('Error sending push notification to user:', error);
    return { success: false, error: error.message };
  }
};

// Send push notification to multiple users
const sendPushToUsers = async (userIds, notification, data = {}) => {
  try {
    if (!notificationService) {
      console.warn('Notification service not initialized');
      return { success: false, error: 'Service not initialized' };
    }

    // Get users' push tokens
    const users = await User.find({
      _id: { $in: userIds },
      pushToken: { $exists: true, $ne: null }
    }).select('pushToken notificationSettings preferences');
    
    // Filter users who have notifications enabled
    const validUsers = users.filter(user => {
      const hasNotificationsEnabled = (
        user.notificationSettings?.newMessages !== false &&
        user.preferences?.pushNotifications !== false
      );
      return hasNotificationsEnabled;
    });

    if (validUsers.length === 0) {

      return { success: false, error: 'No valid push tokens' };
    }

    const pushTokens = validUsers.map(user => user.pushToken);

    // Send push notifications
    const result = await notificationService.sendPushNotification(
      pushTokens,
      notification,
      {
        ...data,
        timestamp: new Date().toISOString()
      }
    );


    return result;
  } catch (error) {
    console.error('Error sending push notifications to users:', error);
    return { success: false, error: error.message };
  }
};

// Send notification for new message
const sendNewMessageNotification = async (senderId, receiverId, messageContent, chatId, messageType = 'text') => {
  try {
    // Get sender and receiver info
    const [sender, receiver] = await Promise.all([
      User.findById(senderId).select('name profileImages'),
      User.findById(receiverId).select('deviceLocale')
    ]);
    
    if (!sender) {
      console.error('Sender not found:', senderId);
      return { success: false, error: 'Sender not found' };
    }

    // Get receiver's locale for localization
    const receiverLocale = getUserLocale(receiver);
    
    // Determine notification body based on message type
    let notificationBodyKey = 'new_message_body';
    let notificationTitleKey = 'new_message_title';
    let notificationBody = messageContent;
    let notificationTitle = getLocalizedText(notificationTitleKey, receiverLocale, { name: sender.name });
    let notificationIcon = null; // Default icon
    
    switch (messageType) {
      case 'image':
        notificationBodyKey = 'new_image_message_body';
        notificationBody = getLocalizedText(notificationBodyKey, receiverLocale);
        break;
      case 'video':
        notificationBodyKey = 'new_video_message_body';
        notificationBody = getLocalizedText(notificationBodyKey, receiverLocale);
        break;
      case 'voice':
        notificationBodyKey = 'new_voice_message_body';
        notificationBody = getLocalizedText(notificationBodyKey, receiverLocale);
        break;
      case 'calling':
        notificationTitleKey = 'new_voice_call_title';
        notificationBodyKey = 'new_voice_call_body';
        notificationTitle = getLocalizedText(notificationTitleKey, receiverLocale, { name: sender.name });
        notificationBody = getLocalizedText(notificationBodyKey, receiverLocale);
        notificationIcon = 'voice_call'; // Special icon for voice calls
        break;
      case 'video_call_dialed':
        notificationTitleKey = 'new_video_call_title';
        notificationBodyKey = 'new_video_call_body';
        notificationTitle = getLocalizedText(notificationTitleKey, receiverLocale, { name: sender.name });
        notificationBody = getLocalizedText(notificationBodyKey, receiverLocale);
        notificationIcon = 'video_call'; // Special icon for video calls
        break;
      case 'voice_call_dialed':
        notificationTitleKey = 'new_voice_call_title';
        notificationBodyKey = 'new_voice_call_body';
        notificationTitle = getLocalizedText(notificationTitleKey, receiverLocale, { name: sender.name });
        notificationBody = getLocalizedText(notificationBodyKey, receiverLocale);
        notificationIcon = 'voice_call'; // Special icon for voice calls
        break;
      default:
        // For text messages, use the actual content (truncated if needed)
        notificationBody = messageContent.length > 50 ? messageContent.substring(0, 50) + '...' : messageContent;
        break;
    }
    
    const imageUrl = isValidImageUrl(sender.profileImages[0]) ? sender.profileImages[0] : null;
  
    
    const notification = {
      title: notificationTitle,
      body: notificationBody,
      imageUrl: imageUrl,
      icon: notificationIcon // Add icon to notification object
    };

    const data = {
      type: messageType,
      senderId: senderId.toString(),
      chatId: chatId.toString(),
      category: 'message',
      messageType: messageType,
      userImage: sender.profileImages?.[0] || '',
      icon: notificationIcon // Add icon to data
    };

    // Create notification in database
    await Notification.createMessageNotification(receiverId, sender, messageContent, messageType);

    // Send push notificationz
    const result = await sendPushToUser(receiverId, notification, data);



    return result;
  } catch (error) {
    console.error('Error sending new message notification:', error);
    return { success: false, error: error.message };
  }
};

// Send notification for new match
const sendNewMatchNotification = async (userId1, userId2) => {
  try {
    // Get both users' info including locale preferences
    const [user1, user2] = await Promise.all([
      User.findById(userId1).select('name deviceLocale profileImages'),
      User.findById(userId2).select('name deviceLocale profileImages')
    ]);

    if (!user1 || !user2) {
      console.error('One or both users not found:', { userId1, userId2 });
      return { success: false, error: 'Users not found' };
    }

    // Get users' locales for localization
    const user1Locale = getUserLocale(user1);
    const user2Locale = getUserLocale(user2);

    // Send notification to user1 about user2
    const notification1 = {
      title: getLocalizedText('new_match_title', user1Locale),
      body: getLocalizedText('new_match_message', user1Locale, { name: user2.name }),
      imageUrl: isValidImageUrl(user2.profileImages?.[0]) ? user2.profileImages?.[0]   : null
    };

    // Send notification to user2 about user1
    const notification2 = {
      title: getLocalizedText('new_match_title', user2Locale),
      body: getLocalizedText('new_match_message', user2Locale, { name: user1.name }),
      imageUrl: isValidImageUrl(user1.profileImages?.[0]) ? user1.profileImages?.[0] : null
    };

    const data = {
      type: 'match',
      category: 'match',
      userImage: user1.profileImages?.[0] || '',
    };

    // Create notifications in database for both users
    await Promise.all([
      Notification.createMatchNotification(userId1, user2),
      Notification.createMatchNotification(userId2, user1)
    ]);

    // Send push notifications to both users
    const [result1, result2] = await Promise.all([
      sendPushToUser(userId1, notification1, { ...data, matchedUserId: userId2.toString() }),
      sendPushToUser(userId2, notification2, { ...data, matchedUserId: userId1.toString() })
    ]);

    // Real-time notifications are handled by socket.js

    return {
      success: true,
      results: { user1: result1, user2: result2 }
    };
  } catch (error) {
    console.error('Error sending new match notification:', error);
    return { success: false, error: error.message };
  }
};

// Send notification for like received
const sendLikeNotification = async (likerId, likedUserId) => {
  try {
    // Get liker and liked user info
    const [liker, likedUser] = await Promise.all([
      User.findById(likerId).select('name profileImages'),
      User.findById(likedUserId).select('deviceLocale')
    ]);
    
    if (!liker) {
      console.error('Liker not found:', likerId);
      return { success: false, error: 'Liker not found' };
    }

    // Get liked user's locale for localization
    const likedUserLocale = getUserLocale(likedUser);

    const notification = {
      title: getLocalizedText('new_like_title', likedUserLocale),
      body: getLocalizedText('new_like_message', likedUserLocale, { name: liker.name }),
      imageUrl: isValidImageUrl(liker.profileImages?.[0]) ? liker.profileImages?.[0] : null
    };

    const data = {
      type: 'like',
      likerId: likerId.toString(),
      category: 'like',
      userImage: liker.profileImages?.[0] || '',
    };

    // Create notification in database
    await Notification.createLikeNotification(likedUserId, liker);

    // Send push notification
    const result = await sendPushToUser(likedUserId, notification, data);

    // Real-time notifications are handled by socket.js

    return result;
  } catch (error) {
    console.error('Error sending like notification:', error);
    return { success: false, error: error.message };
  }
};

// Send notification for super like
const sendSuperLikeNotification = async (superLikerId, superLikedUserId) => {
  try {
    // Get super liker and super liked user info
    const [superLiker, superLikedUser] = await Promise.all([
      User.findById(superLikerId).select('name profileImage'),
      User.findById(superLikedUserId).select('deviceLocale')
    ]);
    
    if (!superLiker) {
      console.error('Super liker not found:', superLikerId);
      return { success: false, error: 'Super liker not found' };
    }

    // Get super liked user's locale for localization
    const superLikedUserLocale = getUserLocale(superLikedUser);

    const notification = {
      title: getLocalizedText('new_super_like_title', superLikedUserLocale),
      body: getLocalizedText('new_super_like_message', superLikedUserLocale, { name: superLiker.name }),
      imageUrl: isValidImageUrl(superLiker.profileImages?.[0]) ? superLiker.profileImages?.[0] : null
    };

    const data = {
      type: 'super_like',
      superLikerId: superLikerId.toString(),
      category: 'super_like',
      userImage: superLiker.profileImages?.[0] || '',
    };

    // Create notification in database
    await Notification.createSuperLikeNotification(superLikedUserId, superLiker, superLikedUserLocale);

    // Send push notification
    const result = await sendPushToUser(superLikedUserId, notification, data);

    // Real-time notifications are handled by socket.js

    return result;
  } catch (error) {
    console.error('Error sending super like notification:', error);
    return { success: false, error: error.message };
  }
};

// Send welcome notification to new user
const sendWelcomeNotification = async (user) => {
  try {

    // Get user's locale for localization
    const userLocale = getUserLocale(user);
    
    const welcomeTitle = getLocalizedText('welcome_title', userLocale);
    const welcomeMessage = getLocalizedText('welcome_message', userLocale, { name: user.firstName || user.name || 'Kullanıcı' });

    const notification = {
      title: welcomeTitle,
      body: welcomeMessage,
      imageUrl: null
    };

    const data = {
      type: 'welcome',
      userId: user._id.toString(),
      category: 'system'
    };

    // Create notification in database
    await Notification.createWelcomeNotification(user._id, welcomeMessage, userLocale);

    // Send push notification if user has push token
    if (user.pushToken) {
      const result = await notificationService.sendPushNotification(
        [user.pushToken],
        {
          title: welcomeTitle,
          body: welcomeMessage
        },
        {
          type: 'welcome',
          userId: user._id.toString(),
          timestamp: new Date().toISOString()
        }
      );


    }

   

    return { success: true };
  } catch (error) {
    console.error('Error sending welcome notification:', error);
    return { success: false, error: error.message };
  }
};

// Middleware function for Express routes
const notificationMiddleware = (req, res, next) => {
  req.sendNotification = {
    pushToUser: sendPushToUser,
    pushToUsers: sendPushToUsers,
    newMessage: sendNewMessageNotification,
    newMatch: sendNewMatchNotification,
    like: sendLikeNotification
  };
  next();
};

module.exports = {
  initializeNotificationService,
  sendPushToUser,
  sendPushToUsers,
  sendNewMessageNotification,
  sendNewMatchNotification,
  sendLikeNotification,
  sendSuperLikeNotification,
  sendWelcomeNotification,
  notificationMiddleware
};