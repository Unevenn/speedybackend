const mongoose = require('mongoose');
const User = require('../src/models/User');
const Media = require('../src/models/Media');
const Trigger = require('../src/models/Trigger');
const Match = require('../src/models/Match');
const Message = require('../src/models/Message');
const triggerService = require('../src/services/triggerService');
require('dotenv').config();

async function connectDB() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ MongoDB bağlantısı başarılı');
  } catch (error) {
    console.error('❌ MongoDB bağlantı hatası:', error);
    process.exit(1);
  }
}

async function createTestMedia() {
  try {
    console.log('📹 Creating test media...');
    
    // Test medyaları oluştur
    const testMedias = [
      {
        type: 'video',
        url: 'https://example.com/video1.mp4',
        title: 'Test Video 1',
        description: 'First test video for video call trigger',
        userId: null, // Bot seçimi için null
        isActive: true
      },
      {
        type: 'video', 
        url: 'https://example.com/video2.mp4',
        title: 'Test Video 2',
        description: 'Second test video for video call trigger',
        userId: null,
        isActive: true
      }
    ];

    // Mevcut test medyalarını temizle
    await Media.deleteMany({ title: { $regex: /^Test Video/ } });
    
    // Yeni medyaları ekle
    const createdMedias = await Media.insertMany(testMedias);
    console.log(`✅ ${createdMedias.length} test media created`);
    
    return createdMedias;
  } catch (error) {
    console.error('❌ Error creating test media:', error);
    throw error;
  }
}

async function createTestUser() {
  try {
    console.log('👤 Creating test user...');
    
    // Test kullanıcısı oluştur
    const testUser = new User({
      email: `test_video_call_${Date.now()}@example.com`,
      name: 'Test Video Call User',
      gender: 'male',
      birthDate: new Date('1990-01-01'),
      deviceId: `test_device_${Date.now()}`,
      platform: 'ios',
      deviceLocale: 'tr',
      isActive: true,
      isVerified: true,
      profileImages: ['https://example.com/test-profile.jpg']
    });
    
    await testUser.save();
    console.log(`✅ Test user created: ${testUser._id}`);
    
    return testUser;
  } catch (error) {
    console.error('❌ Error creating test user:', error);
    throw error;
  }
}

async function testVideoCallTriggerCreation(userId) {
  try {
    console.log('🎯 Testing video call trigger creation...');
    
    // Kullanıcı kayıt tetiklemelerini oluştur
    await triggerService.createUserRegistrationTriggers(userId);
    
    // Video call trigger'ının oluşturulduğunu kontrol et
    const videoCallTrigger = await Trigger.findOne({
      userId: userId,
      type: 'video_call_trigger',
      status: 'pending'
    });
    
    if (videoCallTrigger) {
      console.log(`✅ Video call trigger created successfully: ${videoCallTrigger._id}`);
      console.log(`📅 Scheduled at: ${videoCallTrigger.scheduledAt}`);
      return videoCallTrigger;
    } else {
      throw new Error('Video call trigger not found');
    }
  } catch (error) {
    console.error('❌ Error testing video call trigger creation:', error);
    throw error;
  }
}

async function testVideoCallTriggerExecution(triggerId) {
  try {
    console.log('🚀 Testing video call trigger execution...');
    
    // Trigger'ı force run ile çalıştır
    const result = await triggerService.forceRunTrigger(triggerId);
    
    if (result.success) {
      console.log('✅ Video call trigger executed successfully');
      
      // Oluşturulan mesajı kontrol et
      const callMessage = await Message.findOne({
        messageType: 'call_dialed'
      }).sort({ createdAt: -1 });
      
      if (callMessage) {
        console.log(`✅ Call message created: ${callMessage._id}`);
        console.log(`📞 Message type: ${callMessage.messageType}`);
        console.log(`🎬 Media data:`, callMessage.mediaData);
        
        // Match'i kontrol et
        const match = await Match.findById(callMessage.matchId);
        if (match) {
          console.log(`✅ Match found: ${match._id}`);
          console.log(`👥 Participants: ${match.participants}`);
        }
        
        return { message: callMessage, match };
      } else {
        throw new Error('Call message not found');
      }
    } else {
      throw new Error(`Trigger execution failed: ${result.error}`);
    }
  } catch (error) {
    console.error('❌ Error testing video call trigger execution:', error);
    throw error;
  }
}

async function testMediaSelection() {
  try {
    console.log('🎲 Testing media selection...');
    
    // Rastgele medya seçimini test et
    const randomMedia = await Media.getRandomMedia();
    
    if (randomMedia) {
      console.log(`✅ Random media selected: ${randomMedia._id}`);
      console.log(`🎬 Media type: ${randomMedia.type}`);
      console.log(`🔗 Media URL: ${randomMedia.url}`);
      console.log(`👤 User ID: ${randomMedia.userId || 'null (random bot will be selected)'}`);
      return randomMedia;
    } else {
      throw new Error('No media found');
    }
  } catch (error) {
    console.error('❌ Error testing media selection:', error);
    throw error;
  }
}

async function testBotSelection(excludeUserId) {
  try {
    console.log('🤖 Testing bot selection...');
    
    // Bot seçimini test et
    const selectedBot = await triggerService.selectRandomBot(excludeUserId);
    
    if (selectedBot) {
      console.log(`✅ Random bot selected: ${selectedBot._id}`);
      console.log(`🤖 Bot name: ${selectedBot.name}`);
      console.log(`🔧 Bot other config:`, selectedBot.other);
      return selectedBot;
    } else {
      throw new Error('No suitable bot found');
    }
  } catch (error) {
    console.error('❌ Error testing bot selection:', error);
    throw error;
  }
}

async function cleanupTestData(userId) {
  try {
    console.log('🧹 Cleaning up test data...');
    
    // Test kullanıcısını sil
    await User.findByIdAndDelete(userId);
    
    // Test medyalarını sil
    await Media.deleteMany({ title: { $regex: /^Test Video/ } });
    
    // Test trigger'larını sil
    await Trigger.deleteMany({ userId: userId });
    
    // Test mesajlarını sil
    await Message.deleteMany({ 
      $or: [
        { senderId: userId },
        { receiverId: userId }
      ]
    });
    
    // Test match'lerini sil
    await Match.deleteMany({
      participants: userId
    });
    
    console.log('✅ Test data cleaned up');
  } catch (error) {
    console.error('❌ Error cleaning up test data:', error);
  }
}

async function runCompleteTest() {
  try {
    console.log('🎬 Starting complete video call trigger test...\n');
    
    // 1. Test medyaları oluştur
    await createTestMedia();
    console.log('');
    
    // 2. Test kullanıcısı oluştur
    const testUser = await createTestUser();
    console.log('');
    
    // 3. Medya seçimini test et
    await testMediaSelection();
    console.log('');
    
    // 4. Bot seçimini test et
    await testBotSelection(testUser._id);
    console.log('');
    
    // 5. Video call trigger oluşturulmasını test et
    const trigger = await testVideoCallTriggerCreation(testUser._id);
    console.log('');
    
    // 6. Video call trigger çalıştırılmasını test et
    const result = await testVideoCallTriggerExecution(trigger._id);
    console.log('');
    
    console.log('🎉 All tests completed successfully!');
    console.log('📊 Test Results Summary:');
    console.log(`   - User ID: ${testUser._id}`);
    console.log(`   - Trigger ID: ${trigger._id}`);
    console.log(`   - Message ID: ${result.message._id}`);
    console.log(`   - Match ID: ${result.match._id}`);
    
    // Test verilerini temizle
    await cleanupTestData(testUser._id);
    
  } catch (error) {
    console.error('❌ Test failed:', error);
    throw error;
  }
}

async function main() {
  await connectDB();
  
  try {
    await runCompleteTest();
    console.log('\n✅ Video call trigger test completed successfully');
  } catch (error) {
    console.error('\n❌ Video call trigger test failed:', error);
  } finally {
    await mongoose.disconnect();
    console.log('📡 Database connection closed');
  }
}

if (require.main === module) {
  main().catch(console.error);
}

module.exports = {
  createTestMedia,
  createTestUser,
  testVideoCallTriggerCreation,
  testVideoCallTriggerExecution,
  testMediaSelection,
  testBotSelection,
  runCompleteTest
};