require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../src/models/User');
const Media = require('../src/models/Media');
const Message = require('../src/models/Message');
const Match = require('../src/models/Match');
const triggerService = require('../src/services/triggerService');

// MongoDB connection
const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/speedy');
    console.log('✅ MongoDB connected successfully');
  } catch (error) {
    console.error('❌ MongoDB connection failed:', error);
    process.exit(1);
  }
};

// Test media exclusion logic
async function testMediaExclusion() {
  try {
    console.log('🧪 Testing media exclusion logic...\n');

    // Find a test user (non-bot user)
    const testUser = await User.findOne({ other: { $ne: true } });
    if (!testUser) {
      console.log('❌ No test user found');
      return;
    }

    console.log(`👤 Test user: ${testUser.name || testUser.email} (${testUser._id})`);

    // Get all available video/audio media
    const allMedia = await Media.find({ 
      isActive: true, 
      type: { $in: ['video', 'audio'] } 
    });
    console.log(`📊 Total available media: ${allMedia.length}`);

    // Check existing call messages for this user
    const existingCalls = await Message.find({
      receiverId: testUser._id,
      messageType: 'call_dialed',
      'metadata.mediaId': { $exists: true },
      'metadata.isAutomatic': true
    });
    console.log(`📞 Existing automatic calls for user: ${existingCalls.length}`);

    if (existingCalls.length > 0) {
      console.log('📋 Previously used media IDs:');
      existingCalls.forEach((call, index) => {
        console.log(`   ${index + 1}. ${call.metadata.mediaId} (${call.metadata.mediaType})`);
      });
    }

    // Test the exclusion logic multiple times
    console.log('\n🎲 Testing media selection with exclusion logic:');
    
    for (let i = 1; i <= 5; i++) {
      console.log(`\n--- Test ${i} ---`);
      
      // Get excluded media IDs
      const previousCallMessages = await Message.find({
        receiverId: testUser._id,
        messageType: 'call_dialed',
        'metadata.mediaId': { $exists: true },
        'metadata.isAutomatic': true
      }).select('metadata.mediaId');

      const excludedMediaIds = previousCallMessages.map(msg => msg.metadata.mediaId);


      // Test the getRandomMediaExcluding method
      const selectedMedia = await triggerService.getRandomMediaExcluding(excludedMediaIds, ['video', 'audio']);
      
      if (selectedMedia) {


        
        // Check if this media was already used
        const wasUsed = excludedMediaIds.some(id => id.toString() === selectedMedia._id.toString());
        if (wasUsed) {
          console.log('❌ ERROR: Selected media was already used!');
        } else {
          console.log('✅ Media is new for this user');
        }

        // Simulate sending a call (create a test message)
        const testCallMessage = new Message({
          senderId: new mongoose.Types.ObjectId(), // Dummy bot ID
          receiverId: testUser._id,
          matchId: new mongoose.Types.ObjectId(), // Dummy match ID
          messageType: 'call_dialed',
          content: selectedMedia.url,
          metadata: {
            mediaId: selectedMedia._id,
            mediaType: selectedMedia.type,
            mediaUrl: selectedMedia.url,
            callType: selectedMedia.type === 'video' ? 'video' : 'voice',
            callStatus: 'dialed',
            isAutomatic: true,
            testMessage: true // Mark as test
          }
        });

        await testCallMessage.save();
        console.log(`💾 Test call message created: ${testCallMessage._id}`);
      } else {
        console.log('❌ No media available (all excluded or no media found)');
        break;
      }
    }

    // Clean up test messages
    console.log('\n🧹 Cleaning up test messages...');
    const deleteResult = await Message.deleteMany({
      receiverId: testUser._id,
      'metadata.testMessage': true
    });
    console.log(`🗑️ Deleted ${deleteResult.deletedCount} test messages`);

    console.log('\n✅ Media exclusion test completed successfully!');

  } catch (error) {
    console.error('❌ Error testing media exclusion:', error);
  }
}

// Test the actual sendAutomaticCall method
async function testAutomaticCall() {
  try {
    console.log('\n🚀 Testing sendAutomaticCall method...\n');

    // Find a test user
    const testUser = await User.findOne({ other: { $ne: true } });
    if (!testUser) {
      console.log('❌ No test user found');
      return;
    }

    console.log(`👤 Testing with user: ${testUser.name || testUser.email} (${testUser._id})`);

    // Call the actual method
    const result = await triggerService.sendAutomaticCall(testUser._id.toString());
    
    if (result.success !== false) {
      console.log('✅ Automatic call sent successfully!');
      console.log('📊 Result:', result);
    } else {
      console.log('❌ Automatic call failed:', result.error);
    }

  } catch (error) {
    console.error('❌ Error testing automatic call:', error);
  }
}

// Main test function
async function runTests() {
  await connectDB();
  
  console.log('🎯 Starting Media Exclusion Tests\n');
  console.log('=' .repeat(50));
  
  await testMediaExclusion();
  
  console.log('\n' + '=' .repeat(50));
  
  await testAutomaticCall();
  
  console.log('\n🏁 All tests completed!');
  process.exit(0);
}

// Handle errors
process.on('unhandledRejection', (err) => {
  console.error('❌ Unhandled Promise Rejection:', err);
  process.exit(1);
});

// Run tests
runTests();