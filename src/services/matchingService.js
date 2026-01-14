const geolib = require('geolib');
const User = require('../models/User');
const QuizResponse = require('../models/QuizResponse');

class MatchingService {
  constructor() {
    this.personalityWeights = {
      openness: 0.15,
      conscientiousness: 0.20,
      extraversion: 0.25,
      agreeableness: 0.20,
      neuroticism: 0.20,
    };

    this.compatibilityFactors = {
      age: 0.15,
      distance: 0.25,
      interests: 0.20,
      personality: 0.30,
      activity: 0.10,
    };
  }

  // Calculate distance between two coordinates
  calculateDistance(coord1, coord2) {
    if (!coord1 || !coord2 || !coord1.coordinates || !coord2.coordinates) {
      return null;
    }

    try {
      const distance = geolib.getDistance(
        { latitude: coord1.coordinates[1], longitude: coord1.coordinates[0] },
        { latitude: coord2.coordinates[1], longitude: coord2.coordinates[0] }
      );
      return Math.round(distance / 1000); // Convert to kilometers
    } catch (error) {
      console.error('Error calculating distance:', error);
      return null;
    }
  }

  // Calculate age from birth date
  calculateAge(birthDate) {
    const today = new Date();
    const birth = new Date(birthDate);
    let age = today.getFullYear() - birth.getFullYear();
    const monthDiff = today.getMonth() - birth.getMonth();
    
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
      age--;
    }
    
    return age;
  }

  // Calculate common interests percentage
  calculateInterestsCompatibility(interests1, interests2) {
    if (!interests1 || !interests2 || interests1.length === 0 || interests2.length === 0) {
      return 0;
    }

    const set1 = new Set(interests1.map(i => i.toLowerCase()));
    const set2 = new Set(interests2.map(i => i.toLowerCase()));
    const intersection = new Set([...set1].filter(x => set2.has(x)));
    const union = new Set([...set1, ...set2]);

    return (intersection.size / union.size) * 100;
  }

  // Calculate personality compatibility using Big Five model
  calculatePersonalityCompatibility(personality1, personality2) {
    if (!personality1 || !personality2) {
      return 50; // Default neutral compatibility
    }

    let totalCompatibility = 0;
    let factorCount = 0;

    Object.keys(this.personalityWeights).forEach(trait => {
      if (personality1[trait] !== undefined && personality2[trait] !== undefined) {
        const diff = Math.abs(personality1[trait] - personality2[trait]);
        const compatibility = Math.max(0, 100 - (diff * 2)); // Convert difference to compatibility score
        totalCompatibility += compatibility * this.personalityWeights[trait];
        factorCount++;
      }
    });

    return factorCount > 0 ? totalCompatibility / factorCount * 100 : 50;
  }

  // Calculate overall compatibility score
  async calculateCompatibilityScore(user1, user2) {
    try {
      const scores = {};
      let totalScore = 0;
      let factorCount = 0;

      // Age compatibility
      const age1 = this.calculateAge(user1.birthDate);
      const age2 = this.calculateAge(user2.birthDate);
      const ageDiff = Math.abs(age1 - age2);
      scores.age = Math.max(0, 100 - (ageDiff * 5)); // Decrease by 5 points per year difference
      totalScore += scores.age * this.compatibilityFactors.age;
      factorCount++;

      // Distance compatibility
      if (user1.location && user2.location) {
        const distance = this.calculateDistance(user1.location, user2.location);
        if (distance !== null) {
          scores.distance = Math.max(0, 100 - (distance * 2)); // Decrease by 2 points per km
          totalScore += scores.distance * this.compatibilityFactors.distance;
          factorCount++;
        }
      }

      // Interests compatibility
      scores.interests = this.calculateInterestsCompatibility(user1.interests, user2.interests);
      totalScore += scores.interests * this.compatibilityFactors.interests;
      factorCount++;

      // Personality compatibility
      const quiz1 = await QuizResponse.findOne({ 
        user: user1._id, 
        quizType: 'personality' 
      }).sort({ createdAt: -1 });
      
      const quiz2 = await QuizResponse.findOne({ 
        user: user2._id, 
        quizType: 'personality' 
      }).sort({ createdAt: -1 });

      if (quiz1 && quiz2) {
        scores.personality = this.calculatePersonalityCompatibility(
          quiz1.insights?.personality,
          quiz2.insights?.personality
        );
        totalScore += scores.personality * this.compatibilityFactors.personality;
        factorCount++;
      }

      // Activity compatibility (based on last active time)
      const now = new Date();
      const lastActive1 = new Date(user1.lastSeen);
      const lastActive2 = new Date(user2.lastSeen);
      const daysSinceActive1 = (now - lastActive1) / (1000 * 60 * 60 * 24);
      const daysSinceActive2 = (now - lastActive2) / (1000 * 60 * 60 * 24);
      const avgDaysSinceActive = (daysSinceActive1 + daysSinceActive2) / 2;
      scores.activity = Math.max(0, 100 - (avgDaysSinceActive * 10));
      totalScore += scores.activity * this.compatibilityFactors.activity;
      factorCount++;

      const overallScore = factorCount > 0 ? totalScore / factorCount : 0;

      return {
        overall: Math.round(overallScore),
        breakdown: scores,
        factors: {
          age: { user1: age1, user2: age2, difference: ageDiff },
          distance: user1.location && user2.location ? this.calculateDistance(user1.location, user2.location) : null,
          commonInterests: this.getCommonInterests(user1.interests, user2.interests),
          personalityMatch: quiz1 && quiz2,
        },
      };
    } catch (error) {
      console.error('Error calculating compatibility score:', error);
      return { overall: 0, breakdown: {}, factors: {} };
    }
  }

  // Get common interests between two users
  getCommonInterests(interests1, interests2) {
    if (!interests1 || !interests2) return [];
    
    const set1 = new Set(interests1.map(i => i.toLowerCase()));
    const set2 = new Set(interests2.map(i => i.toLowerCase()));
    
    return interests1.filter(interest => set2.has(interest.toLowerCase()));
  }

  // Find potential matches for a user
  async findPotentialMatches(userId, options = {}) {
    try {
      const {
        limit = 20,
        offset = 0,
        minCompatibility = 30,
        maxDistance = 50,
        ageRange = null,
        includeCompatibilityScore = true,
      } = options;

      const user = await User.findById(userId).populate('preferences');
      if (!user) {
        throw new Error('User not found');
      }

      // Build match criteria
      const matchCriteria = {
        _id: { $ne: userId },
        isActive: true,
        isVerified: true,
        profileComplete: true,
      };

      // Gender preferences
      if (user.preferences?.interestedIn && user.preferences.interestedIn.length > 0) {
        matchCriteria.gender = { $in: user.preferences.interestedIn };
      }

      // Age preferences
      const userAgeRange = ageRange || user.preferences?.ageRange;
      if (userAgeRange) {
        const today = new Date();
        const maxBirthDate = new Date(today.getFullYear() - userAgeRange.min, today.getMonth(), today.getDate());
        const minBirthDate = new Date(today.getFullYear() - userAgeRange.max, today.getMonth(), today.getDate());
        
        matchCriteria.birthDate = {
          $gte: minBirthDate,
          $lte: maxBirthDate,
        };
      }

      // Location-based filtering
      if (user.location && user.location.coordinates) {
        const userMaxDistance = user.preferences?.maxDistance || maxDistance;
        matchCriteria.location = {
          $near: {
            $geometry: user.location,
            $maxDistance: userMaxDistance * 1000, // Convert km to meters
          },
        };
      }

      // Exclude users who have already been liked/passed
      const Match = require('../models/Match');
      const existingInteractions = await Match.find({
        $or: [
          { user1: userId },
          { user2: userId },
        ],
      }).distinct('user1 user2');

      const excludedUsers = existingInteractions.filter(id => id.toString() !== userId.toString());
      if (excludedUsers.length > 0) {
        matchCriteria._id.$nin = excludedUsers;
      }

      // Find potential matches
      let potentialMatches = await User.find(matchCriteria)
        .select('-password -email -phone -deviceTokens')
        .sort({ lastSeen: -1 })
        .skip(offset)
        .limit(limit * 2); // Get more to filter by compatibility

      // Calculate compatibility scores if requested
      if (includeCompatibilityScore) {
        const matchesWithScores = await Promise.all(
          potentialMatches.map(async (match) => {
            const compatibility = await this.calculateCompatibilityScore(user, match);
            return {
              ...match.toObject(),
              compatibility,
              distance: user.location && match.location 
                ? this.calculateDistance(user.location, match.location)
                : null,
            };
          })
        );

        // Filter by minimum compatibility and sort
        potentialMatches = matchesWithScores
          .filter(match => match.compatibility.overall >= minCompatibility)
          .sort((a, b) => b.compatibility.overall - a.compatibility.overall)
          .slice(0, limit);
      }

      return potentialMatches;
    } catch (error) {
      console.error('Error finding potential matches:', error);
      throw error;
    }
  }

  // Find users with similar personalities
  async findSimilarPersonalities(userId, limit = 10) {
    try {
      const userQuiz = await QuizResponse.findOne({
        user: userId,
        quizType: 'personality',
      }).sort({ createdAt: -1 });

      if (!userQuiz || !userQuiz.insights?.personality) {
        return [];
      }

      const userPersonality = userQuiz.insights.personality;
      
      // Find other users with personality quiz responses
      const otherQuizzes = await QuizResponse.find({
        user: { $ne: userId },
        quizType: 'personality',
        'insights.personality': { $exists: true },
      }).populate('user', '-password -email -phone -deviceTokens');

      // Calculate personality similarities
      const similarities = otherQuizzes.map(quiz => {
        const compatibility = this.calculatePersonalityCompatibility(
          userPersonality,
          quiz.insights.personality
        );
        
        return {
          user: quiz.user,
          compatibility,
          personalityMatch: quiz.insights.personality,
        };
      });

      // Sort by compatibility and return top matches
      return similarities
        .filter(sim => sim.user && sim.user.isActive)
        .sort((a, b) => b.compatibility - a.compatibility)
        .slice(0, limit);
    } catch (error) {
      console.error('Error finding similar personalities:', error);
      return [];
    }
  }

  // Get match recommendations based on user behavior
  async getRecommendations(userId, options = {}) {
    try {
      const {
        type = 'general', // 'general', 'personality', 'interests', 'nearby'
        limit = 10,
      } = options;

      const user = await User.findById(userId);
      if (!user) {
        throw new Error('User not found');
      }

      let recommendations = [];

      switch (type) {
        case 'personality':
          recommendations = await this.findSimilarPersonalities(userId, limit);
          break;
          
        case 'interests':
          recommendations = await this.findByInterests(userId, limit);
          break;
          
        case 'nearby':
          recommendations = await this.findNearbyUsers(userId, limit);
          break;
          
        default:
          recommendations = await this.findPotentialMatches(userId, { limit });
      }

      return recommendations;
    } catch (error) {
      console.error('Error getting recommendations:', error);
      throw error;
    }
  }

  // Find users by similar interests
  async findByInterests(userId, limit = 10) {
    try {
      const user = await User.findById(userId);
      if (!user || !user.interests || user.interests.length === 0) {
        return [];
      }

      const users = await User.find({
        _id: { $ne: userId },
        isActive: true,
        interests: { $in: user.interests },
      })
      .select('-password -email -phone -deviceTokens')
      .limit(limit * 2);

      // Calculate interest compatibility and sort
      const usersWithCompatibility = users.map(otherUser => ({
        ...otherUser.toObject(),
        interestCompatibility: this.calculateInterestsCompatibility(user.interests, otherUser.interests),
        commonInterests: this.getCommonInterests(user.interests, otherUser.interests),
      }));

      return usersWithCompatibility
        .sort((a, b) => b.interestCompatibility - a.interestCompatibility)
        .slice(0, limit);
    } catch (error) {
      console.error('Error finding users by interests:', error);
      return [];
    }
  }

  // Find nearby users
  async findNearbyUsers(userId, limit = 10, maxDistance = 10) {
    try {
      const user = await User.findById(userId);
      if (!user || !user.location || !user.location.coordinates) {
        return [];
      }

      const nearbyUsers = await User.find({
        _id: { $ne: userId },
        isActive: true,
        location: {
          $near: {
            $geometry: user.location,
            $maxDistance: maxDistance * 1000, // Convert km to meters
          },
        },
      })
      .select('-password -email -phone -deviceTokens')
      .limit(limit);

      // Add distance information
      return nearbyUsers.map(nearbyUser => ({
        ...nearbyUser.toObject(),
        distance: this.calculateDistance(user.location, nearbyUser.location),
      }));
    } catch (error) {
      console.error('Error finding nearby users:', error);
      return [];
    }
  }

  // Update user's matching preferences
  async updateMatchingPreferences(userId, preferences) {
    try {
      const user = await User.findByIdAndUpdate(
        userId,
        { preferences },
        { new: true, runValidators: true }
      );

      return user;
    } catch (error) {
      console.error('Error updating matching preferences:', error);
      throw error;
    }
  }
}

module.exports = MatchingService;