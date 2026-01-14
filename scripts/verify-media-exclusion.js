require('dotenv').config();
const mongoose = require('mongoose');
const Message = require('../src/models/Message');
const Media = require('../src/models/Media');
const User = require('../src/models/User');

async function verifyMediaExclusion() {
  try {
    // MongoDB bağlantısı
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ MongoDB connected');

    // Test kullanıcısı bul
    const testUser = await User.findOne({ other: { $ne: true } }).limit(1);
    if (!testUser) {
      console.log('❌ No test user found');
      return;
    }

    console.log(`👤 Test user: ${testUser.name || testUser.email} (${testUser._id})`);

    // Bu kullanıcıya gönderilen otomatik call mesajlarını bul
    const existingCalls = await Message.find({
      receiverId: testUser._id,
      messageType: 'call_dialed',
      'metadata.mediaId': { $exists: true },
      'metadata.isAutomatic': true
    }).select('metadata.mediaId metadata.mediaType createdAt');

    console.log(`📞 Existing automatic calls: ${existingCalls.length}`);
    
    if (existingCalls.length > 0) {
      console.log('📋 Previously used media IDs:');
      existingCalls.forEach((call, index) => {
        console.log(`   ${index + 1}. ${call.metadata.mediaId} (${call.metadata.mediaType}) - ${call.createdAt}`);
      });

      // Exclude edilecek mediaId'leri çıkar
      const excludedMediaIds = existingCalls.map(msg => msg.metadata.mediaId);
      
      // Toplam aktif media sayısı
      const totalMedia = await Media.countDocuments({ 
        isActive: true, 
        type: { $in: ['video', 'audio'] } 
      });
      
      // Exclude edildikten sonra kalan media sayısı
      const availableMedia = await Media.countDocuments({ 
        isActive: true, 
        type: { $in: ['video', 'audio'] },
        _id: { $nin: excludedMediaIds }
      });

      console.log(`\n📊 Media Statistics:`);
      console.log(`   Total active media: ${totalMedia}`);
      console.log(`   Excluded media: ${excludedMediaIds.length}`);
      console.log(`   Available media: ${availableMedia}`);
      console.log(`   Exclusion percentage: ${((excludedMediaIds.length / totalMedia) * 100).toFixed(1)}%`);

      if (availableMedia > 0) {
        console.log('✅ Media exclusion logic should work - there are available media items');
      } else {
        console.log('⚠️ Warning: All media has been used for this user');
      }
    } else {
      console.log('ℹ️ No previous automatic calls found for this user');
      
      const totalMedia = await Media.countDocuments({ 
        isActive: true, 
        type: { $in: ['video', 'audio'] } 
      });
      console.log(`📊 Total available media: ${totalMedia}`);
    }

    // Tüm kullanıcılar için istatistik
    console.log('\n📈 Global Statistics:');
    const totalAutomaticCalls = await Message.countDocuments({
      messageType: 'call_dialed',
      'metadata.isAutomatic': true
    });
    
    const uniqueUsersWithCalls = await Message.distinct('receiverId', {
      messageType: 'call_dialed',
      'metadata.isAutomatic': true
    });

    console.log(`   Total automatic calls sent: ${totalAutomaticCalls}`);
    console.log(`   Users who received automatic calls: ${uniqueUsersWithCalls.length}`);
    
    if (totalAutomaticCalls > 0) {
      console.log(`   Average calls per user: ${(totalAutomaticCalls / uniqueUsersWithCalls.length).toFixed(1)}`);
    }

    console.log('\n✅ Verification completed successfully!');

  } catch (error) {
    console.error('❌ Error during verification:', error);
  } finally {
    await mongoose.disconnect();
    console.log('🔌 MongoDB disconnected');
  }
}

verifyMediaExclusion();