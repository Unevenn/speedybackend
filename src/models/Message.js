const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
  // Match reference
  matchId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Match',
    required: true,
  },
  
  // Message participants
  senderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  receiverId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  
  // Message content
  content: {
    type: String,
    required: true,
    maxlength: 3000,
    trim: true,
  },
  
  // Message type
  messageType: {
    type: String,
    default: 'text',
  },
  
  // Message status
  isRead: {
    type: Boolean,
    default: false,
  },
  readAt: {
    type: Date,
  },
  
  // Message delivery
  isDelivered: {
    type: Boolean,
    default: false,
  },
  deliveredAt: {
    type: Date,
  },
  
  // Message deletion
  isDeleted: {
    type: Boolean,
    default: false,
  },
  deletedAt: {
    type: Date,
  },
  deletedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  
  // Media attachments
  attachments: [{
    type: {
      type: String,
      enum: ['image', 'video', 'audio', 'file'],
    },
    url: {
      type: String,
      required: true,
    },
    filename: String,
    size: Number, // in bytes
    mimeType: String,
    thumbnail: String, // for videos/images
  }],
  
  // Location data (for location messages)
  location: {
    type: {
      type: String,
      enum: ['Point'],
    },
    coordinates: [Number], // [longitude, latitude]
    address: String,
  },
  
  // Message reactions
  reactions: [{
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    emoji: {
      type: String,
      required: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  }],
  
  // Reply to another message
  replyTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Message',
  },
  
  
  // Message metadata
  metadata: {
    type: mongoose.Schema.Types.Mixed,
  },
  
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

// Indexes for performance
messageSchema.index({ matchId: 1, createdAt: -1 });
messageSchema.index({ senderId: 1, createdAt: -1 });
messageSchema.index({ receiverId: 1, isRead: 1 });
messageSchema.index({ isDeleted: 1 });
messageSchema.index({ createdAt: -1 });
messageSchema.index({ 'metadata.isAiMessage': 1 });
messageSchema.index({ 'metadata.isScenarioMessage': 1 });
messageSchema.index({ matchId: 1, 'metadata.isAiMessage': 1 });
messageSchema.index({ matchId: 1, 'metadata.isScenarioMessage': 1 });
messageSchema.index({ 'metadata.isAiMessage': 1, matchId: 1 });
messageSchema.index({ 'metadata.isScenarioMessage': 1, matchId: 1 });
messageSchema.index({ 'metadata.context': 1, matchId: 1 });
messageSchema.index({ matchId: 1, 'metadata.context': 1 });
messageSchema.index({ 'metadata.context': 1, isDeleted: 1, matchId: 1 });

// Virtual for formatted time
messageSchema.virtual('formattedTime').get(function() {
  const now = new Date();
  const diff = now - this.createdAt;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (hours < 24) return `${hours}h`;
  if (days < 7) return `${days}d`;
  
  return this.createdAt.toLocaleDateString();
});

// Pre-save middleware
messageSchema.pre('save', function(next) {
  // Set delivered status if not set
  if (!this.isDelivered) {
    this.isDelivered = true;
    this.deliveredAt = new Date();
  }
  
  next();
});

// Post-save middleware to update match's last message
messageSchema.post('save', async function(doc) {
  try {
    const Match = mongoose.model('Match');
    await Match.findByIdAndUpdate(doc.matchId, {
      'lastMessage.content': doc.content,
      'lastMessage.senderId': doc.senderId,
      'lastMessage.sentAt': doc.createdAt,
    });
    
    // Increment unread count for receiver
    const match = await Match.findById(doc.matchId);
    if (match) {
      await match.incrementUnreadCountForOtherUser(doc.senderId);
    }
  } catch (error) {
    console.error('Error updating match last message:', error);
  }
});

// Instance method to mark as read
messageSchema.methods.markAsRead = function(userId) {
  if (this.receiverId.toString() === userId.toString() && !this.isRead) {
    this.isRead = true;
    this.readAt = new Date();
    return this.save({ validateBeforeSave: false });
  }
  return Promise.resolve(this);
};

// Instance method to add reaction
messageSchema.methods.addReaction = function(userId, emoji) {
  // Remove existing reaction from this user
  this.reactions = this.reactions.filter(
    reaction => reaction.userId.toString() !== userId.toString()
  );
  
  // Add new reaction
  this.reactions.push({
    userId: userId,
    emoji: emoji,
    createdAt: new Date(),
  });
  
  return this.save({ validateBeforeSave: false });
};

// Instance method to remove reaction
messageSchema.methods.removeReaction = function(userId) {
  this.reactions = this.reactions.filter(
    reaction => reaction.userId.toString() !== userId.toString()
  );
  
  return this.save({ validateBeforeSave: false });
};

// Instance method to soft delete
messageSchema.methods.softDelete = function(userId) {
  this.isDeleted = true;
  this.deletedAt = new Date();
  this.deletedBy = userId;
  return this.save({ validateBeforeSave: false });
};

// Static method to find messages for match
messageSchema.statics.findMessagesForMatch = function(matchId, options = {}) {
  const {
    limit = 50,
    page = 1,
    includeDeleted = false,
  } = options;
  
  const skip = (page - 1) * limit;
  const query = { matchId };
  
  if (!includeDeleted) {
    query.isDeleted = false;
  }
  
  return this.find(query)
    .populate('senderId', 'name profileImage')
    .populate('receiverId', 'name profileImage')
    .populate('replyTo', 'content senderId createdAt')
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit);
};

// Static method to mark all messages as read for a user in a match
messageSchema.statics.markAllAsReadForUser = function(matchId, userId) {
  return this.updateMany(
    {
      matchId: matchId,
      receiverId: userId,
      isRead: false,
    },
    {
      $set: {
        isRead: true,
        readAt: new Date(),
      },
    }
  );
};

// Static method to get unread count for user in match
messageSchema.statics.getUnreadCountForUserInMatch = function(matchId, userId) {
  return this.countDocuments({
    matchId: matchId,
    receiverId: userId,
    isRead: false,
    isDeleted: false,
  });
};

// Static method to get total unread count for user
messageSchema.statics.getTotalUnreadCountForUser = function(userId) {
  return this.countDocuments({
    receiverId: userId,
    isRead: false,
    isDeleted: false,
  });
};

// Static method to delete old messages (cleanup)
messageSchema.statics.deleteOldMessages = function(daysOld = 30) {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - daysOld);
  
  return this.deleteMany({
    createdAt: { $lt: cutoffDate },
    isDeleted: true,
  });
};

// Static method to find recent messages for user
messageSchema.statics.findRecentMessagesForUser = function(userId, limit = 10) {
  return this.find({
    $or: [
      { senderId: userId },
      { receiverId: userId },
    ],
    isDeleted: false,
  })
  .populate('senderId', 'name profileImage')
  .populate('receiverId', 'name profileImage')
  .populate('matchId', 'senderId receiverId')
  .sort({ createdAt: -1 })
  .limit(limit);
};

module.exports = mongoose.model('Message', messageSchema);
