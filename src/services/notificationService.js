const nodemailer = require('nodemailer');
const twilio = require('twilio');
const admin = require('firebase-admin');
const path = require('path');
const fs = require('fs');
const Notification = require('../models/Notification');

// Initialize Firebase Admin SDK for push notifications
let firebaseApp = null;
try {
  // Check if Firebase Admin SDK is already initialized
  if (admin.apps.length === 0) {
    const serviceAccountPath = path.join(__dirname, '../../service.json');
    if (fs.existsSync(serviceAccountPath)) {
      const serviceAccount = require(serviceAccountPath);
      firebaseApp = admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: 'speedyfastmatch'
      });

    } else {
      console.warn('Firebase service account file not found at:', serviceAccountPath);
    }
  } else {
    firebaseApp = admin.app();
    console.log('Firebase Admin SDK already initialized, using existing instance');
  }
} catch (error) {
  console.warn('Firebase Admin SDK not initialized:', error.message);
}

// Email transporter setup
let emailTransporter = null;
try {
  if (process.env.EMAIL_HOST && process.env.EMAIL_USER && process.env.EMAIL_PASS) {
    emailTransporter = nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port: process.env.EMAIL_PORT || 587,
      secure: process.env.EMAIL_PORT == 465,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });
  }
} catch (error) {
  console.warn('Email transporter not initialized:', error.message);
}

// Twilio client setup
let twilioClient = null;
try {
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_ACCOUNT_SID.startsWith('AC')) {
    twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
  }
} catch (error) {
  console.warn('Twilio client not initialized:', error.message);
}

class NotificationService {
  constructor(socketManager = null) {
    this.socketManager = socketManager;
    this.emailTemplates = this.loadEmailTemplates();
  }

  loadEmailTemplates() {
    const templatesDir = path.join(__dirname, '../templates/email');
    const templates = {};

    try {
      if (fs.existsSync(templatesDir)) {
        const files = fs.readdirSync(templatesDir);
        files.forEach(file => {
          if (file.endsWith('.html')) {
            const templateName = path.basename(file, '.html');
            templates[templateName] = fs.readFileSync(path.join(templatesDir, file), 'utf8');
          }
        });
      }
    } catch (error) {
      console.warn('Error loading email templates:', error.message);
    }

    return templates;
  }
  // Notification channel mapping for Flutter app
  getNotificationChannel(notificationType) {
    const channelMap = {
      'match': 'matched_notifications',
      'message': 'message_notifications',
      'like': 'like_notifications',
      'calling': 'calling_notifications',
      'video_call_dialed': 'calling_notifications',
      'voice_call_dialed': 'calling_notifications',
      'system': 'system_channel',
      'level_up': 'rosette_notifications',
      'rosette_level_up': 'rosette_notifications',
      'default': 'message_notifications'
    };

    return channelMap[notificationType] || channelMap['default'];
  }

  // Get sound file name based on notification type
  getSoundFileName(notificationType) {
    const soundMap = {
      'match': 'matched',
      'message': 'message',
      'like': 'like',
      'calling': 'calling',
      'video_call_dialed': 'calling',
      'voice_call_dialed': 'calling',
      'level_up': 'level_up',
      'rosette_level_up': 'level_up',
      'default': 'default'
    };

    return soundMap[notificationType] || soundMap['default'];
  }
  // Send push notification
  // URL validation helper function
  isValidUrl(string) {
    if (!string || typeof string !== 'string') return false;
    try {
      const url = new URL(string);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch (_) {
      return false;
    }
  }

  async sendPushNotification(deviceTokens, notification, data = {}) {
    if (!firebaseApp || !deviceTokens || deviceTokens.length === 0) {
      return { success: false, error: 'Firebase not initialized or no device tokens' };
    }

    try {
      const messaging = admin.messaging();
      const tokens = Array.isArray(deviceTokens) ? deviceTokens : [deviceTokens];

      // Convert all data values to strings as required by FCM
      const stringData = {};
      if (data && typeof data === 'object') {
        Object.keys(data).forEach(key => {
          stringData[key] = String(data[key]);
        });
      }

      // Get appropriate channel for notification type
      const channelId = this.getNotificationChannel(data.type || 'default');

      const results = [];

      // Get sound file name based on notification type
      const soundFile = this.getSoundFileName(data.type || 'default');

      // Validate and sanitize imageUrl
      const validImageUrl = this.isValidUrl(notification.imageUrl) ? notification.imageUrl : null;

      // Send to each token individually for better error handling
      for (const token of tokens) {

        // Build notification object conditionally
        const notificationPayload = {
          title: notification.title,
          body: notification.body,
        };

        // Only add imageUrl if it's valid
        if (validImageUrl) {
          notificationPayload.imageUrl = validImageUrl;
        }

        // Build android notification object conditionally
        const androidNotification = {
          channelId: channelId,
          sound: soundFile,
          defaultSound: false,
          defaultVibrateTimings: false,
          vibrateTimingsMillis: [0, 250, 250, 250],
        };

        // Only add imageUrl if it's valid
        if (validImageUrl) {
          androidNotification.imageUrl = validImageUrl;
        }

        const message = {
          token: token,
          notification: notificationPayload,
          data: stringData,
          android: {
            notification: androidNotification,
            priority: 'high',
          },
          apns: {
            payload: {
              aps: {
                sound: soundFile,
                badge: data.badgeCount || 1,
                category: data.category || 'general',
                'mutable-content': validImageUrl ? 1 : 0,
              },
            },
            fcm_options: validImageUrl ? {
              image: validImageUrl
            } : undefined,
          },
        };

        try {
          const response = await messaging.send(message);

          results.push({ success: true, messageId: response, token });
        } catch (error) {

          if (error && error.message === 'Requested entity was not found.') {
            // Do not include the error field for this specific case
            results.push({ success: false, token });
          } else {
            results.push({ success: false, error: error.message, token });
          }
        }
      }

      const successCount = results.filter(r => r.success).length;
      const failureCount = results.filter(r => !r.success).length;
      const failedTokens = results.filter(r => !r.success).map(r => r.token);

      return {
        success: successCount > 0,
        successCount,
        failureCount,
        failedTokens,
        results
      };
    } catch (error) {
      console.error('Error sending push notification:', error);
      return { success: false, error: error.message };
    }
  }

  // Send email
  async sendEmail(to, subject, template, data = {}) {
    if (!emailTransporter) {
      return { success: false, error: 'Email transporter not initialized' };
    }

    try {
      let html = this.emailTemplates[template] || template;

      // Replace template variables
      Object.keys(data).forEach(key => {
        const regex = new RegExp(`{{${key}}}`, 'g');
        html = html.replace(regex, data[key]);
      });

      const mailOptions = {
        from: `${process.env.APP_NAME || 'speedy'} <${process.env.EMAIL_FROM || process.env.EMAIL_USER}>`,
        to,
        subject,
        html,
      };

      const result = await emailTransporter.sendMail(mailOptions);
      return { success: true, messageId: result.messageId };
    } catch (error) {
      console.error('Error sending email:', error);
      return { success: false, error: error.message };
    }
  }

  // Send SMS
  async sendSMS(to, message) {
    if (!twilioClient) {
      return { success: false, error: 'Twilio client not initialized' };
    }

    try {
      const result = await twilioClient.messages.create({
        body: message,
        from: process.env.TWILIO_PHONE_NUMBER,
        to,
      });

      return { success: true, sid: result.sid };
    } catch (error) {
      console.error('Error sending SMS:', error);
      return { success: false, error: error.message };
    }
  }



  // Send comprehensive notification (all channels)
  async sendNotification(user, notification, options = {}) {
    const results = {};

    try {
      // Create notification in database (if not disabled)
      if (options.saveToDatabase !== false) {
        results.database = await Notification.create({
          userId: user._id,
          title: notification.title,
          message: notification.message,
          type: notification.type,
          data: notification.data || {}
        });
      }



      // Send push notification
      if (options.push !== false && user.deviceTokens && user.deviceTokens.length > 0) {
        results.push = await this.sendPushNotification(
          user.deviceTokens,
          {
            title: notification.title,
            body: notification.message,
            imageUrl: notification.data?.imageUrl,
          },
          {
            type: notification.type,
            ...notification.data,
            badgeCount: user.unreadNotificationsCount || 1,
          }
        );
      }

      // Send email notification
      if (options.email !== false && user.email && user.preferences?.emailNotifications) {
        const emailTemplate = this.getEmailTemplate(notification.type);
        if (emailTemplate) {
          results.email = await this.sendEmail(
            user.email,
            notification.title,
            emailTemplate,
            {
              userName: user.name,
              message: notification.message,
              appName: process.env.APP_NAME || 'speedy',
              appUrl: process.env.FRONTEND_URL || 'https://speedy.app',
              ...notification.data,
            }
          );
        }
      }

      // Send SMS notification (for critical notifications only)
      if (options.sms && user.phone && this.isCriticalNotification(notification.type)) {
        results.sms = await this.sendSMS(
          user.phone,
          `${process.env.APP_NAME || 'speedy'}: ${notification.message}`
        );
      }

      return results;
    } catch (error) {
      console.error('Error sending comprehensive notification:', error);
      return { error: error.message };
    }
  }

  // Get email template for notification type
  getEmailTemplate(notificationType) {
    const templateMap = {
      'new_match': 'new_match',
      'new_message': 'new_message',
      'new_like': 'new_like',
      'profile_viewed': 'profile_viewed',
      'account_verification': 'account_verification',
      'password_reset': 'password_reset',
      'account_suspended': 'account_suspended',
      'premium_expired': 'premium_expired',
      'welcome': 'welcome',
    };

    return templateMap[notificationType] || 'general';
  }

  // Check if notification is critical (requires SMS)
  isCriticalNotification(notificationType) {
    const criticalTypes = [
      'account_suspended',
      'account_banned',
      'security_alert',
      'password_reset',
    ];

    return criticalTypes.includes(notificationType);
  }

  // Send welcome email
  async sendWelcomeEmail(user) {
    return this.sendEmail(
      user.email,
      `Welcome to ${process.env.APP_NAME || 'speedy'}!`,
      'welcome',
      {
        userName: user.name,
        appName: process.env.APP_NAME || 'speedy',
        appUrl: process.env.FRONTEND_URL || 'https://speedy.app',
        supportEmail: process.env.SUPPORT_EMAIL || 'support@speedy.app',
      }
    );
  }

  // Send password reset email
  async sendPasswordResetEmail(user, resetToken) {
    const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${resetToken}`;

    return this.sendEmail(
      user.email,
      'Reset Your Password',
      'password_reset',
      {
        userName: user.name,
        resetUrl,
        appName: process.env.APP_NAME || 'speedy',
        expiryTime: '1 hour',
      }
    );
  }

  // Send email verification
  async sendEmailVerification(user, verificationToken) {
    const verificationUrl = `${process.env.FRONTEND_URL}/verify-email?token=${verificationToken}`;

    return this.sendEmail(
      user.email,
      'Verify Your Email Address',
      'email_verification',
      {
        userName: user.name,
        verificationUrl,
        appName: process.env.APP_NAME || 'speedy',
      }
    );
  }

  // Send account suspension notification
  async sendAccountSuspensionEmail(user, reason, duration) {
    return this.sendEmail(
      user.email,
      'Account Suspended',
      'account_suspended',
      {
        userName: user.name,
        reason,
        duration,
        appName: process.env.APP_NAME || 'speedy',
        supportEmail: process.env.SUPPORT_EMAIL || 'support@speedy.app',
      }
    );
  }

  // Send bulk notifications
  async sendBulkNotifications(users, notification, options = {}) {
    const results = [];
    const batchSize = 100; // Process in batches to avoid overwhelming services

    for (let i = 0; i < users.length; i += batchSize) {
      const batch = users.slice(i, i + batchSize);
      const batchPromises = batch.map(user =>
        this.sendNotification(user, notification, options)
      );

      try {
        const batchResults = await Promise.allSettled(batchPromises);
        results.push(...batchResults);
      } catch (error) {
        console.error('Error sending bulk notifications batch:', error);
      }

      // Add delay between batches to respect rate limits
      if (i + batchSize < users.length) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }

    return results;
  }

  // Get sound file name based on notification type
  getSoundFileName(notificationType) {
    const soundMap = {
      'message': 'message',
      'match': 'matched',
      'like': 'like',
      'calling': 'calling',
      'call': 'calling',
      'default': 'message'
    };

    return soundMap[notificationType] || soundMap['default'];
  }

  // Clean up invalid device tokens
  async cleanupInvalidTokens(failedTokens) {
    if (!failedTokens || failedTokens.length === 0) return;

    try {
      const User = require('../models/User');
      await User.updateMany(
        { deviceTokens: { $in: failedTokens } },
        { $pull: { deviceTokens: { $in: failedTokens } } }
      );


    } catch (error) {
      console.error('Error cleaning up invalid tokens:', error);
    }
  }

  async sendLowCreditNotification(userOrId, currentCredit) {
    try {
      const User = require('../models/User');
      const { getLocalizedText, getUserLocale } = require('../utils/localization');
      const Notification = require('../models/Notification');
      const user = (userOrId && userOrId._id) ? userOrId : await User.findById(userOrId).select('deviceLocale deviceTokens pushToken unreadNotificationsCount name');
      if (!user) return { success: false, error: 'User not found' };
      const locale = getUserLocale(user);
      const title = getLocalizedText('low_credit_title', locale);
      const message = getLocalizedText('low_credit_body', locale, { credit: currentCredit });
      await Notification.create({
        userId: user._id,
        title,
        message,
        type: 'system',
        data: { type: 'low_credit', currentCredit, showPurchaseButton: true }
      });
      const tokens = Array.isArray(user.deviceTokens) && user.deviceTokens.length > 0
        ? user.deviceTokens
        : (user.pushToken ? [user.pushToken] : []);
      if (tokens.length > 0) {
        await this.sendPushNotification(tokens, { title, body: message }, { type: 'low_credit', currentCredit, category: 'system', showPurchaseButton: true });
      }
      if (this.socketManager) {
        this.socketManager.sendToUser(user._id.toString(), 'notification_created', {
          notification: { userId: user._id, title, message, type: 'system', data: { type: 'low_credit', currentCredit, showPurchaseButton: true } },
          type: 'system'
        });
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
  async sendPurchaseNotification(userOrId, credits, productType = 'one_time', productId = null) {
    try {
      const User = require('../models/User');
      const { getLocalizedText, getUserLocale } = require('../utils/localization');
      const Notification = require('../models/Notification');
      const user = (userOrId && userOrId._id) ? userOrId : await User.findById(userOrId).select('deviceLocale deviceTokens pushToken unreadNotificationsCount name');
      if (!user) return { success: false, error: 'User not found' };
      const locale = getUserLocale(user);
      const keyPrefix = productType === 'subscription' ? 'purchase_subscription' : 'purchase_onetime';
      const title = getLocalizedText(`${keyPrefix}_title`, locale);
      const message = getLocalizedText(`${keyPrefix}_body`, locale, { credits });
      await Notification.create({
        userId: user._id,
        title,
        message,
        type: 'system',
        data: { type: 'purchase', productType, credits, productId }
      });
      const tokens = Array.isArray(user.deviceTokens) && user.deviceTokens.length > 0
        ? user.deviceTokens
        : (user.pushToken ? [user.pushToken] : []);
      if (tokens.length > 0) {
        await this.sendPushNotification(tokens, { title, body: message }, { type: 'system', productType, credits, productId, category: 'system' });
      }
      if (this.socketManager) {
        this.socketManager.sendToUser(user._id.toString(), 'notification_created', {
          notification: { userId: user._id, title, message, type: 'system', data: { type: 'purchase', productType, credits, productId } },
          type: 'system'
        });
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
}

module.exports = NotificationService;