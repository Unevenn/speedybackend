# Profil Resmi Thumbnail Özelliği

## Genel Bakış
Profil resimleri yüklendiğinde, performans optimizasyonu için otomatik olarak 48x48 piksel boyutunda küçük versiyonlar (thumbnail) oluşturulur. Bu özellik özellikle Google Maps marker'ları gibi küçük görsel alanlar için idealdir.

## Nasıl Çalışır

### Otomatik Thumbnail Oluşturma
- Profil resmi yüklendiğinde, orijinal dosya korunur
- Aynı dizinde `_48x48` eki ile küçük versiyon oluşturulur
- Orijinal dosya formatı korunur (PNG, JPEG, WebP)
- 48x48 piksel boyutunda, merkezi kırpılmış görsel elde edilir

### Dosya Adlandırma
```
Orijinal: 1234567890-123456789.jpg
Thumbnail: 1234567890-123456789_48x48.jpg
```

## API Kullanımı

### Tek Profil Resmi Yükleme
```javascript
// Route örneği
app.post('/upload/profile', uploadMiddlewares.profileImage, (req, res) => {
  if (req.file) {
    res.json({
      success: true,
      original: {
        filename: req.file.filename,
        path: req.file.path,
        size: req.file.size
      },
      thumbnail: {
        filename: req.file.thumbnail.thumbnailFilename,
        path: req.file.thumbnail.thumbnailPath
      }
    });
  }
});
```

### Çoklu Profil Resmi Yükleme
```javascript
app.post('/upload/profiles', uploadMiddlewares.profileImages, (req, res) => {
  if (req.files && req.files.length > 0) {
    const results = req.files.map(file => ({
      original: {
        filename: file.filename,
        path: file.path,
        size: file.size
      },
      thumbnail: {
        filename: file.thumbnail.thumbnailFilename,
        path: file.thumbnail.thumbnailPath
      }
    }));
    
    res.json({
      success: true,
      files: results
    });
  }
});
```

## Manuel Thumbnail Oluşturma

```javascript
const { createProfileThumbnail } = require('./src/middleware/upload');

// Manuel kullanım
try {
  const thumbnailInfo = await createProfileThumbnail('/path/to/image.jpg');
  console.log('Thumbnail oluşturuldu:', thumbnailInfo);
} catch (error) {
  console.error('Thumbnail oluşturulamadı:', error.message);
}
```

## Özellikler

- ✅ Orijinal dosya korunur
- ✅ Otomatik format algılama (JPEG, PNG, WebP)
- ✅ 48x48 piksel sabit boyut
- ✅ Merkezi kırpma (cover fit)
- ✅ Kalite optimizasyonu (%80)
- ✅ Hata durumunda temizlik
- ✅ Async/await desteği

## Hata Yönetimi

Thumbnail oluşturma sırasında hata oluşursa:
- Orijinal dosya silinir
- Hata mesajı döndürülür
- Sistem kararlılığı korunur

## Performans Notları

- Thumbnail oluşturma işlemi asenkron olarak gerçekleşir
- Sharp kütüphanesi kullanılarak optimize edilmiştir
- Dosya boyutu önemli ölçüde azalır (genellikle %90+ tasarruf)
- Mobil uygulamalarda hızlı yükleme sağlar