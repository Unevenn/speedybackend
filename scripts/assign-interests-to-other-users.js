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

// Mevcut ilgi alanları listesi
const availableInterests = [
  // Food & Dining
  'restaurant', 'cafe', 'bar', 'wine_bar', 'rooftop_bar', 'coffee_shop',
  'food_court', 'bakery', 'ice_cream_shop', 'pizza_place', 'sushi_restaurant',
  'fast_food', 'fine_dining', 'street_food', 'food_truck', 'brewery',
  'cocktail_bar', 'pub', 'bistro', 'diner',

  // Entertainment & Culture
  'cinema', 'theater', 'concert', 'nightclub', 'karaoke', 'comedy_club',
  'live_music_venue', 'opera_house', 'dance_club', 'jazz_club', 'casino',
  'arcade', 'escape_room', 'laser_tag', 'paintball', 'go_kart',
  'mini_golf', 'bowling', 'billiards', 'darts', 'trivia_night',

  // Arts & Museums
  'museum', 'art_gallery', 'science_museum', 'history_museum',
  'contemporary_art', 'sculpture_garden', 'cultural_center', 'exhibition',
  'art_studio', 'pottery_class', 'painting_class', 'photography_studio',

  // Sports & Fitness
  'gym', 'sports_center', 'swimming_pool', 'tennis_court', 'basketball_court',
  'football_field', 'soccer_field', 'volleyball_court', 'badminton_court',
  'squash_court', 'rock_climbing', 'bouldering', 'yoga_studio', 'pilates',
  'martial_arts', 'boxing_gym', 'crossfit', 'dance_studio', 'skating_rink',
  'ski_resort', 'snowboarding', 'surfing', 'diving', 'sailing',

  // Outdoor & Nature
  'park', 'beach', 'hiking_trail', 'bike_path', 'camping', 'picnic_area',
  'botanical_garden', 'nature_reserve', 'lake', 'river', 'mountain',
  'forest', 'waterfall', 'viewpoint', 'outdoor_market', 'farmers_market',
  'flea_market', 'festival', 'outdoor_concert', 'food_festival',

  // Shopping & Leisure
  'shopping_mall', 'bookstore', 'record_store', 'vintage_shop',
  'antique_shop', 'craft_store', 'electronics_store', 'clothing_store',
  'jewelry_store', 'perfume_shop', 'toy_store', 'gift_shop',

  // Wellness & Relaxation
  'spa', 'massage_center', 'sauna', 'hot_springs', 'meditation_center',
  'wellness_center', 'beauty_salon', 'nail_salon', 'barbershop',

  // Education & Learning
  'library', 'university', 'college', 'workshop', 'seminar', 'conference',
  'language_school', 'cooking_class', 'music_lesson', 'driving_school',

  // Family & Kids
  'zoo', 'aquarium', 'amusement_park', 'water_park', 'playground',
  'kids_club', 'toy_museum', 'science_center', 'planetarium',

  // Transportation & Travel
  'airport', 'train_station', 'bus_station', 'ferry', 'taxi', 'metro',
  'car_rental', 'bike_rental', 'scooter_rental',

  // Services & Utilities
  'bank', 'atm', 'post_office', 'pharmacy', 'hospital', 'clinic',
  'veterinary', 'gas_station', 'car_wash', 'laundromat',

  // Religious & Spiritual
  'mosque', 'church', 'synagogue', 'temple', 'monastery', 'shrine',

  // Unique & Special
  'observatory', 'lighthouse', 'castle', 'palace', 'monument',
  'historic_site', 'archaeological_site', 'ghost_tour', 'wine_tasting',
  'beer_tasting', 'cooking_tour', 'walking_tour', 'boat_tour',
  'helicopter_tour', 'hot_air_balloon',
];

// Rastgele ilgi alanları seçme fonksiyonu
function getRandomInterests(count = 5) {
  const shuffled = [...availableInterests].sort(() => 0.5 - Math.random());
  return shuffled.slice(0, count).map(interest =>  interest);
}

// Ana fonksiyon
async function assignInterestsToOtherUsers() {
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
    
    // Her kullanıcı için rastgele ilgi alanları ata
    for (const user of users) {
      try {
        // 4-5 arası rastgele sayıda ilgi alanı seç
        const interestCount = Math.floor(Math.random() * 2) + 4; // 4 veya 5
        const randomInterests = getRandomInterests(interestCount);
        
        // Kullanıcının mevcut ilgi alanlarını kontrol et
        const currentInterests = user.interests || [];
        
        // Eğer zaten ilgi alanları varsa, bunları koru ve yenilerini ekle
        const uniqueInterests = [...new Set([...randomInterests])];
        
        // İlgi alanlarını güncelle
        user.interests = uniqueInterests;
        
        await user.save();
        
        updatedCount++;
        console.log(`✅ Kullanıcı güncellendi: ${user.name || user.email || user._id}`);
        console.log(`   Atanan ilgi alanları: ${randomInterests.join(', ')}`);
        console.log(`   Toplam ilgi alanı sayısı: ${uniqueInterests.length}`);
        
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
    
  } catch (error) {
    console.error('❌ Script çalıştırılırken hata oluştu:', error);
  } finally {
    await mongoose.disconnect();
    console.log('🔌 MongoDB bağlantısı kapatıldı.');
  }
}

// Scripti çalıştır
if (require.main === module) {
  assignInterestsToOtherUsers()
    .then(() => {
      console.log('🎉 Script başarıyla tamamlandı!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('💥 Script hata ile sonlandı:', error);
      process.exit(1);
    });
}

module.exports = { assignInterestsToOtherUsers, getRandomInterests };