const mongoose = require('mongoose');

const verifiedProfileImageSchema = new mongoose.Schema({
  url: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true,
  },
  verifiedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    index: true,
  },
  verifiedAt: {
    type: Date,
    default: Date.now,
    index: true,
  },
  notes: {
    type: String,
    default: '',
  },

  // AI Moderation Analysis
  aiAnalysis: {
    isApproved: {
      type: Boolean,
      default: false,
      index: true,
    },
    nsfwScore: {
      type: Number,
      min: 0,
      max: 1,
      default: 0,
    },
    hasContactInfo: {
      type: Boolean,
      default: false,
      index: true,
    },
    contactInfoDetails: [{
      type: String,
    }],
    imageQuality: {
      resolution: {
        type: String,
        enum: ['low', 'medium', 'high'],
        default: 'medium',
      },
      clarity: {
        type: Number,
        min: 0,
        max: 1,
        default: 0.5,
      },
      lighting: {
        type: String,
        enum: ['poor', 'acceptable', 'good'],
        default: 'acceptable',
      },
    },
    detailedReport: {
      type: String,
      default: '',
    },
    photoDescription: {
      type: String,
      default: '',
    },
    detectedObjects: [{
      type: String,
    }],
    tags: [{
      type: String,
    }],
    rejectionReasons: [{
      type: {
        type: String,
        enum: ['nsfw', 'contact_info', 'hate_symbol', 'low_quality', 'other'],
      },
      description: String,
    }],
    confidence: {
      type: Number,
      min: 0,
      max: 1,
      default: 0,
    },
    flags: [{
      type: {
        type: String,
        enum: ['nsfw', 'contact_info', 'low_quality', 'inappropriate', 'other'],
      },
      severity: {
        type: String,
        enum: ['low', 'medium', 'high'],
      },
      description: String,
    }],
  },

  analyzedAt: {
    type: Date,
    index: true,
  },
  aiProvider: {
    type: String,
    default: 'together',
    enum: ['together', 'replicate', 'other'],
  },
  aiModel: {
    type: String,
    default: '',
  },

  // Manual Review (Admin override)
  manualReview: {
    reviewed: {
      type: Boolean,
      default: false,
      index: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
    },
    reviewedAt: Date,
    decision: {
      type: String,
      enum: ['approved', 'rejected'],
    },
    reviewNotes: String,
  },

  // Final status (AI + Manual Review combined)
  finalStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending',
    index: true,
  },
}, {
  timestamps: true,
});

// Indexes for performance
verifiedProfileImageSchema.index({ verifiedAt: -1 });
verifiedProfileImageSchema.index({ analyzedAt: -1 });
verifiedProfileImageSchema.index({ 'aiAnalysis.isApproved': 1, finalStatus: 1 });
verifiedProfileImageSchema.index({ userId: 1, finalStatus: 1 });

module.exports = mongoose.model('VerifiedProfileImage', verifiedProfileImageSchema);
