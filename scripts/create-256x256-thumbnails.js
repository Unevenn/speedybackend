const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

// Profil resimlerinin bulunduğu klasör
const profilesDir = path.join(__dirname, '../uploads/profiles');

// 256x256 thumbnail oluşturma fonksiyonu
const create256Thumbnail = async (originalFilePath) => {
  try {
    const parsedPath = path.parse(originalFilePath);
    const thumbnailFilename = `${parsedPath.name}_256x256${parsedPath.ext}`;
    const thumbnailPath = path.join(parsedPath.dir, thumbnailFilename);
    
    // Eğer 256x256 thumbnail zaten varsa, atla
    if (fs.existsSync(thumbnailPath)) {
      console.log(`⏭️  Zaten mevcut: ${thumbnailFilename}`);
      return {
        thumbnailPath,
        thumbnailFilename,
        skipped: true
      };
    }
    
    let sharpInstance = sharp(originalFilePath)
      .resize(256, 256, {
        fit: 'cover',
        position: 'center'
      });
    
    // Orijinal formatı koru veya JPEG'e dönüştür
    const ext = parsedPath.ext.toLowerCase();
    if (ext === '.png') {
      sharpInstance = sharpInstance.png({ quality: 80 });
    } else if (ext === '.webp') {
      sharpInstance = sharpInstance.webp({ quality: 80 });
    } else {
      // .jpg, .jpeg ve diğer formatlar için JPEG kullan
      sharpInstance = sharpInstance.jpeg({ quality: 80 });
    }
    
    await sharpInstance.toFile(thumbnailPath);
    
    return {
      thumbnailPath,
      thumbnailFilename,
      skipped: false
    };
  } catch (error) {
    console.error(`❌ Thumbnail oluşturma hatası (${originalFilePath}):`, error.message);
    throw new Error(`Failed to create 256x256 thumbnail: ${error.message}`);
  }
};

async function generateThumbnails() {
  try {
    console.log('🔍 Profil resimleri taranıyor...');
    console.log(`📁 Klasör: ${profilesDir}`);
    
    // Klasörün var olup olmadığını kontrol et
    if (!fs.existsSync(profilesDir)) {
      console.error('❌ Profiles klasörü bulunamadı:', profilesDir);
      return;
    }
    
    // Klasördeki tüm dosyaları oku
    const files = fs.readdirSync(profilesDir);
    console.log(`📊 Toplam ${files.length} dosya bulundu`);
    
    // Sadece resim dosyalarını filtrele ve _48x48 ile bitmeyenleri seç
    const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp'];
    const originalImages = files.filter(file => {
      const ext = path.extname(file).toLowerCase();
      const isImage = imageExtensions.includes(ext);
      const isNot48x48 = !file.includes('_48x48');
      const isNot256x256 = !file.includes('_256x256');
      return isImage && isNot48x48 && isNot256x256;
    });
    
    console.log(`\n🎯 İşlenecek orijinal resim sayısı: ${originalImages.length}`);
    
    if (originalImages.length === 0) {
      console.log('✅ İşlenecek resim bulunamadı. Tüm resimler zaten thumbnail\'e sahip.');
      return;
    }
    
    // İlk 5 dosyayı göster
    console.log(`\n📋 İşlenecek dosyalar (ilk 5):`);
    originalImages.slice(0, 5).forEach((file, index) => {
      console.log(`   ${index + 1}. ${file}`);
    });
    
    if (originalImages.length > 5) {
      console.log(`   ... ve ${originalImages.length - 5} dosya daha`);
    }
    
    let processedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;
    
    console.log(`\n🚀 256x256 thumbnail oluşturma başlıyor...`);
    
    // Her dosya için thumbnail oluştur
    for (const file of originalImages) {
      const filePath = path.join(profilesDir, file);
      
      try {
        console.log(`\n📸 İşleniyor: ${file}`);
        const result = await create256Thumbnail(filePath);
        
        if (result.skipped) {
          skippedCount++;
        } else {
          processedCount++;
          console.log(`✅ Oluşturuldu: ${result.thumbnailFilename}`);
        }
        
      } catch (error) {
        errorCount++;
        console.error(`❌ Hata (${file}):`, error.message);
      }
    }
    
    console.log(`\n📊 İşlem Tamamlandı!`);
    console.log(`✅ Başarıyla oluşturulan: ${processedCount}`);
    console.log(`⏭️  Zaten mevcut olan: ${skippedCount}`);
    console.log(`❌ Hata alan: ${errorCount}`);
    console.log(`📁 Toplam işlenen: ${originalImages.length}`);
    
    // Son kontrol - oluşturulan dosyaları say
    const finalFiles = fs.readdirSync(profilesDir);
    const thumbnail256Count = finalFiles.filter(file => file.includes('_256x256')).length;
    console.log(`\n🔍 Klasörde toplam 256x256 thumbnail: ${thumbnail256Count}`);
    
  } catch (error) {
    console.error('❌ Genel hata:', error);
  }
}

// Script'i çalıştır
generateThumbnails();