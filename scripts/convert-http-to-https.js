const mongoose = require('mongoose');
require('dotenv').config();

// Import User model
const User = require('../src/models/User');

async function convertHttpToHttps() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      dbName:"speedy"
    });
    console.log('MongoDB bağlantısı başarılı');

    // Tüm kullanıcıları çek ve manuel kontrol et
    console.log('Tüm kullanıcıları çekiliyor...');
    const allUsers = await User.find({});
    console.log(`Toplam ${allUsers.length} kullanıcı bulundu`);

    let usersWithHttp = [];
    let totalHttpUrls = 0;

    // Her kullanıcıyı manuel kontrol et
    for (const user of allUsers) {
      if (user.profileImages && user.profileImages.length > 0) {
        let hasHttpUrls = false;
        const httpUrls = [];
        
        for (const imageUrl of user.profileImages) {
          if (imageUrl && typeof imageUrl === 'string') {
            const trimmedUrl = imageUrl.trim();
            if (trimmedUrl.includes('http://')) {
              hasHttpUrls = true;
              httpUrls.push(imageUrl);
              totalHttpUrls++;
            }
          }
        }
        
        if (hasHttpUrls) {
          usersWithHttp.push({
            user: user,
            httpUrls: httpUrls
          });
        }
      }
    }

    console.log(`\n📊 Manuel Kontrol Sonuçları:`);
    console.log(`HTTP URL'si bulunan kullanıcı sayısı: ${usersWithHttp.length}`);
    console.log(`Toplam HTTP URL sayısı: ${totalHttpUrls}`);

    if (usersWithHttp.length > 0) {
      console.log(`\n🔍 İlk 3 kullanıcının detayları:`);
      for (let i = 0; i < Math.min(3, usersWithHttp.length); i++) {
        const userInfo = usersWithHttp[i];
        console.log(`\n${i + 1}. Kullanıcı: ${userInfo.user.name} (ID: ${userInfo.user._id})`);
        console.log(`   HTTP URL'leri:`);
        userInfo.httpUrls.forEach((url, index) => {
          console.log(`   ${index + 1}. "${url}"`);
          console.log(`      -> "${url.trim().replace('http://', 'https://')}"`);
        });
      }
    }

    let updatedCount = 0;

    // Manuel bulunan kullanıcıları güncelle
    for (const userInfo of usersWithHttp) {
      const user = userInfo.user;
      let hasChanges = false;
      const updatedImages = user.profileImages.map(imageUrl => {
        if (imageUrl && typeof imageUrl === 'string') {
          const trimmedUrl = imageUrl.trim();
          if (trimmedUrl.includes('http://')) {
            hasChanges = true;
            return trimmedUrl.replace('http://', 'https://');
          }
        }
        return imageUrl;
      });

      if (hasChanges) {
        // Update the user's profileImages
        await User.findByIdAndUpdate(
          user._id,
          { profileImages: updatedImages },
          { new: true }
        );
        
        updatedCount++;
        console.log(`\n✅ Kullanıcı güncellendi: ${user._id} - ${user.name}`);
        console.log(`   Güncellenen URL sayısı: ${userInfo.httpUrls.length}`);
      }
    }

    console.log(`\n✅ İşlem tamamlandı!`);
    console.log(`📊 Toplam ${updatedCount} kullanıcının profil resimleri güncellendi`);

    // Verify the changes - manuel kontrol
    console.log('\n🔍 Doğrulama yapılıyor...');
    const remainingUsers = await User.find({});
    let remainingHttpCount = 0;
    
    for (const user of remainingUsers) {
      if (user.profileImages && user.profileImages.length > 0) {
        for (const imageUrl of user.profileImages) {
          if (imageUrl && typeof imageUrl === 'string') {
            const trimmedUrl = imageUrl.trim();
            if (trimmedUrl.includes('http://')) {
              remainingHttpCount++;
            }
          }
        }
      }
    }

    if (remainingHttpCount === 0) {
      console.log('✅ Tüm HTTP URL\'leri başarıyla HTTPS\'e dönüştürüldü');
    } else {
      console.log(`⚠️  Hala ${remainingHttpCount} adet HTTP URL bulunuyor`);
    }

  } catch (error) {
    console.error('❌ Hata oluştu:', error);
  } finally {
    // Close MongoDB connection
    await mongoose.connection.close();
    console.log('MongoDB bağlantısı kapatıldı');
  }
}

// Run the script
convertHttpToHttps();