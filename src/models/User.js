const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const remoteConfigService = require('../services/remoteConfigService');
const CreditLog = require('./CreditLog');

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    unique: true,
    sparse: true, // Allow null values but ensure uniqueness when present
    lowercase: true,
    trim: true,
    validate: {
      validator: function (v) {
        // For bot users, email is required and must be valid
        if (this.other === true) {
          if (!v) return false;
          const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
          return emailRegex.test(v);
        }
        // For regular users, if email is provided, it must be valid
        if (v) {
          const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
          return emailRegex.test(v);
        }
        return true;
      },
      message: 'Valid email is required for users'
    }
  },
  password: {
    type: String,
    select: false, // Don't include in queries by default
  },

  // Social Login IDs
  googleId: {
    type: String,
    unique: true,
    sparse: true,
  },
  appleId: {
    type: String,
    unique: true,
    sparse: true,
  },
  spotifyId: {
    type: String,
    unique: true,
    sparse: true,
  },

  // Device Information
  deviceId: {
    type: String,
    required: true
    // unique: true,
  },
  pushToken: {
    type: String,
  },
  platform: {
    type: String,
    enum: ['ios', 'android'],
    trim: true,
  },
  ipAddress: {
    type: String,
    trim: true,
  },
  ipInfo: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },

  // Basic Profile Information
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 50,
    validate: {
      validator: function (v) {
        return v && v.length >= 2;
      },
      message: 'Name must be at least 2 characters long'
    }
  },

  gender: {
    type: String,
    enum: ['male', 'female', 'non-binary', 'other'],
    validate: {
      validator: function (v) {
        // For bot users, gender is required
        if (this.other === true && !v) {
          return false;
        }
        return true;
      },
      message: 'Gender is required for bot users'
    }
  },
  birthDate: {
    type: Date,
  },
  // Physical Attributes
  height: {
    type: Number, // in cm
    min: [100, 'Height must be at least 100cm'],
    max: [250, 'Height cannot exceed 250cm'],
    validate: {
      validator: function (v) {
        // Height is optional for bots, but if provided must be valid
        if (v && (v < 100 || v > 250)) {
          return false;
        }
        return true;
      },
      message: 'Height must be between 100-250cm if provided'
    }
  },

  // Interests and Preferences
  interests: [{
    type: String,
    trim: true,
  }],
  // Profile Images
  profileImages: [{
    type: String, // Array of image URLs
  }],
  location: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  deviceCountry: {
    type: String,
    trim: true,
  },
  deviceLocale: {
    type: String,
    trim: true,
  },
  // Status and Verification
  isActive: {
    type: Boolean,
    default: true,
  },
  isVerified: {
    type: Boolean,
    default: false,
  },
  isOnline: {
    type: Boolean,
    default: false,
  },
  lastSeen: {
    type: Date,
    default: Date.now,
  },
  lastPurchaseDate: {
    type: Date,
    default: null
  },
  other: {
    type: Boolean,
    default: false,
  },
  otherConfig: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  subscribeStatus: {
    type: String,
    default: "None",
  },
  subscription: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  credit: {
    type: Number,
    min: 0,
  },
  boosts: {
    type: Number,
    min: 0,
  },
  // Daily Interaction Limits
  dailyLikesCount: {
    type: Number,
    default: 0
  },
  lastLikeDate: {
    type: Date,
    default: Date.now
  },
  lastFortuneWheelSpinDate: {
    type: Date,
    default: null
  },
  totalSpentCoin: {
    type: Number,
    default: 0
  },
  highestLevel: {
    type: Number,
    default: 0
  },
  // Social Connections
  spotifyConnected: {
    type: Boolean,
    default: false,
  },
  spotifyData: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  // User Preferences
  preferences: {
    purpose: {
      type: String,
    },
    meetingPlace: {
      type: String,
    },
    outdoorActivity: {
      type: String,
    },
    indoorActivity: {
      type: String,
    },
    preferencesCompleted: {
      type: Boolean,
      default: false,
    },
  },
  // Account Status
  accountStatus: {
    type: String,
    enum: ['active', 'deleted', 'suspended', 'banned'],
    default: 'active',
  },
  deletedAt: {
    type: Date,
    default: null,
  },
  isBanned: {
    type: Boolean,
    default: false,
  },
  // Blocked Users List
  blockedUsers: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  }],
  // Platform and Marketing Data
  referrer: {
    type: String,
    trim: true,
  },
  // Facebook Attribution Data
  installReferrer: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  facebookAttribution: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  campaignId: {
    type: String,
    trim: true,
    index: true,
  },
  campaignGroupId: {
    type: String,
    trim: true,
    index: true,
  },
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

// Indexes for performance
userSchema.index({ isActive: 1 });
userSchema.index({ gender: 1 });

// userSchema.index({ 'location': '2dsphere', isActive: 1 }, { sparse: true }); // Compound index for nearby queries (sparse to allow null values)
userSchema.index({ deviceId: 1 }); // For device-based queries
userSchema.index({ other: 1, gender: 1, isActive: 1 });
userSchema.index({ ipAddress: 1 }); // For IP-based queries
userSchema.index({ other: 1, lastSeen: 1 });
userSchema.index({ name: 1 });
userSchema.index({ createdAt: -1 });
userSchema.index({ other: 1, deviceCountry: 1, createdAt: -1 });


// Virtual for calculating age from birthDate
userSchema.virtual('calculatedAge').get(function () {
  if (!this.birthDate) return null;
  const today = new Date();
  const birthDate = new Date(this.birthDate);
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age;
});

// Virtual for calculating zodiac sign from birthDate
userSchema.virtual('calculatedZodiacSign').get(function () {
  if (!this.birthDate) return null;

  const date = new Date(this.birthDate);
  if (isNaN(date.getTime())) return null;

  const month = date.getMonth() + 1; // 0-11 -> 1-12
  const day = date.getDate();

  // Burç hesaplama mantığı
  if ((month === 3 && day >= 21) || (month === 4 && day <= 19)) {
    return 'Koç';
  } else if ((month === 4 && day >= 20) || (month === 5 && day <= 20)) {
    return 'Boğa';
  } else if ((month === 5 && day >= 21) || (month === 6 && day <= 20)) {
    return 'İkizler';
  } else if ((month === 6 && day >= 21) || (month === 7 && day <= 22)) {
    return 'Yengeç';
  } else if ((month === 7 && day >= 23) || (month === 8 && day <= 22)) {
    return 'Aslan';
  } else if ((month === 8 && day >= 23) || (month === 9 && day <= 22)) {
    return 'Başak';
  } else if ((month === 9 && day >= 23) || (month === 10 && day <= 22)) {
    return 'Terazi';
  } else if ((month === 10 && day >= 23) || (month === 11 && day <= 21)) {
    return 'Akrep';
  } else if ((month === 11 && day >= 22) || (month === 12 && day <= 21)) {
    return 'Yay';
  } else if ((month === 12 && day >= 22) || (month === 1 && day <= 19)) {
    return 'Oğlak';
  } else if ((month === 1 && day >= 20) || (month === 2 && day <= 18)) {
    return 'Kova';
  } else if ((month === 2 && day >= 19) || (month === 3 && day <= 20)) {
    return 'Balık';
  }

  return null;
});

// Virtual for getting city from location
userSchema.virtual('calculatedCity').get(function () {
  if (this.location && this.location.city) {
    return this.location.city;
  }
  return null;
});

// Pre-save middleware to set default values from remote config
userSchema.pre('save', async function (next) {
  // Set default credit and boosts from remote config if they are not set
  if (this.isNew) {
    try {
      const defaults = await remoteConfigService.getUserDefaults();

      if (this.credit === undefined || this.credit === null) {
        this.credit = defaults.user_default_credit;
        try {
          await CreditLog.create({
            userId: this._id,
            action: 'default_credit',
            amount: defaults.user_default_credit,
            balanceBefore: 0,
            balanceAfter: defaults.user_default_credit,
            context: { source: 'remote_config' }
          });
        } catch (err) {
          console.error('Failed to create credit log for default credit:', err);
        }
      }

      if (this.boosts === undefined || this.boosts === null) {
        this.boosts = defaults.user_default_boosts;
      }
    } catch (error) {
      console.error('Error setting default values from remote config:', error);
      // Remote config servisinin kendi fallback değerlerini kullan
      const fallbackDefaults = await remoteConfigService.getUserDefaults();
      if (this.credit === undefined || this.credit === null) {
        this.credit = fallbackDefaults.user_default_credit;
        try {
          await CreditLog.create({
            userId: this._id,
            action: 'DEFAULT_CREDIT',
            amount: fallbackDefaults.user_default_credit,
            balanceBefore: 0,
            balanceAfter: fallbackDefaults.user_default_credit,
            context: { source: 'remote_config_fallback' }
          });
        } catch (err) {
          console.error('Failed to create credit log for default credit (fallback):', err);
        }
      }
      if (this.boosts === undefined || this.boosts === null) {
        this.boosts = fallbackDefaults.user_default_boosts;
      }
    }
  }
  next();
});

// Pre-save middleware to hash password
userSchema.pre('save', async function (next) {
  // Only hash password if it's modified
  if (!this.isModified('password')) return next();

  // Hash password with cost of 12
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// Pre-save middleware to calculate age
userSchema.pre('save', function (next) {
  if (this.birthDate && this.isModified('birthDate')) {
    this.age = this.calculatedAge;
  }
  next();
});

// Instance method to check password
userSchema.methods.correctPassword = async function (candidatePassword, userPassword) {
  return await bcrypt.compare(candidatePassword, userPassword);
};

// Instance method to update last active
userSchema.methods.updateLastActive = function () {
  this.lastSeen = new Date();
  this.isOnline = true;
  return this.save({ validateBeforeSave: false });
};

// Instance method to set offline
userSchema.methods.setOffline = function () {
  this.isOnline = false;
  return this.save({ validateBeforeSave: false });
};

// Instance method to check and reset daily limits
userSchema.methods.checkAndResetDailyLimits = function() {
  const today = new Date();
  const lastLike = this.lastLikeDate ? new Date(this.lastLikeDate) : new Date(0);
  
  // Check if it's a new day
  const isSameDay = lastLike.getDate() === today.getDate() && 
                    lastLike.getMonth() === today.getMonth() && 
                    lastLike.getFullYear() === today.getFullYear();
  
  if (!isSameDay) {
    this.dailyLikesCount = 0;
    this.lastLikeDate = today;
    return true;
  }
  return false;
};

// Instance method to update profile completion
userSchema.methods.updateProfileCompletion = function () {
  let completedFields = 0;
  const totalRequiredFields = 8; // Adjust based on your requirements

  // Check required fields for profile completion
  if (this.name && this.name.trim()) completedFields++;
  if (this.age && this.age >= 18) completedFields++;
  if (this.gender) completedFields++;
  if (this.bio && this.bio.trim()) completedFields++;
  if (this.profileImage) completedFields++;
  if (this.location && this.location.coordinates && this.location.coordinates.length === 2) completedFields++;
  if (this.interests && this.interests.length > 0) completedFields++;


  // Calculate completion percentage
  this.profileCompletion = Math.round((completedFields / totalRequiredFields) * 100);


  return this;
};

// Static method to find users for matching
userSchema.statics.findUsersForMatching = function (currentUser, options = {}) {
  const {
    limit = 20,
    skip = 0,
    maxDistance = 50000, // 50km in meters
    excludeUserIds = [],
  } = options;

  const query = {
    _id: { $ne: currentUser._id, $nin: excludeUserIds },
  };



  let aggregationPipeline = [];

  // Location-based filtering if user has location - must be first stage
  if (currentUser.location && currentUser.location.coordinates) {
    // aggregationPipeline.push({
    //   $geoNear: {
    //     near: {
    //       type: 'Point',
    //       coordinates: currentUser.location.coordinates,
    //     },
    //     distanceField: 'distance',
    //     maxDistance: maxDistance,
    //     spherical: true,
    //     query: query, // Apply other filters in geoNear
    //   },
    // });
  } else {
    // If no location, use regular match
    aggregationPipeline.push({ $match: query });
  }



  // Add skip and limit for pagination
  if (skip > 0) {
    aggregationPipeline.push({ $skip: skip });
  }
  aggregationPipeline.push({ $limit: limit });

  // return this.aggregate(aggregationPipeline);
  return this.find({
    other: true,
    // gender: gender,
  }).limit(limit);
};


userSchema.statics.findBotUsers = function (gender = 'female', limit = 10) {
  return this.find({
    other: true,
    gender: gender,
    isActive: true,
  }).limit(limit);
};

module.exports = mongoose.model('User', userSchema);
