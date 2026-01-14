const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const interactionController = require('../controllers/interactionController');
const { auth } = require('../middleware/auth');
const { adminAuth } = require('../middleware/auth');

// Validation middleware
const createInteractionValidation = [
  body('targetId')
    .notEmpty()
    .withMessage('Target ID is required')
    .isMongoId()
    .withMessage('Target ID must be a valid MongoDB ObjectId'),
  
  body('targetType')
    .notEmpty()
    .withMessage('Target type is required')
    .isString()
    .withMessage('Target type must be a string'),
  
  body('type')
    .notEmpty()
    .withMessage('Interaction type is required')
    .isString()
    .withMessage('Interaction type must be a string'),
  
  body('data')
    .optional()
    .isObject()
    .withMessage('Data must be an object')
];

const createBulkInteractionsValidation = [
  body('interactions')
    .isArray({ min: 1, max: 100 })
    .withMessage('Interactions must be an array with 1-100 items'),
  
  body('interactions.*.targetId')
    .notEmpty()
    .withMessage('Target ID is required')
    .isMongoId()
    .withMessage('Target ID must be a valid MongoDB ObjectId'),
  
  body('interactions.*.targetType')
    .notEmpty()
    .withMessage('Target type is required')
    .isString()
    .withMessage('Target type must be a string'),
  
  body('interactions.*.type')
    .notEmpty()
    .withMessage('Interaction type is required')
    .isString()
    .withMessage('Interaction type must be a string'),
  
  body('interactions.*.data')
    .optional()
    .isObject()
    .withMessage('Data must be an object')
];

// Routes

// Etkileşim türlerini listele (public)
router.get('/types', interactionController.getInteractionTypes);

// Yeni etkileşim oluştur
router.post('/', auth, createInteractionValidation, interactionController.createInteraction);

// Toplu etkileşim oluşturma
router.post('/bulk', auth, createBulkInteractionsValidation, interactionController.createBulkInteractions);

// Kullanıcının etkileşimlerini getir
router.get('/user/:userId?', auth, interactionController.getUserInteractions);

// Kullanıcının etkileşim istatistiklerini getir
router.get('/user/:userId/stats', auth, interactionController.getInteractionStats);

// Kendi etkileşim istatistiklerini getir
router.get('/my/stats', auth, interactionController.getInteractionStats);

// Belirli bir hedefe yapılan etkileşimleri getir
router.get('/target/:targetType/:targetId', auth, interactionController.getTargetInteractions);

// Popüler hedefleri getir
router.get('/popular', auth, interactionController.getPopularTargets);

// Admin routes

// Günlük aktif kullanıcılar (Admin only)
router.get('/admin/daily-active-users', auth, adminAuth, interactionController.getDailyActiveUsers);

// Etkileşim silme (Admin only)
router.delete('/admin/:id', auth, adminAuth, interactionController.deleteInteraction);

module.exports = router;