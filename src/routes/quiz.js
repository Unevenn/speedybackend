const express = require('express');
const QuizResponse = require('../models/QuizResponse');
const User = require('../models/User');
const { auth } = require('../middleware/auth');
const { validateInput } = require('../middleware/validation');
const { rateLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// Rate limiting for quiz endpoints
const quizLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 quiz submissions per window
});

// Input validation schemas
const submitQuizSchema = {
  quizVersion: { type: 'string', required: true },
  quizType: { 
    type: 'string', 
    enum: ['personality', 'compatibility', 'lifestyle', 'values'], 
    required: true 
  },
  answers: {
    type: 'array',
    required: true,
    minItems: 1,
    items: {
      type: 'object',
      properties: {
        questionId: { type: 'string', required: true },
        questionText: { type: 'string', required: true },
        answer: { type: 'string', required: true },
        answerText: { type: 'string', required: false },
        weight: { type: 'number', required: false },
        category: { type: 'string', required: false },
      },
    },
  },
  durationSeconds: { type: 'number', required: false },
  sessionId: { type: 'string', required: false },
  deviceInfo: {
    type: 'object',
    required: false,
    properties: {
      platform: { type: 'string' },
      version: { type: 'string' },
      model: { type: 'string' },
    },
  },
};

// @route   POST /api/quiz/submit
// @desc    Submit quiz response
// @access  Private
router.post('/submit', auth, quizLimiter, validateInput(submitQuizSchema), async (req, res) => {
  try {
    const {
      quizVersion,
      quizType,
      answers,
      durationSeconds,
      sessionId,
      deviceInfo,
    } = req.body;

    // Check if user already has a recent response for this quiz type
    const existingResponse = await QuizResponse.findLatestForUser(req.user.id, quizType);
    
    let isRetake = false;
    let previousResponseId = null;
    
    if (existingResponse) {
      // Allow retake only after 24 hours for personality quiz
      if (quizType === 'personality') {
        const hoursSinceLastQuiz = (Date.now() - existingResponse.completedAt) / (1000 * 60 * 60);
        if (hoursSinceLastQuiz < 24) {
          return res.status(400).json({
            success: false,
            message: 'You can retake the personality quiz only once every 24 hours',
            data: { 
              nextAllowedTime: new Date(existingResponse.completedAt.getTime() + 24 * 60 * 60 * 1000),
              hoursRemaining: Math.ceil(24 - hoursSinceLastQuiz),
            },
          });
        }
      }
      
      isRetake = true;
      previousResponseId = existingResponse._id;
    }

    // Validate answers format and content
    if (!answers || answers.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Quiz answers are required',
      });
    }

    // Create quiz response
    const quizResponse = new QuizResponse({
      userId: req.user.id,
      quizVersion,
      quizType,
      answers: answers.map(answer => ({
        questionId: answer.questionId,
        questionText: answer.questionText,
        answer: answer.answer,
        answerText: answer.answerText || '',
        weight: answer.weight || 1,
        category: answer.category || 'general',
      })),
      durationSeconds: durationSeconds || 0,
      sessionId: sessionId || `session_${Date.now()}`,
      deviceInfo: deviceInfo || {},
      isRetake,
      previousResponseId,
      analytics: {
        submissionTime: new Date(),
        userAgent: req.get('User-Agent') || '',
        ipAddress: req.ip || '',
      },
    });

    await quizResponse.save();

    // Update user's profile with personality insights
    if (quizType === 'personality' && quizResponse.personalityProfile) {
      await User.findByIdAndUpdate(req.user.id, {
        $set: {
          'profile.personalityProfile': quizResponse.personalityProfile,
          'profile.quizCompleted': true,
          'profile.lastQuizDate': new Date(),
        },
      });
    }

    // Get personality insights
    const insights = await quizResponse.getPersonalityInsights();

    res.status(201).json({
      success: true,
      message: 'Quiz submitted successfully',
      data: {
        quizResponse: {
          id: quizResponse._id,
          quizType: quizResponse.quizType,
          score: quizResponse.score,
          personalityProfile: quizResponse.personalityProfile,
          completedAt: quizResponse.completedAt,
          isRetake: quizResponse.isRetake,
        },
        insights,
        recommendations: quizResponse.recommendations,
      },
    });
  } catch (error) {
    console.error('Submit quiz error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while submitting quiz',
    });
  }
});

// @route   GET /api/quiz/responses
// @desc    Get user's quiz responses
// @access  Private
router.get('/responses', auth, async (req, res) => {
  try {
    const { quizType, limit = 10, page = 1 } = req.query;

    // Build filter
    const filter = { userId: req.user.id, isValid: true };
    if (quizType) {
      filter.quizType = quizType;
    }

    const responses = await QuizResponse.find(filter)
      .select('-answers -analytics -deviceInfo') // Exclude detailed data
      .sort({ completedAt: -1 })
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    const total = await QuizResponse.countDocuments(filter);

    res.json({
      success: true,
      data: {
        responses,
        total,
        page: parseInt(page),
        limit: parseInt(limit),
      },
    });
  } catch (error) {
    console.error('Get quiz responses error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching quiz responses',
    });
  }
});

// @route   GET /api/quiz/responses/:id
// @desc    Get specific quiz response details
// @access  Private
router.get('/responses/:id', auth, async (req, res) => {
  try {
    const response = await QuizResponse.findById(req.params.id);

    if (!response) {
      return res.status(404).json({
        success: false,
        message: 'Quiz response not found',
      });
    }

    // Verify ownership
    if (response.userId.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    // Get insights
    const insights = await response.getPersonalityInsights();

    res.json({
      success: true,
      data: {
        response,
        insights,
      },
    });
  } catch (error) {
    console.error('Get quiz response details error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching quiz response details',
    });
  }
});

// @route   GET /api/quiz/compatibility/:userId
// @desc    Calculate compatibility with another user
// @access  Private
router.get('/compatibility/:userId', auth, async (req, res) => {
  try {
    const targetUserId = req.params.userId;

    if (targetUserId === req.user.id) {
      return res.status(400).json({
        success: false,
        message: 'Cannot calculate compatibility with yourself',
      });
    }

    // Get latest personality quiz responses for both users
    const [userResponse, targetResponse] = await Promise.all([
      QuizResponse.findLatestForUser(req.user.id, 'personality'),
      QuizResponse.findLatestForUser(targetUserId, 'personality'),
    ]);

    if (!userResponse) {
      return res.status(400).json({
        success: false,
        message: 'You need to complete the personality quiz first',
      });
    }

    if (!targetResponse) {
      return res.status(400).json({
        success: false,
        message: 'Target user has not completed the personality quiz',
      });
    }

    // Calculate compatibility
    const compatibility = await userResponse.calculateCompatibility(targetResponse);

    // Get target user basic info
    const targetUser = await User.findById(targetUserId)
      .select('name profileImages age location.city');

    res.json({
      success: true,
      data: {
        compatibility,
        targetUser,
        calculatedAt: new Date(),
      },
    });
  } catch (error) {
    console.error('Calculate compatibility error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while calculating compatibility',
    });
  }
});

// @route   GET /api/quiz/similar-users
// @desc    Find users with similar personality
// @access  Private
router.get('/similar-users', auth, async (req, res) => {
  try {
    const { limit = 10, minCompatibility = 70 } = req.query;

    // Get user's latest personality response
    const userResponse = await QuizResponse.findLatestForUser(req.user.id, 'personality');

    if (!userResponse) {
      return res.status(400).json({
        success: false,
        message: 'You need to complete the personality quiz first',
      });
    }

    // Find similar users
    const similarUsers = await QuizResponse.findSimilarPersonalities(
      userResponse.personalityProfile,
      {
        excludeUserId: req.user.id,
        limit: parseInt(limit),
        minCompatibility: parseFloat(minCompatibility),
      }
    );

    // Get user details
    const userIds = similarUsers.map(item => item.userId);
    const users = await User.find({ _id: { $in: userIds } })
      .select('name profileImages age location.city profile.interests');

    // Combine user data with compatibility scores
    const result = similarUsers.map(item => {
      const user = users.find(u => u._id.toString() === item.userId.toString());
      return {
        user,
        compatibility: item.compatibility,
        commonTraits: item.commonTraits,
      };
    });

    res.json({
      success: true,
      data: {
        similarUsers: result,
        total: result.length,
      },
    });
  } catch (error) {
    console.error('Find similar users error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while finding similar users',
    });
  }
});

// @route   GET /api/quiz/personality-stats
// @desc    Get personality statistics
// @access  Private
router.get('/personality-stats', auth, async (req, res) => {
  try {
    const stats = await QuizResponse.getPersonalityStats();

    res.json({
      success: true,
      data: { stats },
    });
  } catch (error) {
    console.error('Get personality stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching personality statistics',
    });
  }
});

// @route   DELETE /api/quiz/responses/:id
// @desc    Delete a quiz response
// @access  Private
router.delete('/responses/:id', auth, async (req, res) => {
  try {
    const response = await QuizResponse.findById(req.params.id);

    if (!response) {
      return res.status(404).json({
        success: false,
        message: 'Quiz response not found',
      });
    }

    // Verify ownership
    if (response.userId.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied',
      });
    }

    await QuizResponse.findByIdAndDelete(req.params.id);

    // If this was the latest personality quiz, update user profile
    if (response.quizType === 'personality') {
      const latestResponse = await QuizResponse.findLatestForUser(req.user.id, 'personality');
      
      if (!latestResponse) {
        await User.findByIdAndUpdate(req.user.id, {
          $unset: {
            'profile.personalityProfile': '',
            'profile.quizCompleted': '',
            'profile.lastQuizDate': '',
          },
        });
      } else {
        await User.findByIdAndUpdate(req.user.id, {
          $set: {
            'profile.personalityProfile': latestResponse.personalityProfile,
            'profile.lastQuizDate': latestResponse.completedAt,
          },
        });
      }
    }

    res.json({
      success: true,
      message: 'Quiz response deleted successfully',
    });
  } catch (error) {
    console.error('Delete quiz response error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while deleting quiz response',
    });
  }
});

// @route   GET /api/quiz/questions/:quizType
// @desc    Get quiz questions for a specific type
// @access  Private
router.get('/questions/:quizType', auth, async (req, res) => {
  try {
    const { quizType } = req.params;
    const { version = 'latest' } = req.query;

    // This would typically come from a questions database or configuration
    // For now, return a sample structure
    const quizQuestions = {
      personality: {
        version: '1.0',
        questions: [
          {
            id: 'p1',
            text: 'I see myself as someone who is talkative',
            category: 'extraversion',
            type: 'likert',
            options: [
              { value: '1', text: 'Disagree strongly' },
              { value: '2', text: 'Disagree a little' },
              { value: '3', text: 'Neither agree nor disagree' },
              { value: '4', text: 'Agree a little' },
              { value: '5', text: 'Agree strongly' },
            ],
          },
          {
            id: 'p2',
            text: 'I see myself as someone who tends to find fault with others',
            category: 'agreeableness',
            type: 'likert',
            reverse: true,
            options: [
              { value: '1', text: 'Disagree strongly' },
              { value: '2', text: 'Disagree a little' },
              { value: '3', text: 'Neither agree nor disagree' },
              { value: '4', text: 'Agree a little' },
              { value: '5', text: 'Agree strongly' },
            ],
          },
          // Add more questions...
        ],
      },
      compatibility: {
        version: '1.0',
        questions: [
          {
            id: 'c1',
            text: 'What is most important to you in a relationship?',
            category: 'values',
            type: 'multiple_choice',
            options: [
              { value: 'trust', text: 'Trust and honesty' },
              { value: 'communication', text: 'Open communication' },
              { value: 'shared_interests', text: 'Shared interests and hobbies' },
              { value: 'physical_attraction', text: 'Physical attraction' },
              { value: 'emotional_support', text: 'Emotional support' },
            ],
          },
          // Add more questions...
        ],
      },
    };

    const questions = quizQuestions[quizType];
    
    if (!questions) {
      return res.status(404).json({
        success: false,
        message: 'Quiz type not found',
      });
    }

    res.json({
      success: true,
      data: { questions },
    });
  } catch (error) {
    console.error('Get quiz questions error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching quiz questions',
    });
  }
});

module.exports = router;