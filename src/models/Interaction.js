const mongoose = require('mongoose');

const interactionSchema = new mongoose.Schema({
  // Etkileşimi yapan kullanıcı
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },

  // Etkileşim hedefi (kullanıcı, profil, içerik vb.)
  targetId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true
  },

  // Hedef türü (user, profile, post, message vb.)
  targetType: {
    type: String,
    required: true
  },

  // Etkileşim türü
  type: {
    type: String,
    required: true
  },

  // Etkileşim metadatası (ek bilgiler)
  data: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  }
}, {
  timestamps: true
});

// Indexler
interactionSchema.index({ userId: 1, createdAt: -1 });
interactionSchema.index({ targetId: 1, targetType: 1 });
interactionSchema.index({ type: 1, createdAt: -1 });
interactionSchema.index({ userId: 1, type: 1 });
interactionSchema.index({ sessionId: 1 });
interactionSchema.index({ createdAt: -1 });

// Kullanıcının belirli bir türdeki etkileşimlerini getir
interactionSchema.statics.getUserInteractions = function(userId, type = null, limit = 50) {
  const query = { userId };
  if (type) {
    query.type = type;
  }
  
  return this.find(query)
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('targetId');
};

// Belirli bir hedefe yapılan etkileşimleri getir
interactionSchema.statics.getTargetInteractions = function(targetId, targetType, type = null, limit = 50) {
  const query = { targetId, targetType };
  if (type) {
    query.type = type;
  }
  
  return this.find(query)
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('userId', 'name profilePicture');
};

// Etkileşim istatistikleri
interactionSchema.statics.getInteractionStats = function(userId, startDate, endDate) {
  const matchStage = {
    userId: new mongoose.Types.ObjectId(userId)
  };
  
  if (startDate && endDate) {
    matchStage.createdAt = {
      $gte: new Date(startDate),
      $lte: new Date(endDate)
    };
  }
  
  return this.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: '$type',
        count: { $sum: 1 },
        totalDuration: { $sum: '$duration' },
        avgDuration: { $avg: '$duration' }
      }
    },
    { $sort: { count: -1 } }
  ]);
};

// Popüler hedefleri getir
interactionSchema.statics.getPopularTargets = function(targetType, type = null, limit = 10) {
  const matchStage = { targetType };
  if (type) {
    matchStage.type = type;
  }
  
  return this.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: '$targetId',
        count: { $sum: 1 },
        uniqueUsers: { $addToSet: '$userId' }
      }
    },
    {
      $addFields: {
        uniqueUserCount: { $size: '$uniqueUsers' }
      }
    },
    { $sort: { count: -1 } },
    { $limit: limit }
  ]);
};

// Günlük aktif kullanıcılar
interactionSchema.statics.getDailyActiveUsers = function(date = new Date()) {
  const startOfDay = new Date(date);
  startOfDay.setHours(0, 0, 0, 0);
  
  const endOfDay = new Date(date);
  endOfDay.setHours(23, 59, 59, 999);
  
  return this.distinct('userId', {
    createdAt: {
      $gte: startOfDay,
      $lte: endOfDay
    }
  });
};

const Interaction = mongoose.model('Interaction', interactionSchema);

module.exports = Interaction;