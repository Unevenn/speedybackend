const mongoose = require('mongoose');

const reportSchema = new mongoose.Schema({
  // Reporter information
  reporterId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  
  // Reported user information
  reportedUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  
  // Report details
  reason: {
    type: String,
    enum: [
      'inappropriate_messages',
      'harassment',
      'spam',
      'fake_profile',
      'inappropriate_photos',
      'other'
    ],
    required: true,
  },
  
  description: {
    type: String,
    maxlength: 1000,
  },
  
  // Related match if applicable
  matchId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Match',
  },
  
  // Report status
  status: {
    type: String,
    enum: ['pending', 'reviewed', 'resolved', 'dismissed'],
    default: 'pending',
  },
  
  // Admin review information
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  reviewedAt: {
    type: Date,
  },
  reviewNotes: {
    type: String,
    maxlength: 1000,
  },
  
  // Action taken
  actionTaken: {
    type: String,
    enum: ['none', 'warning', 'temporary_ban', 'permanent_ban', 'profile_removal'],
  },
  
  // Metadata
  metadata: {
    type: mongoose.Schema.Types.Mixed,
  },
  
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

// Indexes for performance
reportSchema.index({ reportedUserId: 1, status: 1 });
reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ createdAt: -1 });

// Prevent duplicate reports from same user for same reported user
reportSchema.index(
  { reporterId: 1, reportedUserId: 1 },
  { 
    unique: true,
    partialFilterExpression: { status: { $in: ['pending', 'reviewed'] } }
  }
);

module.exports = mongoose.model('Report', reportSchema);