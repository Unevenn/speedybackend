const { sendNewMessageNotification, sendNewMatchNotification, sendLikeNotification, initializeNotificationService } = require('../src/middleware/sendNotification');
const mongoose = require('mongoose');
const User = require('../src/models/User');
require('dotenv').config();

// Test notification functions
async function testNotifications() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/speedy');
    console.log('✅ Connected to MongoDB');
    
    // Initialize notification service
    initializeNotificationService();
    console.log('✅ Notification service initialized');

    // Get real users from database for testing
    const users = await User.find({ pushToken: { $exists: true, $ne: null } }).limit(2).select('_id name pushToken notificationSettings preferences');
    
    if (users.length < 2) {
      console.log('❌ Need at least 2 users with push tokens for testing');
      console.log('Available users:', users.length);
      return;
    }
    
    const testSenderId = users[0]._id;
    const testReceiverId = users[1]._id;
    const testChatId = new mongoose.Types.ObjectId(); // Generate a test chat ID
    
    console.log('📋 Test users:');
    console.log('Sender:', { id: testSenderId, name: users[0].name, hasPushToken: !!users[0].pushToken });
    console.log('Receiver:', { id: testReceiverId, name: users[1].name, hasPushToken: !!users[1].pushToken });
    console.log('Receiver notifications:', {
      newMessages: users[1].notificationSettings?.newMessages,
      pushNotifications: users[1].preferences?.pushNotifications
    });

    console.log('\n🧪 Testing notification system...');

    // Test 1: New Message Notification
    console.log('\n📨 Testing new message notification...');
    try {
      const messageResult = await sendNewMessageNotification(
        testSenderId,
        testReceiverId,
        'Merhaba! Bu bir test mesajıdır.',
        testChatId
      );
      console.log('Message notification result:', messageResult);
    } catch (error) {
      console.error('Message notification error:', error.message);
    }

    // Test 2: New Match Notification
    console.log('\n💖 Testing new match notification...');
    try {
      const matchResult = await sendNewMatchNotification(
        testSenderId,
        testReceiverId
      );
      console.log('Match notification result:', matchResult);
    } catch (error) {
      console.error('Match notification error:', error.message);
    }

    // Test 3: Like Notification
    console.log('\n👍 Testing like notification...');
    try {
      const likeResult = await sendLikeNotification(
        testSenderId,
        testReceiverId
      );
      console.log('Like notification result:', likeResult);
    } catch (error) {
      console.error('Like notification error:', error.message);
    }

    console.log('\n✅ Notification tests completed!');

  } catch (error) {
    console.error('❌ Test failed:', error);
  } finally {
    // Close MongoDB connection
    await mongoose.connection.close();
    console.log('\n🔌 MongoDB connection closed');
    process.exit(0);
  }
}

// Run tests
testNotifications();