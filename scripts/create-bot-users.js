const mongoose = require('mongoose');
const axios = require('axios');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

// Import User model
const User = require('../src/models/User');

// MongoDB connection
const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/speedy', {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      dbName:"speedy"
    });
    console.log('MongoDB bağlantısı başarılı');
  } catch (error) {
    console.error('MongoDB bağlantı hatası:', error);
    process.exit(1);
  }
};

// Random data arrays
const interests = [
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



const cities = [
  'İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Antalya', 'Adana', 'Konya',
  'Gaziantep', 'Mersin', 'Diyarbakır', 'Kayseri', 'Eskişehir', 'Urfa',
  'Malatya', 'Erzurum', 'Van', 'Batman', 'Elazığ', 'Trabzon', 'Kocaeli'
];

// Turkish female names
const femaleNames = [
  'Ayşe', 'Fatma', 'Emine', 'Hatice', 'Zeynep', 'Elif', 'Merve', 'Özlem',
  'Seda', 'Büşra', 'Esra', 'Gülşen', 'Sevgi', 'Derya', 'Pınar', 'Sibel',
  'Tülay', 'Yasemin', 'Canan', 'Dilek', 'Ebru', 'Filiz', 'Gül', 'Hülya',
  'İpek', 'Jale', 'Kezban', 'Leyla', 'Meral', 'Nurcan', 'Oya', 'Pelin'
];

const maleNames = [
  'Mehmet', 'Mustafa', 'Ahmet', 'Ali', 'Hüseyin', 'Hasan', 'İbrahim', 'İsmail',
  'Ömer', 'Yusuf', 'Murat', 'Kemal', 'Abdullah', 'Osman', 'Süleyman', 'Salih',
  'Recep', 'Yaşar', 'İsmet', 'Ramazan', 'Orhan', 'Kadir', 'Metin', 'Erkan',
  'Serkan', 'Burak', 'Emre', 'Cem', 'Barış', 'Tolga', 'Onur', 'Deniz'
];

// Device countries and locales for Turkish users
const deviceCountries = ['de', 'tr', 'us', 'fr', 'gb', 'it', 'es', 'nl', 'ca', 'au'];
const deviceLocales = ['en', 'tr', 'de', 'fr', 'it', 'es', 'nl', 'pt', 'ru', 'ar'];
const referrers = ['google', 'facebook', 'instagram', 'tiktok', 'youtube', 'organic', 'direct', null];
const platforms = ['ios', 'android'];

// Helper functions
const getRandomElement = (array) => array[Math.floor(Math.random() * array.length)];

const getRandomElements = (array, count) => {
  const shuffled = [...array].sort(() => 0.5 - Math.random());
  return shuffled.slice(0, count);
};

const getRandomAge = () => Math.floor(Math.random() * (35 - 18 + 1)) + 18;

const getRandomHeight = (gender) => {
  if (gender === 'female') {
    return Math.floor(Math.random() * (175 - 155 + 1)) + 155;
  } else {
    return Math.floor(Math.random() * (195 - 165 + 1)) + 165;
  }
};

const getRandomCoordinates = () => {
  // Turkey coordinates range
  const lat = 36 + Math.random() * (42 - 36); // 36-42 latitude
  const lng = 26 + Math.random() * (45 - 26); // 26-45 longitude
  return [lng, lat];
};

const generateDeviceId = () => {
  return 'bot_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now();
};

const generateBotEmail = (name, index) => {
  const cleanName = name.toLowerCase().replace(/[^a-z]/g, '');
  const randomNum = Math.floor(Math.random() * 9999) + 1000;
  return `${cleanName}${randomNum}${index}@botmail.com`;
};

const generateLocationData = () => {
  const shouldHaveCoordinates = Math.random() > 0.3; // 70% chance to have coordinates
  
  if (shouldHaveCoordinates) {
    const coordinates = getRandomCoordinates();
    return {
      type: 'Point',
      coordinates: coordinates
    };
  } else {
    // Some bots will have {"other": true} in location
    const shouldHaveOther = Math.random() > 0.5; // 50% chance
    if (shouldHaveOther) {
      return { other: true };
    } else {
      return null;
    }
  }
};

// Create thumbnail for profile images
const createProfileThumbnail = async (originalFilePath) => {
  try {
    const sharp = require('sharp');
    const parsedPath = path.parse(originalFilePath);
    const thumbnailFilename = `${parsedPath.name}_48x48${parsedPath.ext}`;
    const thumbnailPath = path.join(parsedPath.dir, thumbnailFilename);
    
    let sharpInstance = sharp(originalFilePath)
      .resize(48, 48, {
        fit: 'cover',
        position: 'center'
      });
    
    // Preserve original format or convert to JPEG for better compatibility
    const ext = parsedPath.ext.toLowerCase();
    if (ext === '.png') {
      sharpInstance = sharpInstance.png({ quality: 80 });
    } else if (ext === '.webp') {
      sharpInstance = sharpInstance.webp({ quality: 80 });
    } else {
      // Default to JPEG for .jpg, .jpeg and other formats
      sharpInstance = sharpInstance.jpeg({ quality: 80 });
    }
    
    await sharpInstance.toFile(thumbnailPath);
    
    return {
      thumbnailPath,
      thumbnailFilename
    };
  } catch (error) {
    console.error('Error creating thumbnail:', error);
    throw new Error(`Failed to create thumbnail: ${error.message}`);
  }
};

// Download and save photo from URL
const downloadPhoto = async (url, filename) => {
  try {
    const response = await axios({
      method: 'GET',
      url: url,
      responseType: 'stream'
    });
    
    const uploadsDir = path.join(__dirname, '../uploads/profiles');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    
    const filePath = path.join(uploadsDir, filename);
    const writer = fs.createWriteStream(filePath);
    
    response.data.pipe(writer);
    
    return new Promise(async (resolve, reject) => {
      writer.on('finish', async () => {
        try {
          // Create thumbnail after download is complete
          const thumbnailInfo = await createProfileThumbnail(filePath);
          resolve({ filePath, thumbnail: thumbnailInfo });
        } catch (thumbnailError) {
          console.error('Thumbnail oluşturma hatası:', thumbnailError.message);
          // Still resolve with the original file path even if thumbnail creation fails
          resolve({ filePath, thumbnail: null });
        }
      });
      writer.on('error', reject);
    });
  } catch (error) {
    console.error('Fotoğraf indirme hatası:', error.message);
    throw error;
  }
};

// Fetch random AI-generated photos from ThisPersonDoesNotExist.com
const fetchRandomUserPhotos = async (gender, count = 5) => {
  const photos = [];
  
  try {
    for (let i = 0; i < count; i++) {
      // ThisPersonDoesNotExist.com her istekte yeni bir AI üretimi fotoğraf döner
      const photoUrl = `https://thispersondoesnotexist.com`;
      const timestamp = Date.now();
      const filename = `ai_photo_${timestamp}_${i}.jpg`;
      
      try {
        // Fotoğrafı indir ve kaydet
        const downloadResult = await downloadPhoto(photoUrl, filename);
        
        // Yerel dosya yolunu oluştur
        const localPhotoUrl = `/uploads/profiles/${filename}`;
        const thumbnailUrl = downloadResult.thumbnail ? `/uploads/profiles/${downloadResult.thumbnail.thumbnailFilename}` : localPhotoUrl;
        
        photos.push({
          large: localPhotoUrl,
          medium: localPhotoUrl,
          thumbnail: thumbnailUrl
        });
        
        console.log(`AI fotoğraf kaydedildi: ${filename}${downloadResult.thumbnail ? ' (thumbnail ile)' : ''}`);
      } catch (downloadError) {
        console.error(`Fotoğraf ${i + 1} indirilemedi:`, downloadError.message);
        // Bu fotoğraf için fallback kullan
        continue;
      }
      
      // Rate limiting için kısa bekleme
      if (i < count - 1) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    
    // Eğer hiç fotoğraf indirilemediyse fallback kullan
    if (photos.length === 0) {
      throw new Error('Hiç AI fotoğraf indirilemedi');
    }
    
    return photos;
  } catch (error) {
    console.error('AI fotoğraf API hatası:', error.message);
    // Fallback olarak RandomUser.me kullan
    try {
      console.log('RandomUser.me fallback kullanılıyor...');
      const response = await axios.get(`https://randomuser.me/api/?gender=${gender}&results=${count}&inc=picture`);
      return response.data.results.map(user => ({
        large: user.picture.large,
        medium: user.picture.medium,
        thumbnail: user.picture.thumbnail
      }));
    } catch (fallbackError) {
      console.error('Fallback fotoğraf API hatası:', fallbackError.message);
      return [];
    }
  }
};

// Create bot user
const createBotUser = async (gender, index) => {
  try {
    const name = gender === 'female' ? getRandomElement(femaleNames) : getRandomElement(maleNames);
    const age = getRandomAge();
    const birthDate = new Date();
    birthDate.setFullYear(birthDate.getFullYear() - age);

    // Fetch photos for this user
    const photos = await fetchRandomUserPhotos(gender, 1);
    const profileImages = photos.map(photo => photo.large);

    // Generate location data (some with coordinates, some with {other: true}, some null)
    const locationData = {"other":true}

    const botUser = new User({
      // Required email for bot users
      email: generateBotEmail(name, index),
      
      // Basic info
      name: name,
      gender: gender,
      birthDate: birthDate,
      height: getRandomHeight(gender),
      
      // Device info (required)
      deviceId: generateDeviceId(),
      platform: getRandomElement(platforms),
      deviceCountry: getRandomElement(deviceCountries),
      deviceLocale: getRandomElement(deviceLocales),
      
      // Marketing data
      referrer: getRandomElement(referrers),
      
      // Profile images
      profileImages: profileImages,

      // Location (mixed data as requested)
      location: locationData,

      // Interests
      interests: getRandomElements(interests, Math.floor(Math.random() * 8) + 3),

      // Bot configuration
      other: true,
      
      // Status
      isVerified: Math.random() > 0.7, // 30% verified
      isOnline: Math.random() > 0.5,
      lastSeen: new Date(Date.now() - Math.random() * 7 * 24 * 60 * 60 * 1000),
      
      // Credits and boosts (using model defaults)
      credit: Math.floor(Math.random() * 50) + 100, // 100-149 credits
      boosts: Math.floor(Math.random() * 5) + 1, // 1-5 boosts
      
      // Subscription status
      subscribeStatus: Math.random() > 0.8 ? 'Premium' : 'None', // 20% premium
      
      // User preferences
      preferences: {
        purpose: getRandomElement(['dating', 'friendship', 'networking', 'casual']),
        meetingPlace: getRandomElement(['cafe', 'restaurant', 'park', 'mall', 'beach']),
        outdoorActivity: getRandomElement(['hiking', 'cycling', 'running', 'walking', 'sports']),
        indoorActivity: getRandomElement(['movies', 'gaming', 'reading', 'cooking', 'music']),
        preferencesCompleted: Math.random() > 0.3 // 70% completed preferences
      },
      
      // Social connections
      spotifyConnected: Math.random() > 0.6, // 40% spotify connected
      spotifyData: Math.random() > 0.6 ? {
        topArtists: ['Artist 1', 'Artist 2'],
        topTracks: ['Track 1', 'Track 2'],
        genres: ['pop', 'rock']
      } : null,
    });

    // Update profile completion
    botUser.updateProfileCompletion();

    await botUser.save();
    console.log(`✅ Bot kullanıcı oluşturuldu: ${name} (${gender}) - ${index + 1}/20`);

    return botUser;
  } catch (error) {
    console.error(`❌ Bot kullanıcı oluşturma hatası (${index + 1}):`, error.message);
    return null;
  }
};

// Main function
const createBotUsers = async () => {
  try {
    console.log('🤖 Bot kullanıcıları oluşturuluyor...\n');

    await connectDB();

    // Check if bot users already exist
    const existingBots = await User.countDocuments({ other: true });
    console.log(`📊 Mevcut bot kullanıcı sayısı: ${existingBots}`);

    if (existingBots >= 20) {
      console.log('⚠️  Zaten 20 veya daha fazla bot kullanıcı mevcut. Yeni bot oluşturulmayacak.');
      process.exit(0);
    }

    const botsToCreate = 20 - existingBots;
    console.log(`🎯 Oluşturulacak bot sayısı: ${botsToCreate}\n`);

    const createdBots = [];

    // Create bots (mix of genders)
    for (let i = 0; i < botsToCreate; i++) {
      const gender = i % 2 === 0 ? 'female' : 'male'; // Alternate genders

      // Add delay to avoid API rate limiting
      if (i > 0 && i % 5 === 0) {
        console.log('⏳ API rate limit için 2 saniye bekleniyor...');
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      const bot = await createBotUser(gender, i);
      if (bot) {
        createdBots.push(bot);
      }
    }

    console.log(`\n🎉 Toplam ${createdBots.length} bot kullanıcı başarıyla oluşturuldu!`);

    // Summary
    const femaleCount = createdBots.filter(bot => bot.gender === 'female').length;
    const maleCount = createdBots.filter(bot => bot.gender === 'male').length;

    console.log('\n📈 Özet:');
    console.log(`👩 Kadın bot sayısı: ${femaleCount}`);
    console.log(`👨 Erkek bot sayısı: ${maleCount}`);
    console.log(`🔗 Toplam bot sayısı: ${createdBots.length}`);

    // Save bot info to file
    const botInfo = createdBots.map(bot => ({
      id: bot._id,
      email: bot.email,
      name: bot.name,
      gender: bot.gender,
      age: bot.calculatedAge,
      height: bot.height,
      deviceId: bot.deviceId,
      platform: bot.platform,
      deviceCountry: bot.deviceCountry,
      deviceLocale: bot.deviceLocale,
      referrer: bot.referrer,
      profileImages: bot.profileImages,
      location: bot.location,
      interests: bot.interests,
      subscribeStatus: bot.subscribeStatus,
      credit: bot.credit,
      boosts: bot.boosts,
      isVerified: bot.isVerified,
      spotifyConnected: bot.spotifyConnected,
      preferences: bot.preferences
    }));

    fs.writeFileSync(
      path.join(__dirname, 'created-bots.json'),
      JSON.stringify(botInfo, null, 2),
      'utf8'
    );

    console.log('\n💾 Bot bilgileri created-bots.json dosyasına kaydedildi.');

  } catch (error) {
    console.error('❌ Genel hata:', error);
  } finally {
    await mongoose.disconnect();
    console.log('\n🔌 MongoDB bağlantısı kapatıldı.');
    process.exit(0);
  }
};

// Run the script
if (require.main === module) {
  createBotUsers();
}

module.exports = { createBotUsers };