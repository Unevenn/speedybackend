const mongoose = require('mongoose');

const triggerSchema = new mongoose.Schema({
  // Tetikleme türü
  type: {
    type: String,
    required: true
  },

  // Hedef kullanıcı
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },

  // Tetikleme zamanı
  scheduledAt: {
    type: Date,
    required: true
  },

  // Tetikleme durumu
  status: {
    type: String,
    default: 'pending'
  },

  // Tetikleme verisi
  data: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },



  // Son hata mesajı
  lastError: {
    type: String
  },

  // Çalıştırıldığı zaman
  executedAt: {
    type: Date
  }
}, {
  timestamps: true
});

// Indexler
triggerSchema.index({ userId: 1, scheduledAt: 1 });
triggerSchema.index({ status: 1, scheduledAt: 1 });
triggerSchema.index({ scheduledAt: 1, status: 1 });

// Bekleyen tetiklemeleri getir (batch processing ile)
triggerSchema.statics.getPendingTriggers = function (limit = null) {
  const query = this.find({
    status: 'pending',
    scheduledAt: { $lte: new Date() }
  })
    .sort({ scheduledAt: 1 }); // En yakın zamanlı trigger'lar önce
  
  // Eğer limit belirtilmişse uygula
  if (limit && limit > 0) {
    query.limit(limit);
  }
  
  return query;
};

// Kullanıcı için bekleyen tetiklemeleri getir
triggerSchema.statics.getUserPendingTriggers = function (userId) {
  return this.find({
    userId,
    status: 'pending',
    scheduledAt: { $lte: new Date() }
  }).sort({ scheduledAt: 1 });
};

// Tetikleme başarılı olarak işaretle
triggerSchema.methods.markAsCompleted = function () {
  this.status = 'completed';
  this.executedAt = new Date();
  return this.save();
};

// Tetikleme başarısız olarak işaretle
triggerSchema.methods.markAsFailed = function (error) {
  this.status = 'failed';
  this.lastError = error;
  this.executedAt = new Date();
  return this.save();
};

// Tetikleme işleme alındı olarak işaretle
triggerSchema.methods.markAsProcessing = function () {
  this.status = 'processing';
  return this.save();
};

// Kullanıcı kayıt sonrası tetiklemeler oluştur
triggerSchema.statics.createUserRegistrationTriggers = async function (userId) {
  const User = mongoose.model('User');
  const u = await User.findById(userId).select('gender');
  if (!u || u.gender === 'female') {
    return [];
  }
  const now = new Date();

  const triggers = [
     //Görüntülü arama tetiklemesi - 2 dakika sonra
     {
       type: 'automatic_call_trigger',
       userId,
       scheduledAt: new Date(now.getTime() + 5 * 60 * 1000), // 5 dakika sonra
     },
    // Yeni kayıt kullanıcı bot mesajı - 3 dakika sonra
    {
      type: 'registered_user_message',
      userId,
      scheduledAt: new Date(now.getTime() + 3 * 60 * 1000), // 3 dakika sonra
    },
    {
      type: 'profile_photo_reminder',
      userId,
      scheduledAt: new Date(now.getTime() + 3 * 60 * 1000)
    },
    // Mesaj atmamış kullanıcı için özel bot mesajı - 15 dakika sonra
    {
      type: 'no_message_special_bot_message',
      userId,
      scheduledAt: new Date(now.getTime() + 15 * 60 * 1000), // 15 dakika sonra
    },
    // Fotoğraf yüklememiş kullanıcı için özel bot mesajı - 2 saat sonra
    {
      type: 'no_photo_special_bot_message',
      userId,
      scheduledAt: new Date(now.getTime() + 2 * 60 * 60 * 1000), // 2 saat sonra
    },
    // Kaçırdıklarım beğeni trigger'ı - 5 dakika sonra başlayıp her 5 dakikada bir tekrarlanacak
    {
      type: 'missed_connections_like',
      userId,
      scheduledAt: new Date(now.getTime() + 5 * 60 * 1000), // 5 dakika sonra
      data: {
        isRecurring: true, // Bu trigger tekrarlanan bir trigger
        intervalMinutes: 5 // Varsayılan aralık (remote config'den güncellenebilir)
      }
    },
    // Otomatik senaryo trigger'ı - 20 dakika sonra başlayıp her 20 dakikada bir tekrarlanacak
    {
      type: 'automatic_scenario_trigger',
      userId,
      scheduledAt: new Date(now.getTime() + 20 * 60 * 1000), // 20 dakika sonra
      data: {
        isRecurring: true, // Bu trigger tekrarlanan bir trigger
        intervalMinutes: 20 // Varsayılan aralık (remote config'den güncellenebilir)
      }
    }
  ];

  return this.insertMany(triggers);
};

// Eski tamamlanmış tetiklemeleri temizle
triggerSchema.statics.cleanupOldTriggers = function (daysOld = 30) {
  const cutoffDate = new Date(Date.now() - daysOld * 24 * 60 * 60 * 1000);
  return this.deleteMany({
    status: { $in: ['completed', 'failed'] },
    updatedAt: { $lt: cutoffDate }
  });
};

// Belirli bir trigger'ı force run için getir
triggerSchema.statics.getTriggerForForceRun = function (triggerId) {
  return this.findOne({
    _id: triggerId,
    status: 'pending'
  });
};

// Kullanıcının pending trigger'larını getir
triggerSchema.statics.getUserPendingTriggersForForce = function (userId) {
  return this.find({
    userId,
    status: 'pending'
  }).sort({ scheduledAt: 1 });
};

// Belirli bir scenarioId'ye atanmış kullanıcıları getir
triggerSchema.statics.getUsersByScenarioId = function (scenarioId) {
  return this.find({
    'data.scenarioId': new mongoose.Types.ObjectId(scenarioId)
  }).distinct('userId');
};

const Trigger = mongoose.model('Trigger', triggerSchema);

module.exports = Trigger;
