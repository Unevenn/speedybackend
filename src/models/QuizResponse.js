const mongoose = require('mongoose');

const quizResponseSchema = new mongoose.Schema({
  // User reference
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  
  // Quiz information
  quizVersion: {
    type: String,
    required: true,
    default: '1.0',
  },
  quizType: {
    type: String,
    enum: ['personality', 'compatibility', 'interests', 'lifestyle', 'values'],
    default: 'personality',
  },
  
  // Quiz answers
  answers: [{
    questionId: {
      type: String,
      required: true,
    },
    questionText: {
      type: String,
      required: true,
    },
    answer: {
      type: mongoose.Schema.Types.Mixed, // Can be string, number, array, etc.
      required: true,
    },
    answerText: {
      type: String, // Human readable answer
    },
    weight: {
      type: Number,
      default: 1,
    },
    category: {
      type: String, // Question category
    },
  }],
  
  // Personality profile results
  personalityProfile: {
    // Big Five personality traits
    openness: {
      type: Number,
      min: 0,
      max: 100,
    },
    conscientiousness: {
      type: Number,
      min: 0,
      max: 100,
    },
    extraversion: {
      type: Number,
      min: 0,
      max: 100,
    },
    agreeableness: {
      type: Number,
      min: 0,
      max: 100,
    },
    neuroticism: {
      type: Number,
      min: 0,
      max: 100,
    },
    
    // Custom personality dimensions
    adventurous: {
      type: Number,
      min: 0,
      max: 100,
    },
    romantic: {
      type: Number,
      min: 0,
      max: 100,
    },
    ambitious: {
      type: Number,
      min: 0,
      max: 100,
    },
    creative: {
      type: Number,
      min: 0,
      max: 100,
    },
    social: {
      type: Number,
      min: 0,
      max: 100,
    },
    
    // Lifestyle preferences
    lifestyle: {
      activityLevel: {
        type: String,
        enum: ['low', 'moderate', 'high', 'very_high'],
      },
      socialPreference: {
        type: String,
        enum: ['introvert', 'ambivert', 'extrovert'],
      },
      communicationStyle: {
        type: String,
        enum: ['direct', 'diplomatic', 'expressive', 'analytical'],
      },
      conflictResolution: {
        type: String,
        enum: ['avoidant', 'collaborative', 'competitive', 'accommodating'],
      },
    },
    
    // Values and priorities
    values: {
      family: {
        type: Number,
        min: 0,
        max: 100,
      },
      career: {
        type: Number,
        min: 0,
        max: 100,
      },
      adventure: {
        type: Number,
        min: 0,
        max: 100,
      },
      stability: {
        type: Number,
        min: 0,
        max: 100,
      },
      spirituality: {
        type: Number,
        min: 0,
        max: 100,
      },
      health: {
        type: Number,
        min: 0,
        max: 100,
      },
    },
    
    // Relationship preferences
    relationship: {
      commitmentLevel: {
        type: String,
        enum: ['casual', 'serious', 'marriage_minded', 'open'],
      },
      communicationFrequency: {
        type: String,
        enum: ['minimal', 'moderate', 'frequent', 'constant'],
      },
      affectionStyle: {
        type: String,
        enum: ['physical', 'verbal', 'acts_of_service', 'gifts', 'quality_time'],
      },
      independenceLevel: {
        type: String,
        enum: ['very_independent', 'somewhat_independent', 'interdependent', 'dependent'],
      },
    },
  },
  
  // Compatibility factors
  compatibilityFactors: {
    dealBreakers: [String], // Array of deal breakers
    mustHaves: [String], // Array of must-have qualities
    preferences: [{
      factor: String,
      importance: {
        type: Number,
        min: 1,
        max: 10,
      },
      preference: String,
    }],
  },
  
  // Quiz completion info
  completedAt: {
    type: Date,
    default: Date.now,
  },
  durationSeconds: {
    type: Number,
    required: true,
    min: 0,
  },
  
  // Quiz session info
  sessionId: {
    type: String,
  },
  deviceInfo: {
    platform: {
      type: String,
      enum: ['ios', 'android', 'web'],
    },
    version: String,
    userAgent: String,
  },
  
  // Quiz scoring
  score: {
    total: {
      type: Number,
      min: 0,
      max: 100,
    },
    categories: [{
      name: String,
      score: {
        type: Number,
        min: 0,
        max: 100,
      },
    }],
  },
  
  // Recommendations based on quiz
  recommendations: {
    profileTips: [String],
    matchingTips: [String],
    personalityInsights: [String],
  },
  
  // Quiz validity
  isValid: {
    type: Boolean,
    default: true,
  },
  invalidReason: {
    type: String,
  },
  
  // Retake information
  isRetake: {
    type: Boolean,
    default: false,
  },
  previousResponseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'QuizResponse',
  },
  
  // Analytics
  analytics: {
    timePerQuestion: [{
      questionId: String,
      timeSeconds: Number,
    }],
    changedAnswers: [{
      questionId: String,
      originalAnswer: mongoose.Schema.Types.Mixed,
      finalAnswer: mongoose.Schema.Types.Mixed,
      changeCount: Number,
    }],
    skipPatterns: [String],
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
quizResponseSchema.index({ userId: 1, createdAt: -1 });
quizResponseSchema.index({ quizType: 1, quizVersion: 1 });
quizResponseSchema.index({ completedAt: -1 });
quizResponseSchema.index({ isValid: 1 });
quizResponseSchema.index({ 'personalityProfile.openness': 1 });
quizResponseSchema.index({ 'personalityProfile.extraversion': 1 });

// Virtual for completion time in minutes
quizResponseSchema.virtual('completionTimeMinutes').get(function() {
  return Math.round(this.durationSeconds / 60);
});

// Virtual for personality summary
quizResponseSchema.virtual('personalitySummary').get(function() {
  if (!this.personalityProfile) return null;
  
  const traits = [];
  const profile = this.personalityProfile;
  
  if (profile.extraversion > 70) traits.push('Extroverted');
  else if (profile.extraversion < 30) traits.push('Introverted');
  
  if (profile.openness > 70) traits.push('Open-minded');
  if (profile.conscientiousness > 70) traits.push('Organized');
  if (profile.agreeableness > 70) traits.push('Agreeable');
  if (profile.adventurous > 70) traits.push('Adventurous');
  if (profile.romantic > 70) traits.push('Romantic');
  
  return traits.join(', ');
});

// Pre-save middleware
quizResponseSchema.pre('save', function(next) {
  // Calculate total score if not set
  if (!this.score.total && this.answers.length > 0) {
    const totalPoints = this.answers.reduce((sum, answer) => {
      return sum + (answer.weight || 1);
    }, 0);
    this.score.total = Math.min(100, (totalPoints / this.answers.length) * 10);
  }
  
  // Validate personality profile ranges
  if (this.personalityProfile) {
    const traits = ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism'];
    traits.forEach(trait => {
      if (this.personalityProfile[trait] !== undefined) {
        this.personalityProfile[trait] = Math.max(0, Math.min(100, this.personalityProfile[trait]));
      }
    });
  }
  
  next();
});

// Instance method to calculate compatibility with another user
quizResponseSchema.methods.calculateCompatibilityWith = function(otherResponse) {
  if (!this.personalityProfile || !otherResponse.personalityProfile) {
    return 0;
  }
  
  const traits = ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism'];
  let totalDifference = 0;
  let validTraits = 0;
  
  traits.forEach(trait => {
    if (this.personalityProfile[trait] !== undefined && otherResponse.personalityProfile[trait] !== undefined) {
      const difference = Math.abs(this.personalityProfile[trait] - otherResponse.personalityProfile[trait]);
      totalDifference += difference;
      validTraits++;
    }
  });
  
  if (validTraits === 0) return 0;
  
  const averageDifference = totalDifference / validTraits;
  const compatibility = Math.max(0, 100 - averageDifference);
  
  return Math.round(compatibility);
};

// Instance method to get personality insights
quizResponseSchema.methods.getPersonalityInsights = function() {
  if (!this.personalityProfile) return [];
  
  const insights = [];
  const profile = this.personalityProfile;
  
  if (profile.extraversion > 70) {
    insights.push("You're energized by social interactions and enjoy meeting new people.");
  } else if (profile.extraversion < 30) {
    insights.push("You prefer deeper, one-on-one connections and value meaningful conversations.");
  }
  
  if (profile.openness > 70) {
    insights.push("You're curious about new experiences and enjoy exploring different perspectives.");
  }
  
  if (profile.conscientiousness > 70) {
    insights.push("You're organized and reliable, which makes you a dependable partner.");
  }
  
  if (profile.agreeableness > 70) {
    insights.push("You're naturally empathetic and work well in collaborative relationships.");
  }
  
  if (profile.adventurous > 70) {
    insights.push("You love trying new things and would enjoy a partner who shares your sense of adventure.");
  }
  
  if (profile.romantic > 70) {
    insights.push("You value romance and emotional connection in relationships.");
  }
  
  return insights;
};

// Static method to find latest response for user
quizResponseSchema.statics.findLatestForUser = function(userId, quizType = null) {
  const query = { userId, isValid: true };
  if (quizType) {
    query.quizType = quizType;
  }
  
  return this.findOne(query).sort({ completedAt: -1 });
};

// Static method to find users with similar personality
quizResponseSchema.statics.findSimilarPersonalities = function(targetResponse, options = {}) {
  const {
    limit = 10,
    minCompatibility = 70,
    excludeUserIds = [],
  } = options;
  
  if (!targetResponse.personalityProfile) {
    return Promise.resolve([]);
  }
  
  const query = {
    userId: { $nin: excludeUserIds },
    isValid: true,
    personalityProfile: { $exists: true },
  };
  
  return this.find(query)
    .populate('userId', 'name profileImage age')
    .limit(limit * 2) // Get more to filter by compatibility
    .then(responses => {
      return responses
        .map(response => ({
          response,
          compatibility: targetResponse.calculateCompatibilityWith(response),
        }))
        .filter(item => item.compatibility >= minCompatibility)
        .sort((a, b) => b.compatibility - a.compatibility)
        .slice(0, limit)
        .map(item => item.response);
    });
};

// Static method to get personality statistics
quizResponseSchema.statics.getPersonalityStats = function() {
  return this.aggregate([
    { $match: { isValid: true, personalityProfile: { $exists: true } } },
    {
      $group: {
        _id: null,
        avgOpenness: { $avg: '$personalityProfile.openness' },
        avgConscientiousness: { $avg: '$personalityProfile.conscientiousness' },
        avgExtraversion: { $avg: '$personalityProfile.extraversion' },
        avgAgreeableness: { $avg: '$personalityProfile.agreeableness' },
        avgNeuroticism: { $avg: '$personalityProfile.neuroticism' },
        totalResponses: { $sum: 1 },
      },
    },
  ]);
};

// Static method to cleanup old invalid responses
quizResponseSchema.statics.cleanupInvalidResponses = function(daysOld = 30) {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - daysOld);
  
  return this.deleteMany({
    isValid: false,
    createdAt: { $lt: cutoffDate },
  });
};

module.exports = mongoose.model('QuizResponse', quizResponseSchema);