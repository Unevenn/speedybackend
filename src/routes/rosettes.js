const express = require('express');
const router = express.Router();
const { getLevelDefinitions } = require('../utils/levelSystem');
const { asyncMiddleware } = require('../utils/asyncHandler');
const { auth } = require('../middleware/auth');

// @route   GET /api/rosettes/me
// @desc    Get current user's level info (rosettes are now static in app)
// @access  Private
router.get('/me', auth, asyncMiddleware(async (req, res) => {
  const user = req.user;
  const totalSpentCoin = user.totalSpentCoin || 0;
  const currentLevel = user.highestLevel || 0;

  // Calculate next level
  const levelDefs = getLevelDefinitions();
  const nextLevelDef = levelDefs.find(def => def.threshold > totalSpentCoin);
  
  let nextLevel = null;
  if (nextLevelDef) {
    nextLevel = {
      level: nextLevelDef.level,
      threshold: nextLevelDef.threshold,
      remaining: nextLevelDef.threshold - totalSpentCoin
    };
  }

  res.json({
    success: true,
    data: {
      totalSpentCoin,
      currentLevel,
      nextLevel,
      levelDefinitions: levelDefs
    }
  });
}));

// @route   GET /api/rosettes/levels
// @desc    Get level definitions
// @access  Public
router.get('/levels', asyncMiddleware(async (req, res) => {
  res.json({
    success: true,
    data: {
      levelDefinitions: getLevelDefinitions()
    }
  });
}));

module.exports = router;
