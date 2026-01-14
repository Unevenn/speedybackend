const express = require('express');
const { protectAdminRoute } = require('../../middleware/adminAuth');
const { validateInput } = require('../../middleware/validation');
const { asyncHandler } = require('../../utils/asyncHandler');
const {
  createPrompt,
  getAllPrompts,
  getPromptById,
  updatePrompt,
  deletePrompt,
  getPromptsByLocale,
  getRandomPrompt,
  getPromptStats,
  setAllowBlock
} = require('../../controllers/promptController');

const router = express.Router();

// Apply admin protection to all routes
router.use(protectAdminRoute);

// @route   GET /api/admin/prompts/statistics
// @desc    Get prompt statistics
// @access  Private (Admin only)
router.get('/statistics', asyncHandler(getPromptStats));

// @route   GET /api/admin/prompts/random
// @desc    Get random prompt
// @access  Private (Admin only)
router.get('/random', asyncHandler(getRandomPrompt));

// @route   GET /api/admin/prompts/locale/:locale
// @desc    Get prompts by locale
// @access  Private (Admin only)
router.get('/locale/:locale', asyncHandler(getPromptsByLocale));

// @route   GET /api/admin/prompts
// @desc    Get all prompts with pagination and filters
// @access  Private (Admin only)
router.get('/', asyncHandler(getAllPrompts));

// @route   POST /api/admin/prompts
// @desc    Create new prompt
// @access  Private (Admin only)
router.post('/', 
  validateInput('createPrompt'),
  asyncHandler(createPrompt)
);

// @route   GET /api/admin/prompts/:id
// @desc    Get prompt by ID
// @access  Private (Admin only)
router.get('/:id', asyncHandler(getPromptById));

// @route   PUT /api/admin/prompts/:id
// @desc    Update prompt
// @access  Private (Admin only)
router.put('/:id', 
  validateInput('updatePrompt'),
  asyncHandler(updatePrompt)
);

// @route   PUT /api/admin/prompts/:id/allow-block
// @desc    Set allowBlock flag
// @access  Private (Admin only)
router.put('/:id/allow-block', asyncHandler(setAllowBlock));

// @route   DELETE /api/admin/prompts/:id
// @desc    Delete prompt
// @access  Private (Admin only)
router.delete('/:id', asyncHandler(deletePrompt));

module.exports = router;
