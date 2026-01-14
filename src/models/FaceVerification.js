const mongoose = require('mongoose');

const faceVerificationSchema = new mongoose.Schema({
  // User reference
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  
  // Verification details
  imagePath: {
    type: String,
    required: true,
  },
  imageUrl: {
    type: String, // Public URL if using cloud storage
  },
  originalFilename: {
    type: String,
  },
  fileSize: {
    type: Number, // in bytes
  },
  mimeType: {
    type: String,
  },
  
  // Verification result
  isSuccessful: {
    type: Boolean,
    required: true,
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending',
    required: true,
  },
  confidence: {
    type: Number, // Confidence score from face recognition service
    min: 0,
    max: 1,
  },
  
  // Verification metadata
  verificationMethod: {
    type: String,
    default: 'simulated',
  },
  ipAddress: {
    type: String,
  },
  deviceInfo: {
    platform: String,
    version: String,
  },
  
  // Timestamps
  createdAt: {
    type: Date,
    default: Date.now,
    index: true,
  },
  processedAt: {
    type: Date,
  },
  
  // Additional data
  notes: {
    type: String,
  },
  errorMessage: {
    type: String,
  },
  aiAnalysis: {
    type: mongoose.Schema.Types.Mixed,
  },
}, {
  timestamps: true,
});

// Indexes for better query performance
faceVerificationSchema.index({ userId: 1, createdAt: -1 });
faceVerificationSchema.index({ isSuccessful: 1, createdAt: -1 });

// Virtual for getting verification age
faceVerificationSchema.virtual('verificationAge').get(function() {
  return Date.now() - this.createdAt.getTime();
});

// Static method to get user's verification history
faceVerificationSchema.statics.getUserVerifications = function(userId, limit = 10) {
  return this.find({ userId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('userId', 'name email isVerified');
};

// Static method to get verification statistics
faceVerificationSchema.statics.getVerificationStats = function(startDate, endDate) {
  const matchStage = {};
  if (startDate || endDate) {
    matchStage.createdAt = {};
    if (startDate) matchStage.createdAt.$gte = new Date(startDate);
    if (endDate) matchStage.createdAt.$lte = new Date(endDate);
  }

  return this.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: null,
        totalAttempts: { $sum: 1 },
        successfulVerifications: {
          $sum: { $cond: ['$isSuccessful', 1, 0] }
        },
        failedVerifications: {
          $sum: { $cond: ['$isSuccessful', 0, 1] }
        },
        averageConfidence: { $avg: '$confidence' },
      }
    },
    {
      $project: {
        _id: 0,
        totalAttempts: 1,
        successfulVerifications: 1,
        failedVerifications: 1,
        successRate: {
          $multiply: [
            { $divide: ['$successfulVerifications', '$totalAttempts'] },
            100
          ]
        },
        averageConfidence: { $round: ['$averageConfidence', 3] },
      }
    }
  ]);
};

module.exports = mongoose.model('FaceVerification', faceVerificationSchema);
