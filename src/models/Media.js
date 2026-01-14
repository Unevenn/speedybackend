const mongoose = require('mongoose');

const mediaSchema = new mongoose.Schema({
  type: {
    type: String,
    required: true,
    enum: ['video', 'image', 'audio', 'document'],
    trim: true,
  },
  url: {
    type: String,
    required: true,
    trim: true,
    validate: {
      validator: function(v) {
        // Basic URL validation
        const urlRegex = /^(https?:\/\/)?([\da-z\.-]+)\.([a-z\.]{2,6})([\/\w \.-]*)*\/?$/;
        return urlRegex.test(v);
      },
      message: 'Please provide a valid URL'
    }
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    sparse: true, // Allow null values but ensure uniqueness when present
  },
  title: {
    type: String,
    trim: true,
    maxlength: 100,
  },
  locale: {
    type: String,
    trim: true,
    maxlength: 10,
    default: 'en',
    validate: {
      validator: function(v) {
        // Basic locale validation (language code or language-country code)
        const localeRegex = /^[a-z]{2}(-[A-Z]{2})?$/;
        return localeRegex.test(v);
      },
      message: 'Please provide a valid locale format (e.g., "en", "tr", "en-US", "tr-TR")'
    }
  },
  minutes: {
    type: Number,
    default: 0,
    min: 0,
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

// Indexes for better query performance
mediaSchema.index({ type: 1, isActive: 1 });
mediaSchema.index({ userId: 1, isActive: 1 });
mediaSchema.index({ locale: 1, isActive: 1 });
mediaSchema.index({ createdAt: -1 });
mediaSchema.index({ minutes: 1 });

// Static method to get random media
mediaSchema.statics.getRandomMedia = async function(type = null, isActive = true) {
  const query = { isActive };
  if (type) {
    query.type = type;
  }

  const count = await this.countDocuments(query);
  if (count === 0) {
    return null;
  }

  const random = Math.floor(Math.random() * count);
  return this.findOne(query).skip(random);
};

// Static method to get random media with optional user filter
mediaSchema.statics.getRandomMediaForUser = async function(excludeUserId = null, type = null) {
  const query = { isActive: true };
  if (type) {
    query.type = type;
  }
  if (excludeUserId) {
    query.userId = { $ne: excludeUserId };
  }

  const count = await this.countDocuments(query);
  if (count === 0) {
    return null;
  }

  const random = Math.floor(Math.random() * count);
  return this.findOne(query).skip(random).populate('userId', 'name profileImages other');
};

// Static method to get media by user
mediaSchema.statics.getMediaByUser = async function(userId, type = null, limit = 10) {
  const query = { userId, isActive: true };
  if (type) {
    query.type = type;
  }

  return this.find(query)
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('userId', 'name profileImages other');
};

module.exports = mongoose.model('Media', mediaSchema);