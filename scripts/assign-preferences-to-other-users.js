const mongoose = require('mongoose');
require('dotenv').config();

// Import User model
const User = require('../src/models/User');

// MongoDB connection
const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/speedy', {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      dbName: "speedy"
    });
    console.log('MongoDB bağlantısı başarılı');
  } catch (error) {
    console.error('MongoDB bağlantı hatası:', error);
    process.exit(1);
  }
};

// Tercih seçenekleri (Flutter uygulamasından alınan key'ler)
const preferenceOptions = {
  purpose: ['relationship', 'friendship'],
  meetingPlace: ['outside', 'home'],
  outdoorActivity: ['fun', 'chat'],
  indoorActivity: ['activity', 'romantic']
};

/**
 * Rastgele tercih seçenekleri oluşturur
 * @returns {Object} Rastgele tercih objesi
 */
function generateRandomPreferences() {
  return {
    preferencesCompleted: true,
    purpose: getRandomChoice(preferenceOptions.purpose),
    meetingPlace: getRandomChoice(preferenceOptions.meetingPlace),
    outdoorActivity: getRandomChoice(preferenceOptions.outdoorActivity),
    indoorActivity: getRandomChoice(preferenceOptions.indoorActivity)
  };
}

/**
 * Verilen diziden rastgele bir öğe seçer
 * @param {Array} array - Seçim yapılacak dizi
 * @returns {string} Rastgele seçilen öğe
 */
function getRandomChoice(array) {
  return array[Math.floor(Math.random() * array.length)];
}

// Ana fonksiyon
async function assignPreferencesToOtherUsers() {
  try {
    await connectDB();
    
    console.log('🔍 "other" alanı true olan kullanıcılar aranıyor...');
    
    // "other" alanı true olan kullanıcıları bul
    const users = await User.find({ other: true }).limit(1000);
    
    if (users.length === 0) {
      console.log('❌ "other" alanı true olan kullanıcı bulunamadı.');
      return;
    }
    
    console.log(`✅ ${users.length} kullanıcı bulundu.`);
    
    let updatedCount = 0;
    let errorCount = 0;
    
    // Her kullanıcı için rastgele tercihler ata
    for (const user of users) {
      try {
        // Rastgele tercihler oluştur
        const randomPreferences = generateRandomPreferences();
        
        // Kullanıcının mevcut tercihlerini kontrol et
        const currentPreferences = user.preferences || {};
        
        // Eğer zaten tercihler tamamlanmışsa, güncelle; yoksa yeni tercihler ata
        user.preferences = {
          ...currentPreferences,
          ...randomPreferences
        };
        
        await user.save();
        
        updatedCount++;
        console.log(`✅ Kullanıcı güncellendi: ${user.name || user.email || user._id}`);
        console.log(`   Atanan tercihler:`);
        console.log(`   - Amaç: ${randomPreferences.purpose}`);
        console.log(`   - Buluşma yeri: ${randomPreferences.meetingPlace}`);
        console.log(`   - Dış mekan aktivitesi: ${randomPreferences.outdoorActivity}`);
        console.log(`   - İç mekan aktivitesi: ${randomPreferences.indoorActivity}`);
        console.log(`   - Tercihler tamamlandı: ${randomPreferences.preferencesCompleted}`);
        
        // Rate limiting için kısa bekleme
        await new Promise(resolve => setTimeout(resolve, 100));
        
      } catch (error) {
        errorCount++;
        console.error(`❌ Kullanıcı güncellenirken hata: ${user._id}`, error.message);
      }
    }
    
    console.log('\n📊 İşlem Özeti:');
    console.log(`✅ Başarıyla güncellenen kullanıcı sayısı: ${updatedCount}`);
    console.log(`❌ Hata alan kullanıcı sayısı: ${errorCount}`);
    console.log(`📝 Toplam işlenen kullanıcı sayısı: ${users.length}`);
    
    // Tercih dağılımı istatistikleri
    console.log('\n📈 Tercih Dağılımı İstatistikleri:');
    const stats = await generatePreferenceStats();
    console.log(`🎯 Amaç - İlişki: ${stats.purpose.relationship}, Arkadaşlık: ${stats.purpose.friendship}`);
    console.log(`🏠 Buluşma - Dışarıda: ${stats.meetingPlace.outside}, Evde: ${stats.meetingPlace.home}`);
    console.log(`🎉 Dış Aktivite - Eğlence: ${stats.outdoorActivity.fun}, Sohbet: ${stats.outdoorActivity.chat}`);
    console.log(`💝 İç Aktivite - Aktivite: ${stats.indoorActivity.activity}, Romantik: ${stats.indoorActivity.romantic}`);
    
  } catch (error) {
    console.error('❌ Script çalıştırılırken hata oluştu:', error);
  } finally {
    await mongoose.disconnect();
    console.log('🔌 MongoDB bağlantısı kapatıldı.');
  }
}

/**
 * Tercih dağılımı istatistiklerini oluşturur
 * @returns {Object} İstatistik objesi
 */
async function generatePreferenceStats() {
  const users = await User.find({ 
    other: true, 
    'preferences.preferencesCompleted': true 
  });
  
  const stats = {
    purpose: { relationship: 0, friendship: 0 },
    meetingPlace: { outside: 0, home: 0 },
    outdoorActivity: { fun: 0, chat: 0 },
    indoorActivity: { activity: 0, romantic: 0 }
  };
  
  users.forEach(user => {
    if (user.preferences) {
      const prefs = user.preferences;
      if (prefs.purpose) stats.purpose[prefs.purpose]++;
      if (prefs.meetingPlace) stats.meetingPlace[prefs.meetingPlace]++;
      if (prefs.outdoorActivity) stats.outdoorActivity[prefs.outdoorActivity]++;
      if (prefs.indoorActivity) stats.indoorActivity[prefs.indoorActivity]++;
    }
  });
  
  return stats;
}

// Script'i çalıştır
if (require.main === module) {
  assignPreferencesToOtherUsers()
    .then(() => {
      console.log('✨ Script başarıyla tamamlandı!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('💥 Script çalıştırılırken kritik hata:', error);
      process.exit(1);
    });
}

module.exports = {
  assignPreferencesToOtherUsers,
  generateRandomPreferences,
  preferenceOptions
};