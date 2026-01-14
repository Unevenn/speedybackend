const mongoose = require('mongoose');

const matchSchema = new mongoose.Schema({
  // Users involved in the match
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
  
  // Match status
  status: {
    type: String,
    enum: ['pending', 'matched', 'expired', 'blocked', 'rejected'],
    default: 'pending',
  },
  
  // Match details
  isMatched: {
    type: Boolean,
    default: false,
  },
  matchedAt: {
    type: Date,
  },
  
  // Chat information
  chatLifetime: {
    type: Date,
  },
  chatStartedAt: {
    type: Date,
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  
  // Last message info for quick access
  lastMessage: {
    content: {
      type: String,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    sentAt: {
      type: Date,
    },
  },
  lastMessageAt: {
    type: Date,
  },
  
  // Unread message counts
  unreadCount: {
    sender: {
      type: Number,
      default: 0,
    },
    receiver: {
      type: Number,
      default: 0,
    },
  },
  
  // Boost information
  boostedBy: [{
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    boostedAt: {
      type: Date,
      default: Date.now,
    },
    extraTime: {
      type: Number, // in hours
      default: 24,
    },
  }],
  
  // Match metadata
  matchScore: {
    type: Number,
    min: 0,
    max: 100,
  },
  commonInterests: [String],
  distance: {
    type: Number, // in meters
  },
  
  // Interaction tracking
  interactions: {
    sender: {
      liked: {
        type: Boolean,
        default: false,
      },
      passed: {
        type: Boolean,
        default: false,
      },
      superLiked: {
        type: Boolean,
        default: false,
      },
      likedAt: Date,
      passedAt: Date,
    },
    receiver: {
      liked: {
        type: Boolean,
        default: false,
      },
      passed: {
        type: Boolean,
        default: false,
      },
      superLiked: {
        type: Boolean,
        default: false,
      },
      likedAt: Date,
      passedAt: Date,
    },
  },
  
  // Block information - supports blocking from both sides
  blocks: [{
    blockedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    blockedUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    blockedAt: {
      type: Date,
      default: Date.now,
    },
  }],
  
  // AI Prompt for this match
  promptId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Prompt',
    default: null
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
matchSchema.index({ senderId: 1, receiverId: 1 }, { unique: true });
matchSchema.index({ senderId: 1, status: 1 });
matchSchema.index({ receiverId: 1, status: 1 });
matchSchema.index({ isMatched: 1, isActive: 1 });
matchSchema.index({ chatLifetime: 1 });
matchSchema.index({ createdAt: -1 });
matchSchema.index({ matchedAt: -1 });
matchSchema.index({ 'lastMessage.sentAt': -1 });

// Virtual for checking if chat is expired
matchSchema.virtual('isChatExpired').get(function() {
  if (!this.chatLifetime) return false;
  return new Date() > this.chatLifetime;
});

// Virtual for remaining chat time
matchSchema.virtual('remainingChatTime').get(function() {
  if (!this.chatLifetime) return null;
  const remaining = this.chatLifetime.getTime() - Date.now();
  return remaining > 0 ? remaining : 0;
});

// Virtual for chat expiration date (alias for chatLifetime)
matchSchema.virtual('chatExpiresAt').get(function() {
  return this.chatLifetime;
});

// Pre-save middleware to set match status
matchSchema.pre('save', function(next) {
  // If both users liked each other, it's a match
  if (this.interactions.sender.liked && this.interactions.receiver.liked && !this.isMatched) {
    this.isMatched = true;
    this.status = 'matched';
    this.matchedAt = new Date();
    
    // Set chat lifetime (24 hours from match)
    const chatDuration = parseInt(process.env.CHAT_LIFETIME_HOURS) || 24;
    this.chatLifetime = new Date(Date.now() + (chatDuration * 60 * 60 * 1000));
    this.chatStartedAt = new Date();
  }
  
  // // Check if chat is expired
  // if (this.chatLifetime && new Date() > this.chatLifetime && this.status === 'matched') {
  //   this.status = 'expired';
  //   this.isActive = false;
  // }
  
  next();
});

// Instance method to get the other user ID
matchSchema.methods.getOtherUserId = function(currentUserId) {
  return this.senderId.toString() === currentUserId.toString() 
    ? this.receiverId 
    : this.senderId;
};

// Instance method to get unread count for user
matchSchema.methods.getUnreadCountForUser = function(userId) {
  return this.senderId.toString() === userId.toString() 
    ? this.unreadCount.sender 
    : this.unreadCount.receiver;
};

// Instance method to update unread count
matchSchema.methods.updateUnreadCount = function(userId, count) {
  if (this.senderId.toString() === userId.toString()) {
    this.unreadCount.sender = count;
  } else {
    this.unreadCount.receiver = count;
  }
  return this.save({ validateBeforeSave: false });
};

// Instance method to reset unread count for user
matchSchema.methods.resetUnreadCountForUser = function(userId) {
  if (this.senderId.toString() === userId.toString()) {
    this.unreadCount.sender = 0;
  } else {
    this.unreadCount.receiver = 0;
  }
  return this.save({ validateBeforeSave: false });
};

// Instance method to increment unread count for the other user
matchSchema.methods.incrementUnreadCountForOtherUser = function(senderId) {
  if (this.senderId.toString() === senderId.toString()) {
    this.unreadCount.receiver += 1;
  } else {
    this.unreadCount.sender += 1;
  }
  return this.save({ validateBeforeSave: false });
};

// Instance method to update last message
matchSchema.methods.updateLastMessage = function(content, senderId) {
  this.lastMessage = {
    content: content.substring(0, 100), // Limit to 100 characters
    senderId: senderId,
    sentAt: new Date(),
  };
  return this.save({ validateBeforeSave: false });
};

// Instance method to apply boost
matchSchema.methods.applyBoost = function(userId, extraHours = 24) {
  this.boostedBy.push({
    userId: userId,
    boostedAt: new Date(),
    extraTime: extraHours,
  });
  
  // Extend chat lifetime
  if (this.chatLifetime) {
    this.chatLifetime = new Date(this.chatLifetime.getTime() + (extraHours * 60 * 60 * 1000));
  } else {
    // If no chat lifetime, set it to now + extra hours
    this.chatLifetime = new Date(Date.now() + (extraHours * 60 * 60 * 1000));
  }
  
  return this.save({ validateBeforeSave: false });
};

// Static method to find matches for user
matchSchema.statics.findMatchesForUser = function(userId, options = {}) {
  const {
    status = 'matched',
    isActive = true,
    limit = 20,
    page = 1,
  } = options;
  
  const skip = (page - 1) * limit;
  
  return this.find({
    $or: [
      { senderId: userId },
      { receiverId: userId },
    ],
    status: status,
    isActive: isActive,
    // Filter out blocked matches
    $and: [
      {
        $or: [
          { blocks: { $exists: false } },
          { blocks: { $size: 0 } },
          {
            blocks: {
              $not: {
                $elemMatch: {
                  $or: [
                    { blockedBy: userId },
                    { blockedUser: userId }
                  ]
                }
              }
            }
          }
        ]
      }
    ]
  })
  .populate('senderId', 'name profileImage age city highestLevel')
  .populate('receiverId', 'name profileImage age city highestLevel')
  .sort({ 'lastMessage.sentAt': -1, updatedAt: -1 })
  .skip(skip)
  .limit(limit);
};

// Static method to find pending matches (likes) for user
matchSchema.statics.findPendingMatchesForUser = function(userId) {
  return this.find({
    receiverId: userId,
    status: 'pending',
    'interactions.sender.liked': true,
    'interactions.receiver.liked': false,
    // Filter out blocked matches
    $or: [
      { blocks: { $exists: false } },
      { blocks: { $size: 0 } },
      {
        blocks: {
          $not: {
            $elemMatch: {
              $or: [
                { blockedBy: userId },
                { blockedUser: userId }
              ]
            }
          }
        }
      }
    ]
  })
  .populate('senderId', 'name profileImage age city interests highestLevel')
  .sort({ createdAt: -1 });
};

// Static method to check if match exists between users
matchSchema.statics.findMatchBetweenUsers = function(userId1, userId2) {
  return this.findOne({
    $or: [
      { senderId: userId1, receiverId: userId2 },
      { senderId: userId2, receiverId: userId1 },
    ],
  });
};



module.exports = mongoose.model('Match', matchSchema);
