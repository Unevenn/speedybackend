const express = require('express');
const router = express.Router();
const Scenario = require('../../models/Scenario');
const User = require('../../models/User');
const triggerService = require('../../services/triggerService');
const mongoose = require('mongoose');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Multer configuration for scenario images
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadPath = path.join(__dirname, '../../../uploads/scenarios');
    // Create directory if it doesn't exist
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    // Generate unique filename
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'scenario-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB for videos
  },
  fileFilter: (req, file, cb) => {
    // Check MIME type for images, videos, and audio
    const isValidMimeType = file.mimetype.startsWith('image/') || 
                           file.mimetype.startsWith('video/') || 
                           file.mimetype.startsWith('audio/');
    
    // Check file extension as fallback
    const allowedExtensions = [
      // Image extensions
      '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp',
      // Video extensions
      '.mp4', '.avi', '.mov', '.wmv', '.flv', '.webm', '.mkv',
      // Audio extensions
      '.mp3', '.wav', '.aac', '.flac', '.ogg'
    ];
    const fileExtension = file.originalname.toLowerCase().substring(file.originalname.lastIndexOf('.'));
    const isValidExtension = allowedExtensions.includes(fileExtension);
    
    if (isValidMimeType || isValidExtension) {
      cb(null, true);
    } else {
      cb(new Error('Only image, video, and audio files are allowed'), false);
    }
  },
});

// Validasyon helper fonksiyonu
const validateScenarioData = (data) => {
  const errors = [];
  console.log(data)
  if (!data.name || typeof data.name !== 'string' || data.name.trim().length === 0) {
    errors.push('Senaryo adı gereklidir ve boş olamaz');
  }
  

  
  // if (!data.messages || !Array.isArray(data.messages) || data.messages.length === 0) {
  //   errors.push('En az bir mesaj gereklidir');
  // } else {
    data.messages.forEach((message, index) => {
      // content alanı kontrolü
      // type alanı kontrolü
      if (!message.type || typeof message.type !== 'string') {
        errors.push(`Mesaj ${index + 1}: Mesaj tipi gereklidir`);
      }
      
      // Geçerli mesaj tipleri kontrolü
      const validTypes = ['text', 'image', 'video', 'audio', 'file'];
      if (!validTypes.includes(message.type)) {
        errors.push(`Mesaj ${index + 1}: Geçersiz mesaj tipi. Geçerli tipler: ${validTypes.join(', ')}`);
      }
      
      // minute alanı kontrolü
      if (typeof message.minute !== 'number' || message.minute < 0) {
        errors.push(`Mesaj ${index + 1}: Dakika değeri 0 veya pozitif bir sayı olmalıdır`);
      }
      
      // order alanı kontrolü
      if (typeof message.order !== 'number') {
        errors.push(`Mesaj ${index + 1}: Sıra değeri bir sayı olmalıdır`);
      }
      
      // imageUrls alanı kontrolü (opsiyonel)
      if (message.imageUrls && !Array.isArray(message.imageUrls)) {
        errors.push(`Mesaj ${index + 1}: Fotoğraf URL'leri bir dizi olmalıdır`);
      }
      
      // attachments alanı kontrolü (opsiyonel)
      if (message.attachments && !Array.isArray(message.attachments)) {
        errors.push(`Mesaj ${index + 1}: Ekler bir dizi olmalıdır`);
      }
      
      // attachments içeriği kontrolü
      if (message.attachments && Array.isArray(message.attachments)) {
        message.attachments.forEach((attachment, attachIndex) => {
          if (!attachment.url || typeof attachment.url !== 'string') {
            errors.push(`Mesaj ${index + 1}, Ek ${attachIndex + 1}: URL gereklidir`);
          }
          if (!attachment.filename || typeof attachment.filename !== 'string') {
            errors.push(`Mesaj ${index + 1}, Ek ${attachIndex + 1}: Dosya adı gereklidir`);
          }
          if (!attachment.originalName || typeof attachment.originalName !== 'string') {
            errors.push(`Mesaj ${index + 1}, Ek ${attachIndex + 1}: Orijinal dosya adı gereklidir`);
          }
          if (typeof attachment.size !== 'number' || attachment.size < 0) {
            errors.push(`Mesaj ${index + 1}, Ek ${attachIndex + 1}: Dosya boyutu geçerli bir sayı olmalıdır`);
          }
          if (!attachment.mimetype || typeof attachment.mimetype !== 'string') {
            errors.push(`Mesaj ${index + 1}, Ek ${attachIndex + 1}: MIME tipi gereklidir`);
          }
        });
      }
    });
  // }
  
  if (data.userIds && !Array.isArray(data.userIds)) {
    errors.push('Kullanıcı ID\'leri bir dizi olmalıdır');
  }
  
  if (data.userIds) {
    data.userIds.forEach((userId, index) => {
      if (!mongoose.Types.ObjectId.isValid(userId)) {
        errors.push(`Kullanıcı ID ${index + 1}: Geçerli bir ObjectId değil`);
      }
    });
  }
  
  if (data.minutes !== undefined) {
    const m = Number(data.minutes);
    if (!Number.isFinite(m) || m < 0) {
      errors.push('minutes alanı 0 veya pozitif bir sayı olmalıdır');
    }
  }

  if (data.premiumOnly !== undefined && typeof data.premiumOnly !== 'boolean') {
    errors.push('premiumOnly alanı boolean olmalıdır');
  }
  
  return errors;
};

// POST /scenarios - Yeni senaryo oluştur
router.post('/', async (req, res) => {
  try {
    const { name, type, locale, messages, userIds, active, minutes, premiumOnly } = req.body;
    
    // Validasyon
    const validationErrors = validateScenarioData({ name, type, locale, messages, userIds, minutes, premiumOnly });
    if (validationErrors.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Validasyon hatası',
        errors: validationErrors
      });
    }
    
    // Aynı isimde senaryo var mı kontrol et
    const existingScenario = await Scenario.findOne({ name: name.trim() });
    if (existingScenario) {
      return res.status(409).json({
        success: false,
        message: 'Bu isimde bir senaryo zaten mevcut'
      });
    }
    
    // Yeni senaryo oluştur
    const scenario = new Scenario({
      name: name.trim(),
      type: type || 'custom',
      locale: locale || 'tr',
      messages,
      userIds: userIds || [],
      active: typeof active === 'boolean' ? active : true,
      minutes: Number(minutes) >= 0 ? Number(minutes) : 0,
      premiumOnly: (type === 'premium_scenario_triggers') ? true : (typeof premiumOnly === 'boolean' ? premiumOnly : false)
    });
    
    const savedScenario = await scenario.save();
    
    res.status(201).json({
      success: true,
      message: 'Senaryo başarıyla oluşturuldu',
      data: savedScenario
    });
    
  } catch (error) {
    console.error('Senaryo oluşturma hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Sunucu hatası',
      error: error.message
    });
  }
});

// GET /scenarios/:id - Belirtilen ID'ye ait senaryoyu getir
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    // ObjectId validasyonu
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Geçersiz senaryo ID\'si'
      });
    }
    
    const scenario = await Scenario.findById(id).populate('userIds', 'name email profileImages');
    
    if (!scenario) {
      return res.status(404).json({
        success: false,
        message: 'Senaryo bulunamadı'
      });
    }
    
    res.json({
      success: true,
      data: scenario
    });
    
  } catch (error) {
    console.error('Senaryo getirme hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Sunucu hatası',
      error: error.message
    });
  }
});

// GET /scenarios - Tüm senaryoları getir (sayfalama ile)
router.get('/', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;
    const { type, search, sortBy, sortOrder, createdAfter, createdBefore } = req.query;
    const activeParam = req.query.active;
    const premiumOnlyParam = req.query.premiumOnly;
    
    // Build filter object
    const filter = {};
    if (type) {
      filter.type = type;
    }
    if (activeParam !== undefined) {
      if (activeParam === 'true' || activeParam === true) filter.active = true;
      else if (activeParam === 'false' || activeParam === false) filter.active = false;
    }
    if (premiumOnlyParam !== undefined) {
      if (premiumOnlyParam === 'true' || premiumOnlyParam === true) filter.premiumOnly = true;
      else if (premiumOnlyParam === 'false' || premiumOnlyParam === false) filter.premiumOnly = false;
    }
    if (search && typeof search === 'string' && search.trim().length > 0) {
      filter.name = { $regex: search.trim(), $options: 'i' };
    }
    if (createdAfter || createdBefore) {
      filter.createdAt = {};
      if (createdAfter) {
        const afterDate = new Date(createdAfter);
        if (!isNaN(afterDate.getTime())) filter.createdAt.$gte = afterDate;
      }
      if (createdBefore) {
        const beforeDate = new Date(createdBefore);
        if (!isNaN(beforeDate.getTime())) filter.createdAt.$lte = beforeDate;
      }
      if (Object.keys(filter.createdAt).length === 0) delete filter.createdAt;
    }
    
    // Sorting options
    const sort = {};
    const sortField = typeof sortBy === 'string' && sortBy.trim().length > 0 ? sortBy.trim() : 'createdAt';
    const sortDir = (sortOrder === 'asc' || sortOrder === 'desc') ? sortOrder : 'desc';
    sort[sortField] = sortDir === 'desc' ? -1 : 1;

    const scenarios = await Scenario.find(filter)
      .populate('userIds', 'name email profileImages')
      .sort(sort)
      .skip(skip)
      .limit(limit);
    
    const total = await Scenario.countDocuments(filter);
    
    res.json({
      success: true,
      data: scenarios,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    });
    
  } catch (error) {
    console.error('Senaryoları getirme hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Sunucu hatası',
      error: error.message
    });
  }
});

// PATCH /scenarios/:id/active - Senaryoyu aktif/pasif yap
router.patch('/:id/active', async (req, res) => {
  try {
    const { id } = req.params;
    const { active } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Geçersiz senaryo ID\'si'
      });
    }

    if (typeof active !== 'boolean') {
      return res.status(400).json({
        success: false,
        message: 'active alanı boolean olmalıdır'
      });
    }

    const updatedScenario = await Scenario.findByIdAndUpdate(
      id,
      { active },
      { new: true }
    ).populate('userIds', 'name email profileImages');

    if (!updatedScenario) {
      return res.status(404).json({
        success: false,
        message: 'Senaryo bulunamadı'
      });
    }

    res.json({
      success: true,
      message: 'Senaryo durumu güncellendi',
      data: updatedScenario
    });
  } catch (error) {
    console.error('Senaryo durumu güncelleme hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Sunucu hatası',
      error: error.message
    });
  }
});

// PUT /scenarios/:id - Belirtilen ID'ye ait senaryoyu güncelle
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, type, locale, messages, userIds, minutes, premiumOnly } = req.body;
    
    console.log(`🔄 Senaryo güncelleme başlatıldı - ID: ${id}`);
    console.log(`📝 Güncelleme verileri:`, {
      name: name ? `"${name}"` : 'değiştirilmedi',
      type: type || 'değiştirilmedi',
      locale: locale || 'değiştirilmedi',
      messagesCount: messages ? messages.length : 'değiştirilmedi',
      userIdsCount: userIds ? userIds.length : 'değiştirilmedi'
    });
    
    // ObjectId validasyonu
    if (!mongoose.Types.ObjectId.isValid(id)) {
      console.log(`❌ Geçersiz senaryo ID'si: ${id}`);
      return res.status(400).json({
        success: false,
        message: 'Geçersiz senaryo ID\'si'
      });
    }
    
    // Senaryo var mı kontrol et
    const existingScenario = await Scenario.findById(id);
    if (!existingScenario) {
      console.log(`❌ Senaryo bulunamadı - ID: ${id}`);
      return res.status(404).json({
        success: false,
        message: 'Senaryo bulunamadı'
      });
    }
    
    console.log(`✅ Mevcut senaryo bulundu:`, {
      name: existingScenario.name,
      type: existingScenario.type,
      locale: existingScenario.locale,
      messagesCount: existingScenario.messages ? existingScenario.messages.length : 0,
      userIdsCount: existingScenario.userIds ? existingScenario.userIds.length : 0
    });
    
    // Güncelleme verilerini hazırla
    const updateData = {};
    
    if (name !== undefined) {
      if (!name || typeof name !== 'string' || name.trim().length === 0) {
        console.log(`❌ Geçersiz senaryo adı: "${name}"`);
        return res.status(400).json({
          success: false,
          message: 'Senaryo adı geçerli olmalıdır'
        });
      }
      
      // Aynı isimde başka senaryo var mı kontrol et
      const duplicateScenario = await Scenario.findOne({ 
        name: name.trim(), 
        _id: { $ne: id } 
      });
      if (duplicateScenario) {
        console.log(`❌ Aynı isimde senaryo mevcut: "${name.trim()}"`);
        return res.status(409).json({
          success: false,
          message: 'Bu isimde bir senaryo zaten mevcut'
        });
      }
      
      updateData.name = name.trim();
      console.log(`📝 Senaryo adı güncellenecek: "${existingScenario.name}" -> "${name.trim()}"`);
    }
    
    if (type !== undefined) {
      updateData.type = type;
      console.log(`📝 Senaryo tipi güncellenecek: "${existingScenario.type}" -> "${type}"`);
    }
    
    if (locale !== undefined) {
      updateData.locale = locale;
      console.log(`📝 Senaryo dili güncellenecek: "${existingScenario.locale}" -> "${locale}"`);
    }
    
    if (messages !== undefined) {
      console.log(`📝 Mesajlar güncelleniyor - Eski: ${existingScenario.messages ? existingScenario.messages.length : 0}, Yeni: ${messages.length}`);
      
      const validationErrors = validateScenarioData({ 
        name: name || existingScenario.name,
        type: type || existingScenario.type,
        locale: locale || existingScenario.locale,
        messages, 
        userIds: userIds || existingScenario.userIds 
      });
      
      if (validationErrors.length > 0) {
        console.log(`❌ Mesaj validasyon hatası:`, validationErrors);
        return res.status(400).json({
          success: false,
          message: 'Validasyon hatası',
          errors: validationErrors
        });
      }
      
      updateData.messages = messages;
      console.log(`✅ Mesajlar validasyonu başarılı`);
    }
    
    if (userIds !== undefined) {
      if (!Array.isArray(userIds)) {
        console.log(`❌ Kullanıcı ID'leri dizi değil:`, typeof userIds);
        return res.status(400).json({
          success: false,
          message: 'Kullanıcı ID\'leri bir dizi olmalıdır'
        });
      }
      
      // UserIds validasyonu
      for (let userId of userIds) {
        if (!mongoose.Types.ObjectId.isValid(userId)) {
          console.log(`❌ Geçersiz kullanıcı ID'si: ${userId}`);
          return res.status(400).json({
            success: false,
            message: 'Geçersiz kullanıcı ID\'si: ' + userId
          });
        }
      }
      
      updateData.userIds = userIds;
      console.log(`📝 Kullanıcı ID'leri güncellenecek - Eski: ${existingScenario.userIds ? existingScenario.userIds.length : 0}, Yeni: ${userIds.length}`);
    }
    
    if (minutes !== undefined) {
      const m = Number(minutes);
      if (!Number.isFinite(m) || m < 0) {
        return res.status(400).json({
          success: false,
          message: 'minutes alanı 0 veya pozitif bir sayı olmalıdır'
        });
      }
      updateData.minutes = m;
      console.log(`📝 Senaryo minutes güncellenecek: "${existingScenario.minutes ?? 0}" -> "${m}"`);
    }

    if (premiumOnly !== undefined) {
      if (typeof premiumOnly !== 'boolean') {
        return res.status(400).json({
          success: false,
          message: 'premiumOnly alanı boolean olmalıdır'
        });
      }
      updateData.premiumOnly = premiumOnly;
      console.log(`📝 Senaryo premiumOnly güncellenecek: "${existingScenario.premiumOnly ?? false}" -> "${premiumOnly}"`);
    }

    // Ensure premiumOnly is true for premium triggers
    const finalType = updateData.type || existingScenario.type;
    if (finalType === 'premium_scenario_triggers') {
        updateData.premiumOnly = true;
        console.log(`🔒 Premium senaryo tipi için premiumOnly=true zorlandı.`);
    }
    
    console.log(`💾 Senaryo veritabanında güncelleniyor...`);
    const updatedScenario = await Scenario.findByIdAndUpdate(
      id,
      updateData,
      { new: true, runValidators: true }
    ).populate('userIds', 'name email profileImages');
    
    console.log(`✅ Senaryo başarıyla güncellendi - ID: ${id}`);
    
    // Eğer mesajlar güncellendiyse, yeni mesajları mevcut kullanıcılara trigger olarak gönder
    if (messages !== undefined && existingScenario.messages) {
      console.log(`🚀 Trigger işlemi başlatılıyor...`);
      console.log(`📊 Trigger analizi:`, {
        scenarioId: id,
        scenarioName: existingScenario.name,
        oldMessagesCount: existingScenario.messages.length,
        newMessagesCount: messages.length,
        willCheckForNewMessages: true
      });
      
      try {
        await triggerService.handleScenarioUpdate(
          id,
          existingScenario.messages,
          messages
        );
        console.log('✅ Senaryo güncelleme triggerlari başarıyla oluşturuldu');
      } catch (triggerError) {
        console.error('❌ Senaryo güncelleme triggerlari oluşturulurken hata:', triggerError);
        console.error('❌ Trigger hata detayı:', {
          scenarioId: id,
          errorMessage: triggerError.message,
          errorStack: triggerError.stack
        });
        // Trigger hatası senaryo güncellemesini engellemez, sadece log'lanır
      }
    } else {
      console.log(`ℹ️ Trigger işlemi atlandı:`, {
        messagesUpdated: messages !== undefined,
        existingMessagesExist: !!existingScenario.messages,
        reason: messages === undefined ? 'Mesajlar güncellenmedi' : 'Mevcut mesajlar yok'
      });
    }
    
    console.log(`🎉 Senaryo güncelleme işlemi tamamlandı - ID: ${id}`);
    res.json({
      success: true,
      message: 'Senaryo başarıyla güncellendi',
      data: updatedScenario
    });
    
  } catch (error) {
    console.error('❌ Senaryo güncelleme hatası:', error);
    console.error('❌ Hata detayı:', {
      scenarioId: req.params.id,
      errorMessage: error.message,
      errorStack: error.stack
    });
    res.status(500).json({
      success: false,
      message: 'Sunucu hatası',
      error: error.message
    });
  }
});

// DELETE /scenarios/:id - Belirtilen ID'ye ait senaryoyu sil
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    // ObjectId validasyonu
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Geçersiz senaryo ID\'si'
      });
    }
    
    const deletedScenario = await Scenario.findByIdAndDelete(id);
    
    if (!deletedScenario) {
      return res.status(404).json({
        success: false,
        message: 'Senaryo bulunamadı'
      });
    }
    
    res.json({
      success: true,
      message: 'Senaryo başarıyla silindi',
      data: {
        id: deletedScenario._id,
        name: deletedScenario.name
      }
    });
    
  } catch (error) {
    console.error('Senaryo silme hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Sunucu hatası',
      error: error.message
    });
  }
});

// POST /scenarios/upload-image - Senaryo mesajları için medya dosyası yükle
router.post('/upload-image', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Medya dosyası sağlanmadı'
      });
    }

    // Generate URL for the uploaded file
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const fileUrl = `${baseUrl}/uploads/scenarios/${req.file.filename}`;

    res.json({
      success: true,
      message: 'Medya dosyası başarıyla yüklendi',
      data: {
        url: fileUrl,
        filename: req.file.filename,
        originalName: req.file.originalname,
        size: req.file.size,
        mimetype: req.file.mimetype
      }
    });
  } catch (error) {
    console.error('Senaryo fotoğraf yükleme hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Sunucu hatası',
      error: error.message
    });
  }
});

// POST /scenarios/upload-images - Senaryo mesajları için çoklu medya dosyası yükle
router.post('/upload-images', upload.array('images', 10), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Medya dosyaları sağlanmadı'
      });
    }

    // Process each uploaded media file
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const uploadedFiles = req.files.map(file => ({
      url: `${baseUrl}/uploads/scenarios/${file.filename}`,
      filename: file.filename,
      originalName: file.originalname,
      size: file.size,
      mimetype: file.mimetype
    }));

    res.json({
      success: true,
      message: `${uploadedFiles.length} medya dosyası başarıyla yüklendi`,
      data: {
        images: uploadedFiles,
        count: uploadedFiles.length
      }
    });
  } catch (error) {
    console.error('Senaryo çoklu fotoğraf yükleme hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Sunucu hatası',
      error: error.message
    });
  }
});

// DELETE /scenarios/delete-image/:filename - Senaryo fotoğrafını sil
router.delete('/delete-image/:filename', async (req, res) => {
  try {
    const { filename } = req.params;
    
    // Construct file path
    const filePath = path.join(__dirname, '../../../uploads/scenarios', filename);
    
    // Check if file exists
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        success: false,
        message: 'Dosya bulunamadı'
      });
    }
    
    // Delete the file
    fs.unlinkSync(filePath);
    
    res.json({
      success: true,
      message: 'Fotoğraf başarıyla silindi',
      data: { filename }
    });
  } catch (error) {
    console.error('Senaryo fotoğraf silme hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Sunucu hatası',
      error: error.message
    });
  }
});

// Manuel senaryo trigger atama endpoint'i
router.post('/assign-scenario-to-recent-users', async (req, res) => {
  try {
    const { scenarioId, registrationDate } = req.body;

    // Validasyon
    if (!scenarioId) {
      return res.status(400).json({
        success: false,
        message: 'Senaryo ID gereklidir'
      });
    }

    if (!registrationDate) {
      return res.status(400).json({
        success: false,
        message: 'Kayıt tarihi gereklidir'
      });
    }

    // Senaryo ID'nin geçerli olup olmadığını kontrol et
    if (!mongoose.Types.ObjectId.isValid(scenarioId)) {
      return res.status(400).json({
        success: false,
        message: 'Geçersiz senaryo ID formatı'
      });
    }

    // Senaryonun var olup olmadığını kontrol et
    const scenario = await Scenario.findById(scenarioId);
    if (!scenario) {
      return res.status(404).json({
        success: false,
        message: 'Senaryo bulunamadı'
      });
    }

    // Tarihi parse et
    const targetDate = new Date(registrationDate);
    if (isNaN(targetDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'Geçersiz tarih formatı'
      });
    }

    // Belirtilen tarihten sonra kayıt olan kullanıcıları bul
    // other: false olan (bot olmayan) kullanıcıları al
    const users = await User.find({
      createdAt: { $gte: targetDate },
      other: false, // Bot olmayan kullanıcılar
      isBanned: { $ne: true } // Banlanmamış kullanıcılar
    }).select('_id name email createdAt');

    if (users.length === 0) {
      return res.status(200).json({
        success: true,
        message: 'Belirtilen tarihten sonra kayıt olan kullanıcı bulunamadı',
        data: {
          scenarioId,
          targetDate,
          usersFound: 0,
          triggersCreated: 0
        }
      });
    }

    // Her kullanıcı için senaryo trigger'larını oluştur
    let successCount = 0;
    let errorCount = 0;
    const errors = [];

    for (const user of users) {
      try {
        // Senaryodaki userIds'lerden uygun botları filtrele
        const scenarioBots = await User.find({ 
          _id: { $in: scenario.userIds }, 
          other: true // Bot kullanıcıları
        }); 

        if (scenarioBots.length === 0) { 
          console.warn(`⚠️ Senaryoda bot bulunamadı: ${scenario._id}`); 
          throw new Error('Senaryoda uygun bot bulunamadı'); 
        } 

        // Senaryodaki botlardan rastgele seç 
        const selectedBot = scenarioBots[Math.floor(Math.random() * scenarioBots.length)];
        const botId = selectedBot._id;
        
        // Senaryo trigger'larını oluştur
        await triggerService.createScenarioMessageTriggers(user._id, scenario, botId);
        successCount++;
        
        console.log(`✅ Senaryo trigger'ları oluşturuldu - Kullanıcı: ${user.name} (${user._id}), Bot: ${selectedBot.name} (${botId})`);
        
      } catch (error) {
        errorCount++;
        errors.push({
          userId: user._id,
          userName: user.name,
          error: error.message
        });
        console.error(`❌ Trigger oluşturma hatası - Kullanıcı: ${user.name} (${user._id}):`, error.message);
      }
    }

    // Sonuç döndür
    res.status(200).json({
      success: true,
      message: `Senaryo trigger'ları başarıyla atandı`,
      data: {
        scenarioId,
        scenarioName: scenario.name,
        targetDate,
        usersFound: users.length,
        triggersCreated: successCount,
        errors: errorCount,
        errorDetails: errors.length > 0 ? errors : undefined
      }
    });

  } catch (error) {
    console.error('❌ Manuel senaryo trigger atama hatası:', error);
    res.status(500).json({
      success: false,
      message: 'Sunucu hatası',
      error: error.message
    });
  }
});

router.post('/assign-scenario-to-user', async (req, res) => {
  try {
    const { scenarioId, userId, botId } = req.body;

    if (!scenarioId || !userId) {
      return res.status(400).json({ success: false, message: 'scenarioId ve userId gereklidir' });
    }
    if (!mongoose.Types.ObjectId.isValid(scenarioId) || !mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ success: false, message: 'Geçersiz ID formatı' });
    }

    const scenario = await Scenario.findById(scenarioId);
    if (!scenario) {
      return res.status(404).json({ success: false, message: 'Senaryo bulunamadı' });
    }

    const targetUser = await User.findById(userId).select('_id name other isBanned');
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
    }
    if (targetUser.other === true) {
      return res.status(400).json({ success: false, message: 'Bot kullanıcısına senaryo atanamaz' });
    }
    if (targetUser.isBanned) {
      return res.status(400).json({ success: false, message: 'Banlı kullanıcıya senaryo atanamaz' });
    }

    let selectedBotId = null;
    if (botId && mongoose.Types.ObjectId.isValid(botId)) {
      const botUser = await User.findById(botId).select('_id other');
      if (botUser && botUser.other === true) {
        selectedBotId = botUser._id;
      }
    }

    if (!selectedBotId) {
      const scenarioBots = await User.find({ _id: { $in: scenario.userIds || [] }, other: true }).limit(50);
      if (scenarioBots.length > 0) {
        const picked = scenarioBots[Math.floor(Math.random() * scenarioBots.length)];
        selectedBotId = picked._id;
      } else {
        const randomBot = await triggerService.selectRandomBot(targetUser._id);
        if (randomBot) {
          selectedBotId = randomBot._id;
        }
      }
    }

    if (!selectedBotId) {
      return res.status(400).json({ success: false, message: 'Uygun bot bulunamadı' });
    }

    await triggerService.createScenarioMessageTriggers(targetUser._id, scenario, selectedBotId);

    return res.status(200).json({
      success: true,
      message: 'Senaryo kullanıcıya atandı',
      data: {
        scenarioId: scenario._id,
        scenarioName: scenario.name,
        userId: targetUser._id,
        botId: selectedBotId,
        triggersCreated: Array.isArray(scenario.messages) ? scenario.messages.length : 0
      }
    });
  } catch (error) {
    console.error('❌ Manuel kullanıcıya senaryo atama hatası:', error);
    res.status(500).json({ success: false, message: 'Sunucu hatası', error: error.message });
  }
});

module.exports = router;