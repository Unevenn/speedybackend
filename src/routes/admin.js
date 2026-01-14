const express = require('express');
const router = express.Router();

// Import separated route modules
const authRoutes = require('./admin/auth');
const dashboardRoutes = require('./admin/dashboard');
const userRoutes = require('./admin/users');
const botRoutes = require('./admin/bots');
const messagesRoutes = require('./admin/messages');
const reportRoutes = require('./admin/reports');
const analyticsRoutes = require('./admin/analytics');
const uploadRoutes = require('./admin/upload');
const triggerRoutes = require('./admin/triggers');
const promptRoutes = require('./admin/prompts');
const remoteConfigRoutes = require('./admin/remote-config');
const mediaRoutes = require('./admin/media');
const purchaseRoutes = require('./admin/purchases');
const premiumUserRoutes = require('./admin/premium-users');
const faceVerificationRoutes = require('./admin/face-verifications');
const elevenLabsRoutes = require('./admin/elevenlabs');

// Mount route modules
router.use('/auth', authRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/users', userRoutes);
router.use('/bots', botRoutes);
router.use('/matches', messagesRoutes);
router.use('/reports', reportRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/upload', uploadRoutes);
router.use('/triggers', triggerRoutes);
router.use('/prompts', promptRoutes);
router.use('/remote-config', remoteConfigRoutes);
router.use('/media', mediaRoutes);
router.use('/purchases', purchaseRoutes);
router.use('/premium-users', premiumUserRoutes);
router.use('/face-verifications', faceVerificationRoutes);
router.use('/elevenlabs', elevenLabsRoutes);
router.use('/scenarios', require('./admin/scenarios'));

router.use('/interactions', require('./interactions'));

module.exports = router;