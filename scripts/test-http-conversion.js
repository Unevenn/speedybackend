const mongoose = require('mongoose');
require('dotenv').config();

// Import User model
const User = require('../src/models/User');

async function testHttpConversion() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('MongoDB bağlantısı başarılı');

    // First, let's see how many users have HTTP URLs (including those with whitespace)
    const usersWithHttp = await User.find({
      profileImages: { 
        $elemMatch: { 
          $regex: /^\s*http:\/\/.*/ 
        } 
      }
    });

    console.log(`\n📊 Analiz Sonuçları:`);
    console.log(`HTTP URL'si bulunan kullanıcı sayısı: ${usersWithHttp.length}`);

    if (usersWithHttp.length > 0) {
      console.log(`\n🔍 İlk 5 kullanıcının detayları:`);
      
      for (let i = 0; i < Math.min(5, usersWithHttp.length); i++) {
        const user = usersWithHttp[i];
        const httpImages = user.profileImages.filter(img => img.trim().startsWith('http://'));
        
        console.log(`\n${i + 1}. Kullanıcı: ${user.name} (ID: ${user._id})`);
        console.log(`   HTTP resimler: ${httpImages.length} adet`);
        httpImages.forEach((img, index) => {
          const trimmedImg = img.trim();
          console.log(`   ${index + 1}. "${img}" (whitespace dahil)`);
          console.log(`      Temizlenmiş: "${trimmedImg}"`);
          console.log(`      -> ${trimmedImg.replace('http://', 'https://')}`);
        });
      }

      // Test the conversion logic without actually updating
      console.log(`\n🧪 Dönüşüm Testi:`);
      const testUser = usersWithHttp[0];
      const originalImages = [...testUser.profileImages];
      const convertedImages = testUser.profileImages.map(imageUrl => {
        const trimmedUrl = imageUrl.trim();
        if (trimmedUrl.startsWith('http://')) {
          return trimmedUrl.replace('http://', 'https://');
        }
        return imageUrl;
      });

      console.log(`Orijinal: ${JSON.stringify(originalImages, null, 2)}`);
      console.log(`Dönüştürülmüş: ${JSON.stringify(convertedImages, null, 2)}`);
    }

    // Check total users for context
    const totalUsers = await User.countDocuments();
    console.log(`\n📈 Genel İstatistikler:`);
    console.log(`Toplam kullanıcı sayısı: ${totalUsers}`);
    console.log(`HTTP URL'li kullanıcı oranı: ${((usersWithHttp.length / totalUsers) * 100).toFixed(2)}%`);

    // Check for HTTPS URLs
    const usersWithHttps = await User.find({
      profileImages: { 
        $elemMatch: { 
          $regex: /^https:\/\/.*/ 
        } 
      }
    });
    console.log(`HTTPS URL'si bulunan kullanıcı sayısı: ${usersWithHttps.length}`);

  } catch (error) {
    console.error('❌ Hata oluştu:', error);
  } finally {
    // Close MongoDB connection
    await mongoose.connection.close();
    console.log('\nMongoDB bağlantısı kapatıldı');
  }
}

// Run the test
testHttpConversion();