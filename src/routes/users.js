const express = require('express');
const Joi = require('joi');
const User = require('../models/User');
const Match = require('../models/Match');
const Message = require('../models/Message');
const Notification = require('../models/Notification');
const QuizResponse = require('../models/QuizResponse');
const Report = require('../models/Report');
const FaceVerification = require('../models/FaceVerification');
const CreditLog = require('../models/CreditLog');
const Purchase = require('../models/Purchase');
const UserBotLocation = require('../models/UserBotLocation');
const { auth } = require('../middleware/auth');
const { upload, uploadMiddlewares } = require('../middleware/upload');
const { calculateDistance } = require('../utils/geoUtils');
const { rateLimiter } = require('../middleware/rateLimiter');
const RevenueCatService = require('../services/revenueCatService');
const { retryUpdate } = require('../utils/retry');
const { getProductInfo } = require('../utils/productCredits');
const mongoose = require('mongoose');
const path = require('path');
const profileImageModerationService = require('../services/profileImageModerationService');
const router = express.Router();
const RevenueCatTransactionController = require('../controllers/revenueCatTransactionController');
const { getLocalizedText, getUserLocale } = require('../utils/localization');
const { sendPushToUser } = require('../middleware/sendNotification');
const triggerService = require('../services/triggerService');

// Rate limiting for user endpoints
const userLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // 100 requests per window
});

// Input validation schemas
const updateProfileSchema = Joi.object({
  name: Joi.string().min(2).max(50).optional(),
  bio: Joi.string().max(500).optional(),
  gender: Joi.string().valid('male', 'female', 'non-binary', 'other').optional(),
  birthDate: Joi.string().optional(), // ISO date string
  age: Joi.number().min(18).max(100).optional(),
  height: Joi.number().min(100).max(250).optional(),
  zodiacSign: Joi.string().valid('Koç', 'Boğa', 'İkizler', 'Yengeç', 'Aslan', 'Başak', 'Terazi', 'Akrep', 'Yay', 'Oğlak', 'Kova', 'Balık').optional(),
  interests: Joi.array().max(20).optional(),
  preferredGender: Joi.string().valid('male', 'female', 'both', 'non-binary', 'other').optional(),
  preferredAgeMin: Joi.number().min(18).max(100).optional(),
  preferredAgeMax: Joi.number().min(18).max(100).optional(),
  maxDistance: Joi.number().min(1).max(500).optional(),
  pushToken: Joi.string().optional(),
  profileImages: Joi.array().items(Joi.string()).optional(),
  location: Joi.object({
    lat: Joi.number().min(-90).max(90).optional(),
    long: Joi.number().min(-180).max(180).optional()
  }).optional(),
  isVerified: Joi.boolean().optional(),
  spotifyConnected: Joi.boolean().optional(),
  spotifyData: Joi.object().unknown(true).optional(),
});

const locationSchema = Joi.object({
  latitude: Joi.number().min(-90).max(90).required(),
  longitude: Joi.number().min(-180).max(180).required(),
});

const reportUserSchema = Joi.object({
  reportedUserId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required(),
  reason: Joi.string().valid(
    'inappropriate_messages',
    'harassment',
    'spam',
    'fake_profile',
    'inappropriate_photos',
    'other'
  ).required(),
  description: Joi.string().max(1000).allow(null, '').optional(),
  matchId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).optional(),
});

const blockUserSchema = Joi.object({
  userId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required(),
});

const preferencesSchema = Joi.object({
  purpose: Joi.string().optional(),
  meetingPlace: Joi.string().optional(),
  outdoorActivity: Joi.string().optional(),
  indoorActivity: Joi.string().optional(),
  preferencesCompleted: Joi.boolean().optional(),
});

// @route   GET /api/users/profile
// @desc    Get current user profile
// @access  Private
router.get('/profile', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .select('-password -refreshToken');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Check and reset daily limits if new day
    if (user.checkAndResetDailyLimits()) {
      await user.save({ validateBeforeSave: false });
    }

    try {
      const subsData = await RevenueCatService.getCustomerSubscriptions(user._id.toString());
      const purchasesData = await RevenueCatService.getCustomerPurchases(user._id.toString());
      let subs = [];
      if (subsData && Array.isArray(subsData.items)) {
        subs = subsData.items;
      } else if (Array.isArray(subsData)) {
        subs = subsData;
      } else if (subsData && subsData.subscriptions) {
        subs = Array.isArray(subsData.subscriptions) ? subsData.subscriptions : Object.values(subsData.subscriptions);
      } else if (subsData && subsData.data && subsData.data.subscriptions) {
        subs = Array.isArray(subsData.data.subscriptions) ? subsData.data.subscriptions : Object.values(subsData.data.subscriptions);
      }
      let subscribedProductId = null;
      let latestDate = null;
      const toDate = v => (v !== undefined && v !== null ? new Date(Number(v)) : null);
      subs.forEach(s => {
        const status = (s.status || s.state || '').toLowerCase();
        if (['active', 'trial', 'grace_period', 'paused'].includes(status)) {
          const entitlementKey = s.entitlements && s.entitlements.items && s.entitlements.items.length > 0
            ? (s.entitlements.items[0].lookup_key || s.entitlements.items[0].id)
            : null;
          const pid = s.product_id || s.product_identifier || s.productId || s.store_subscription_identifier || s.store_product_id || s.product || s.identifier || entitlementKey;
          const d = toDate(s.current_period_ends_at) || toDate(s.ends_at) || toDate(s.current_period_starts_at) || toDate(s.starts_at);
          if (pid && (!latestDate || (d && d > latestDate))) {
            latestDate = d || latestDate;
            subscribedProductId = pid;
          }
        }
      });
      let finalProductId = subscribedProductId || null;
      try {
        const productsData = await RevenueCatService.getProducts({ limit: 200 });
        let products = [];
        if (productsData && Array.isArray(productsData.items)) {
          products = productsData.items;
        } else if (Array.isArray(productsData.products)) {
          products = productsData.products;
        } else if (Array.isArray(productsData)) {
          products = productsData;
        } else if (productsData && productsData.data && Array.isArray(productsData.data.items)) {
          products = productsData.data.items;
        }
        if (finalProductId && typeof finalProductId === 'string' && finalProductId.startsWith('prod')) {
          const p = products.find(p => p && (p.id === finalProductId || p.product_id === finalProductId || p.identifier === finalProductId));
          if (p) {
            finalProductId = p.product_identifier || p.platform_product_identifier || p.identifier || p.store_product_id || finalProductId;
          }
        }
      } catch (_) {}
      user.subscribeStatus = finalProductId || 'None';
      user.subscription = { subscriptions: subsData, purchases: purchasesData };
      await user.save({ validateBeforeSave: false });
    } catch (e) {}

    res.json({
      success: true,
      user
    });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
});

// @route   PUT /api/users/profile
// @desc    Update user profile
// @access  Private
  router.put('/profile', auth, userLimiter, async (req, res) => {
  try {
    // Validate request body
    const { error, value } = updateProfileSchema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true,
      convert: true,
    });

    if (error) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: error.details.map(detail => ({
          field: detail.path.join('.'),
          message: detail.message
        }))
      });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Merge spotifyData instead of overwriting
    if (value.spotifyData && typeof value.spotifyData === 'object') {
      const existingSpotify = (user.spotifyData && typeof user.spotifyData === 'object') ? user.spotifyData : {};
      user.spotifyData = { ...existingSpotify, ...value.spotifyData };
      delete value.spotifyData;
    }

    // Update remaining user fields
    Object.keys(value).forEach(field => {
      user[field] = value[field];
    });

    // Update profile completion and save
    user.updateProfileCompletion();
    await user.save();

    // Return updated user (without sensitive data)
    const userResponse = user.toObject();
    delete userResponse.password;
    delete userResponse.refreshToken;

    res.json({
      success: true,
      message: 'Profile updated successfully',
      user: userResponse
    });
  } catch (error) {
    console.error('Profile update error:', error);

    if (error.name === 'ValidationError') {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: Object.keys(error.errors).map(key => ({
          field: key,
          message: error.errors[key].message
        }))
      });
    }

    res.status(500).json({
      success: false,
      message: 'Server error during profile update'
    });
  }
});

// @route   POST /api/users/upload-image
// @desc    Upload profile image
// @access  Private
router.post('/upload-image', auth, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No image file provided',
      });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    const imageUrl = req.file.path; // Local file path

    // Check if this image URL already exists in user's profile images
    if (user.profileImages && user.profileImages.includes(imageUrl)) {
      // Delete the uploaded file since it's a duplicate
      const fs = require('fs');
      try {
        fs.unlinkSync(req.file.path);
      } catch (deleteError) {
        console.error('Error deleting duplicate file:', deleteError);
      }

      return res.status(400).json({
        success: false,
        message: 'This image already exists in your profile',
        isDuplicate: true,
      });
    }

    // Add to profile images array if not already present
    if (!user.profileImages.includes(imageUrl)) {
      user.profileImages.push(imageUrl);
    }

    // First image becomes the main profile image (first in array)

    user.updateProfileCompletion();
    await user.save({ validateBeforeSave: false });

    res.json({
      success: true,
      message: 'Image uploaded successfully',
      data: {
        imageUrl,
        profileImages: user.profileImages,
      },
    });
  } catch (error) {
    console.error('Upload image error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during image upload',
    });
  }
});

// @route   DELETE /api/users/image/:imageUrl
// @desc    Delete profile image
// @access  Private
router.delete('/image/:imageIndex', auth, async (req, res) => {
  try {
    const { imageIndex } = req.params;
    const index = parseInt(imageIndex);

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    if (index < 0 || index >= user.profileImages.length) {
      return res.status(400).json({
        success: false,
        message: 'Invalid image index',
      });
    }

    const imageToDelete = user.profileImages[index];

    // Remove from array
    user.profileImages.splice(index, 1);

    // Main profile image is always the first in the array

    user.updateProfileCompletion();
    await user.save({ validateBeforeSave: false });

    res.json({
      success: true,
      message: 'Image deleted successfully',
      data: {
        profileImages: user.profileImages,
      },
    });
  } catch (error) {
    console.error('Delete image error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during image deletion',
    });
  }
});

// @route   PUT /api/users/location
// @desc    Update user location
// @access  Private
router.put('/location', auth, async (req, res) => {
  try {
    // Manual validation
    const { error, value } = locationSchema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true,
      convert: true,
    });

    if (error) {
      const errors = error.details.map(detail => ({
        field: detail.path.join('.'),
        message: detail.message,
        value: detail.context?.value,
      }));

      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors,
      });
    }

    const { latitude, longitude } = value;
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    user.location = {
      type: 'Point',
      coordinates: [longitude, latitude],
    };

    user.updateLastActive();
    await user.save({ validateBeforeSave: false });

    res.json({
      success: true,
      message: 'Location updated successfully',
    });
  } catch (error) {
    console.error('Update location error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during location update',
    });
  }
});

// @route   GET /api/users/nearby
// @desc    Get nearby users for map display
// @access  Private
router.get('/nearby', auth, async (req, res) => {
  try {
    const {
      limit = 10,
      page = 0,
      excludeIds = [],
      maxDistance = 50,
    } = req.query;

    const currentUser = await User.findById(req.user.id);
    if (!currentUser) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    const userLat =
      currentUser?.location?.lat ??
      (Array.isArray(currentUser?.location?.coordinates) ? currentUser.location.coordinates[1] : null);
    const userLng =
      currentUser?.location?.long ??
      (Array.isArray(currentUser?.location?.coordinates) ? currentUser.location.coordinates[0] : null);

    if (!Number.isFinite(userLat) || !Number.isFinite(userLng)) {
      return res.status(400).json({
        success: false,
        message: 'User location is required for nearby',
      });
    }

    const desiredGender =
      currentUser.gender === 'female' ? 'male' :
      currentUser.gender === 'male' ? 'female' :
      null;

    // Get user's existing matches and interactions
    const matchesAsSender = await Match.find({ senderId: currentUser._id }).distinct('receiverId');
    const matchesAsReceiver = await Match.find({ receiverId: currentUser._id }).distinct('senderId');
    
    const existingMatches = [...matchesAsSender, ...matchesAsReceiver];

    const idsToExclude = Array.isArray(excludeIds) ? excludeIds : (excludeIds ? [excludeIds] : []);

    const excludeUserIds = [
      currentUser._id,
      ...existingMatches,
      ...idsToExclude.map(id => id.toString()),
    ];

    // Locale preference: first ipInfo.countryLocale, then deviceLocale
    const preferredLocale = currentUser?.ipInfo?.countryLocale || null;
    const secondaryLocale = currentUser?.deviceLocale || null;
    const limitNum = parseInt(limit);

    const isFemaleUser = currentUser.gender === 'female';

    const profileImagesFilter =
      isFemaleUser && desiredGender === 'male'
        ? {
            $or: [
              { profileImages: { $exists: false } },
              { profileImages: { $size: 0 } },
              { profileImages: { $elemMatch: { $not: /googleusercontent/ } } },
            ],
          }
        : {};

    const baseQuery = {
      _id: { $nin: excludeUserIds },
      ...(isFemaleUser ? { other: false } : { 'otherConfig.type': 'other' }),
      ...(desiredGender ? { gender: desiredGender } : {}),
      ...profileImagesFilter,
    };

    let botUsers = [];
    if (preferredLocale) {
      botUsers = await User.find({
        ...baseQuery,
        deviceLocale: preferredLocale
      })
        .select('-password -refreshToken -email -deviceId -pushToken')
        .limit(limitNum);
    } else {
      botUsers = await User.find(baseQuery)
        .select('-password -refreshToken -email -deviceId -pushToken')
        .limit(limitNum);
    }

    const takenIds = new Set(botUsers.map(u => u._id.toString()));
    let remaining = limitNum - botUsers.length;

    if (remaining > 0 && secondaryLocale && secondaryLocale !== preferredLocale) {
      const excludeSet = Array.from(new Set([...excludeUserIds.map(id => id.toString()), ...takenIds]));
      const secondaryBatch = await User.find({
        ...baseQuery,
        deviceLocale: secondaryLocale,
        _id: { $nin: excludeSet }
      })
        .select('-password -refreshToken -email -deviceId -pushToken')
        .limit(remaining);

      botUsers = botUsers.concat(secondaryBatch);
      secondaryBatch.forEach(u => takenIds.add(u._id.toString()));
      remaining = limitNum - botUsers.length;
    }

    if (remaining > 0) {
      const excludeSet = Array.from(new Set([...excludeUserIds.map(id => id.toString()), ...takenIds]));
      const enBatch = await User.find({
        ...baseQuery,
        deviceLocale: 'en',
        _id: { $nin: excludeSet }
      })
        .select('-password -refreshToken -email -deviceId -pushToken')
        .limit(remaining);
      botUsers = botUsers.concat(enBatch);
      enBatch.forEach(u => takenIds.add(u._id.toString()));
      remaining = limitNum - botUsers.length;
    }
    if (remaining > 0) {
      const excludeSet = Array.from(new Set([...excludeUserIds.map(id => id.toString()), ...takenIds]));
      const fallbackBatch = await User.find({
        ...baseQuery,
        _id: { $nin: excludeSet }
      })
        .select('-password -refreshToken -email -deviceId -pushToken')
        .limit(remaining);
      botUsers = botUsers.concat(fallbackBatch);
    }

    // if (botUsers.length === 0) {
    //   return res.json({
    //     success: true,
    //     data: {
    //       users: [],
    //       total: 0,
    //     },
    //   });
    // }

    // Get or create UserBotLocation document for current user
    let userBotLocation = await UserBotLocation.findOne({ userId: currentUser._id });
    if (!userBotLocation) {
      userBotLocation = new UserBotLocation({ userId: currentUser._id, botLocations: [] });
    }

    // If user moved significantly from the anchor location, reset bot locations
    try {
      const thresholdKm = Math.max(5, parseFloat(maxDistance) || 10); // regen threshold (>= 5km)
      const anchor = userBotLocation.anchorLocation && Array.isArray(userBotLocation.anchorLocation.coordinates)
        ? userBotLocation.anchorLocation.coordinates
        : null;

      if (anchor && anchor.length === 2) {
        const anchorCoord = { latitude: anchor[1], longitude: anchor[0] };
        const currentCoord = { latitude: userLat, longitude: userLng };
        const movedKm = calculateDistance(anchorCoord, currentCoord);

        if (movedKm >= thresholdKm) {
          // Delete and recreate to regenerate all bot points around the new location
          await UserBotLocation.deleteOne({ _id: userBotLocation._id });
          userBotLocation = new UserBotLocation({
            userId: currentUser._id,
            botLocations: [],
            anchorLocation: { type: 'Point', coordinates: [userLng, userLat] }
          });
        }
      } else {
        // Initialize anchor location for first-time generation
        userBotLocation.anchorLocation = { type: 'Point', coordinates: [userLng, userLat] };
      }
    } catch (anchorErr) {
      console.error('Anchor movement check error:', anchorErr);
    }


    // Process each bot user
    const usersWithDetails = await Promise.all(
      botUsers.map(async (botUser) => {
        // Convert to plain object if it's a Mongoose document
        const botObj = botUser.toObject ? botUser.toObject() : botUser;

        // Check if bot has location map data with {"other":true}
        let shouldGenerateLocation = false;
        if (botUser.location && botUser.location.other === true) {
          shouldGenerateLocation = true;
        }

        // Check if we already have a generated location for this bot
        let existingBotLocation = userBotLocation.getBotLocation(botUser._id);

        if (!existingBotLocation && shouldGenerateLocation) {
          // Generate new random location near user
          const locationData = userBotLocation.addOrUpdateBotLocation(
            botUser._id,
            userLat,
            userLng,
            maxDistance
          );
          existingBotLocation = locationData;
        }

        // Set bot location and distance
        if (existingBotLocation) {
          botObj.location = existingBotLocation.location;
          botObj.distance = existingBotLocation.distance;
        } else if (botUser.location && botUser.location.lat && botUser.location.long) {
          // Use original location if no special location generation needed
          try {
            const botLat = botUser.location.lat;
            const botLng = botUser.location.long;
            botObj.distance = calculateDistance(
              { latitude: userLat, longitude: userLng },
              { latitude: botLat, longitude: botLng }
            );
          } catch (distanceError) {
            console.error('Distance calculation error:', distanceError);
            botObj.distance = null;
          }
        } else if (botUser.location && Array.isArray(botUser.location.coordinates) && botUser.location.coordinates.length === 2) {
          try {
            const botLng = botUser.location.coordinates[0];
            const botLat = botUser.location.coordinates[1];
            botObj.distance = calculateDistance(
              { latitude: userLat, longitude: userLng },
              { latitude: botLat, longitude: botLng }
            );
          } catch (distanceError) {
            console.error('Distance calculation error:', distanceError);
            botObj.distance = null;
          }
        } else {
          botObj.distance = null;
        }
        return botObj;
      })
    );

    // Save the UserBotLocation document with any new bot locations
    if (userBotLocation.isModified() || userBotLocation.isNew) {
      await userBotLocation.save();
    }

    // Sort by distance (closest first)
    usersWithDetails.sort((a, b) => {
      if (a.distance === null && b.distance === null) return 0;
      if (a.distance === null) return 1;
      if (b.distance === null) return -1;
      return a.distance - b.distance;
    });

    res.json({
      success: true,
      data: {
        users: usersWithDetails,
        total: usersWithDetails.length,
      },
    });

  } catch (error) {
    console.error('Discover users error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during user discovery',
    });
  }
});

// @route   GET /api/users/discovery
// @desc    Get users for discovery/matching with bot location management
// @access  Private
router.get('/discovery', auth, async (req, res) => {
  try {
    const {
      limit = 10,
      page = 0,
      excludeIds = [],
      isVerified,
      recentlyOnline,
      isPopular,
      ageMin,
      ageMax
    } = req.query;

    const currentUser = await User.findById(req.user.id);
    if (!currentUser) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Get user's existing matches and interactions
    const matchesAsSender = await Match.find({ senderId: currentUser._id }).distinct('receiverId');
    const matchesAsReceiver = await Match.find({ receiverId: currentUser._id }).distinct('senderId');
    
    const existingMatches = [...matchesAsSender, ...matchesAsReceiver];

    const idsToExclude = Array.isArray(excludeIds) ? excludeIds : (excludeIds ? [excludeIds] : []);

    const excludeUserIds = [
      currentUser._id,
      ...existingMatches,
      ...idsToExclude.map(id => id.toString()),
    ];

    // Locale preference: first ipInfo.countryLocale, then deviceLocale
    const preferredLocale = currentUser?.ipInfo?.countryLocale || null;
    const secondaryLocale = currentUser?.deviceLocale || null;
    const limitNum = parseInt(limit);
    const pageNum = parseInt(page);

    const desiredGender =
      currentUser.gender === 'female' ? 'male' :
      currentUser.gender === 'male' ? 'female' :
      null;

    const isFemaleUser = currentUser.gender === 'female';

    const profileImagesFilter =
      isFemaleUser && desiredGender === 'male'
        ? {
            $or: [
              { profileImages: { $exists: false } },
              { profileImages: { $size: 0 } },
              { profileImages: { $elemMatch: { $not: /googleusercontent/ } } },
            ],
          }
        : {};

    // Premium Filters
    const extraFilters = {};

    if (isVerified === 'true') {
      extraFilters.isVerified = true;
    }

    if (recentlyOnline === 'true') {
      const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
      extraFilters.$or = [
        { isOnline: true },
        { lastSeen: { $gte: thirtyMinutesAgo } }
      ];
    }

    if (isPopular === 'true') {
      extraFilters['otherConfig.disableAutoReply'] = true;
    }

    if (ageMin || ageMax) {
      extraFilters.birthDate = {};
      const now = new Date();
      
      if (ageMin) {
        const dateForMinAge = new Date(now.getFullYear() - parseInt(ageMin), now.getMonth(), now.getDate());
        extraFilters.birthDate.$lte = dateForMinAge;
      }
      
      if (ageMax) {
        const dateForMaxAge = new Date(now.getFullYear() - parseInt(ageMax) - 1, now.getMonth(), now.getDate());
        extraFilters.birthDate.$gte = dateForMaxAge;
      }
    }

    const matchCommon = {
      _id: { $nin: excludeUserIds },
      ...(isFemaleUser ? { other: false } : { 'otherConfig.type': 'other' }),
      ...(desiredGender ? { gender: desiredGender } : {}),
      ...profileImagesFilter,
      ...extraFilters
    };

    const projectStage = {
      $project: {
        password: 0,
        refreshToken: 0,
        email: 0,
        deviceId: 0,
        pushToken: 0
      }
    };

    let botUsers = [];
    if (preferredLocale) {
      botUsers = await User.aggregate([
        { $match: { ...matchCommon, deviceLocale: preferredLocale } },
        { $sample: { size: limitNum * 10 } },
        projectStage,
        { $skip: pageNum * limitNum },
        { $limit: limitNum }
      ]);
    } else {
      botUsers = await User.aggregate([
        { $match: matchCommon },
        { $sample: { size: limitNum * 10 } },
        projectStage,
        { $skip: pageNum * limitNum },
        { $limit: limitNum }
      ]);
    }

    const takenIds = new Set(botUsers.map(u => u._id.toString()));
    let remaining = limitNum - botUsers.length;

    if (remaining > 0 && secondaryLocale && secondaryLocale !== preferredLocale) {
      const secondaryBatch = await User.aggregate([
        { $match: { ...matchCommon, deviceLocale: secondaryLocale, _id: { $nin: Array.from(takenIds) } } },
        { $sample: { size: remaining * 10 } },
        projectStage,
        { $limit: remaining }
      ]);
      botUsers = botUsers.concat(secondaryBatch);
      secondaryBatch.forEach(u => takenIds.add(u._id.toString()));
      remaining = limitNum - botUsers.length;
    }

    if (remaining > 0) {
      const enBatch = await User.aggregate([
        { $match: { ...matchCommon, deviceLocale: 'en', _id: { $nin: Array.from(takenIds) } } },
        { $sample: { size: remaining * 10 } },
        projectStage,
        { $limit: remaining }
      ]);
      botUsers = botUsers.concat(enBatch);
      enBatch.forEach(u => takenIds.add(u._id.toString()));
      remaining = limitNum - botUsers.length;
    }
    if (remaining > 0) {
      const fallbackBatch = await User.aggregate([
        { $match: { ...matchCommon, _id: { $nin: Array.from(takenIds) } } },
        { $sample: { size: remaining * 10 } },
        projectStage,
        { $limit: remaining }
      ]);
      botUsers = botUsers.concat(fallbackBatch);
    }

    if (botUsers.length === 0) {
      return res.json({
        success: true,
        data: {
          users: [],
          total: 0,
        },
      });
    }

    const usersWithDetails = botUsers;

    res.json({
      success: true,
      data: {
        users: usersWithDetails,
        total: usersWithDetails.length,
        page: parseInt(page),
        limit: parseInt(limit),
      },
    });

  } catch (error) {
    console.error('Discover users error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during user discovery',
    });
  }
});

// @route   GET /api/users/face-verification-status
// @desc    Get user's face verification status
// @access  Private
router.get('/face-verification-status', auth, async (req, res) => {
  try {
    const userId = req.user.id;

    // Get the latest face verification for the user
    const latestVerification = await FaceVerification.findOne({ userId })
      .sort({ createdAt: -1 })
      .select('status isSuccessful confidence createdAt processedAt');

    if (!latestVerification) {
      return res.json({
        success: true,
        data: {
          hasVerification: false,
          status: null,
          isSuccessful: false,
          confidence: null,
          createdAt: null,
          processedAt: null,
        },
      });
    }

    res.json({
      success: true,
      data: {
        hasVerification: true,
        status: latestVerification.status,
        isSuccessful: latestVerification.isSuccessful,
        confidence: latestVerification.confidence,
        createdAt: latestVerification.createdAt,
        processedAt: latestVerification.processedAt,
      },
    });
  } catch (error) {
    console.error('Error getting face verification status:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to get face verification status',
      error: error.message,
    });
  }
});

// Check for pending calls when app comes to foreground
router.get('/check-pending-calls', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const Message = require('../models/Message');

    // Find all call_dialed messages where user is the receiver
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const callDialedMessages = await Message.find({
      receiverId: userId,
      messageType: 'call_dialed',
      createdAt: { $gte: fiveMinutesAgo }
    }).sort({ createdAt: -1 });

    const pendingCalls = [];

    for (const callMessage of callDialedMessages) {
      const messageId = callMessage._id;

      // Check if there's any call response (accepted, rejected, or missed) for this message
      const callResponse = await Message.findOne({
        $or: [
          { senderId: userId },
          { receiverId: userId }
        ],
        'metadata.originalMessageId': messageId.toString(),
        'messageType': { $in: ['call_accepted', 'call_rejected', 'call_missed'] },
      });

      // If no response found, this is a pending call
      if (!callResponse) {
        // Check if the call is not too old (e.g., within last 30 seconds)
        const thirtySecondsAgo = new Date(Date.now() - 60 * 1000);
        if (callMessage.createdAt > thirtySecondsAgo) {
          pendingCalls.push(callMessage);
        }
      }
    }

    res.json({
      success: true,
      data: {
        pendingCalls,
        count: pendingCalls.length,
      },
    });
  } catch (error) {
    console.error('Check pending calls error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while checking pending calls',
    });
  }
});

// @route   GET /api/users/:id/status
// @desc    Get user online status and last seen quickly
// @access  Private
router.get('/:id/status', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const user = await User.findById(id)
      .select('isOnline lastSeen')
      .lean();

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    res.json({
      success: true,
      data: {
        isOnline: user.isOnline,
        lastSeen: user.lastSeen
      }
    });
  } catch (error) {
    console.error('Get user status error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
});

// @route   GET /api/users/:id
// @desc    Get user profile by ID
// @access  Private
router.get('/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const user = await User.findById(id)
      .select('-password -refreshToken -email -deviceId -pushToken')

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }
    res.json({
      success: true,
      user: user,
    });
  } catch (error) {
    console.error('Get user by ID error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
});

// @route   PUT /api/users/setup-step
// @desc    Update profile setup step
// @access  Private
router.put('/setup-step', auth, async (req, res) => {
  try {
    const { step } = req.body;

    if (!step || step < 1 || step > 10) {
      return res.status(400).json({
        success: false,
        message: 'Invalid setup step',
      });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    user.profileSetupStep = step;

    // Mark profile as complete if on final step
    if (step >= 10) {
      user.profileComplete = true;
    }

    await user.save({ validateBeforeSave: false });

    res.json({
      success: true,
      message: 'Setup step updated successfully',
      data: {
        profileSetupStep: user.profileSetupStep,
        profileComplete: user.profileComplete,
      },
    });
  } catch (error) {
    console.error('Update setup step error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during setup step update',
    });
  }
});

// @route   PUT /api/users/preferences
// @desc    Update user preferences
// @access  Private
router.put('/preferences', auth, async (req, res) => {
  try {
    // Validate request body
    const { error } = preferencesSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        message: 'Validation error',
        details: error.details[0].message,
      });
    }

    const {
      purpose,
      meetingPlace,
      outdoorActivity,
      indoorActivity,
      preferencesCompleted,
    } = req.body;

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Initialize preferences object if it doesn't exist
    if (!user.preferences) {
      user.preferences = {};
    }

    // Update user preferences
    if (purpose !== undefined) {
      user.preferences.purpose = purpose;
    }
    if (meetingPlace !== undefined) {
      user.preferences.meetingPlace = meetingPlace;
    }
    if (outdoorActivity !== undefined) {
      user.preferences.outdoorActivity = outdoorActivity;
    }
    if (indoorActivity !== undefined) {
      user.preferences.indoorActivity = indoorActivity;
    }
    if (preferencesCompleted !== undefined) {
      user.preferences.preferencesCompleted = preferencesCompleted;
    }

    // Mark the nested object as modified for Mongoose
    user.markModified('preferences');

    await user.save({ validateBeforeSave: false });

    res.json({
      success: true,
      message: 'Preferences updated successfully',
      data: {
        preferences: user.preferences,
      },
    });
  } catch (error) {
    console.error('Update preferences error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during preferences update',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
});

// @route   GET /api/users/preferences
// @desc    Get user preferences
// @access  Private
router.get('/preferences', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('preferences privacy');
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    res.json({
      success: true,
      data: {
        preferences: user.preferences || {},
        privacy: user.privacy || {},
      },
    });
  } catch (error) {
    console.error('Get preferences error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during preferences retrieval',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
});

// @route   POST /api/users/report
// @desc    Report a user
// @access  Private
router.post('/report', auth, userLimiter, async (req, res) => {
  try {


    // Validate input
    const { error, value } = reportUserSchema.validate(req.body);
    if (error) {
      console.log('❌ Validation Error:', error.details);
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: error.details.map(detail => detail.message),
      });
    }



    const { reportedUserId, reason, description, matchId } = value;
    const reporterId = req.user.id;

    // Check if user is trying to report themselves
    if (reportedUserId === reporterId) {
      return res.status(400).json({
        success: false,
        message: 'Cannot report yourself',
      });
    }

    // Check if reported user exists
    const reportedUser = await User.findById(reportedUserId);
    if (!reportedUser) {
      return res.status(404).json({
        success: false,
        message: 'Reported user not found',
      });
    }

    // Check if match exists (if matchId provided)
    if (matchId) {
      const match = await Match.findById(matchId);
      if (!match || !(match.senderId.toString() === reporterId || match.receiverId.toString() === reporterId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid match ID or you are not part of this match',
        });
      }
    }

    // Check if user has already reported this user
    const existingReport = await Report.findOne({
      reporterId,
      reportedUserId,
      status: { $in: ['pending', 'reviewed'] }
    });

    if (existingReport) {
      return res.status(400).json({
        success: false,
        message: 'You have already reported this user',
      });
    }

    // Create new report
    const report = new Report({
      reporterId,
      reportedUserId,
      reason,
      description,
      matchId,
    });

    await report.save();

    res.json({
      success: true,
      message: 'User reported successfully. Our team will review this report.',
      data: {
        reportId: report._id,
      },
    });
  } catch (error) {
    console.error('Report user error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during user report',
    });
  }
});

// @route   POST /api/users/block
// @desc    Block a user
// @access  Private
router.post('/block', auth, userLimiter, async (req, res) => {
  try {
    // Validate input
    const { error, value } = blockUserSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: error.details.map(detail => detail.message),
      });
    }

    const { userId: blockedUserId } = value;
    const blockerId = req.user.id;

    // Check if user is trying to block themselves
    if (blockedUserId === blockerId) {
      return res.status(400).json({
        success: false,
        message: 'Cannot block yourself',
      });
    }

    const blockedUser = await User.findById(blockedUserId);
    if (!blockedUser) {
      return res.status(404).json({
        success: false,
        message: 'User to block not found',
      });
    }

    const currentUser = await User.findById(blockerId);

    // Check if user is already blocked
    if (currentUser.blockedUsers.includes(blockedUserId)) {
      return res.status(400).json({
        success: false,
        message: 'User is already blocked',
      });
    }

  // Add to blocked users list
  currentUser.blockedUsers.push(blockedUserId);
  await currentUser.save({ validateBeforeSave: false });

    // Add block information to existing matches (don't change status)
  const updatedMatches = await Match.updateMany(
      {
        $or: [
          { senderId: blockerId, receiverId: blockedUserId },
          { senderId: blockedUserId, receiverId: blockerId },
        ],
        // Only update if this block doesn't already exist
        'blocks.blockedBy': { $ne: blockerId }
      },
      {
        $push: {
          blocks: {
            blockedBy: blockerId,
            blockedUser: blockedUserId,
            blockedAt: new Date()
          }
        }
      }
  );

    // Create message items and notifications for each existing match between users
    try {
      const matches = await Match.find({
        $or: [
          { senderId: blockerId, receiverId: blockedUserId },
          { senderId: blockedUserId, receiverId: blockerId },
        ],
      }).select('_id');

      const blockedLocale = getUserLocale(blockedUser);
      const title = getLocalizedText('user_blocked_title', blockedLocale);
      const body = getLocalizedText('user_blocked_body_named', blockedLocale, { name: currentUser.name || 'Speedy' });

      for (const m of matches) {
        const msg = await Message.create({
          matchId: m._id,
          senderId: blockerId,
          receiverId: blockedUserId,
          content: body,
          messageType: 'user_blocked',
          metadata: { systemEvent: 'block' },
        });

        const socketManager = req.app.get('socketManager');
        if (socketManager) {
          try {
            socketManager.sendToUser(blockedUserId.toString(), 'message_created', msg);
            socketManager.sendToUser(blockerId.toString(), 'message_created', msg);
          } catch (_) {}
        }
      }

      try {
        await Notification.createMessageNotification(blockedUserId, currentUser, body, 'user_blocked');
      } catch (_) {}

      try {
        await sendPushToUser(blockedUserId, { title, body }, { type: 'message', category: 'user_blocked' });
      } catch (_) {}
    } catch (_) {}

    // Emit socket event to notify the blocked user
    const socketManager = req.app.get('socketManager');
    if (socketManager) {
      // Notify the blocked user
      socketManager.emitUserBlocked(blockedUserId, {
        blockerId,
        blockerName: currentUser.name,
        timestamp: new Date(),
      });

      // Notify the blocker about successful block
      socketManager.emitBlockSuccess(blockerId, {
        blockedUserId,
        blockedUserName: blockedUser.name,
        timestamp: new Date(),
      });
    }

  res.json({
      success: true,
      message: 'User blocked successfully',
      data: {
        blockedUserId,
        matchesAffected: updatedMatches.modifiedCount,
      },
    });
  } catch (error) {
    console.error('Block user error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during user block',
    });
  }
});

// @route   DELETE /api/users/block/:userId
// @desc    Unblock a user
// @access  Private
router.delete('/block/:userId', auth, async (req, res) => {
  try {
    const { userId } = req.params;
    const unblockerId = req.user.id;

    // Remove from user's blocked list
    const currentUser = await User.findById(unblockerId);
    currentUser.blockedUsers = currentUser.blockedUsers.filter(
      id => id.toString() !== userId
    );
    await currentUser.save({ validateBeforeSave: false });

    // Find matches that currently have a block entry (before removal)
    const previouslyBlockedMatches = await Match.find({
      $or: [
        { senderId: unblockerId, receiverId: userId },
        { senderId: userId, receiverId: unblockerId },
      ],
      blocks: {
        $elemMatch: {
          blockedBy: unblockerId,
          blockedUser: userId,
        },
      },
    }).select('_id');

    // Remove block information from matches
    await Match.updateMany(
      {
        $or: [
          { senderId: unblockerId, receiverId: userId },
          { senderId: userId, receiverId: unblockerId },
        ],
      },
      {
        $pull: {
          blocks: {
            blockedBy: unblockerId,
            blockedUser: userId
          }
        }
      }
    );

    // Emit socket event to notify about unblock
    const socketManager = req.app.get('socketManager');
    if (socketManager) {
      const unblockedUser = await User.findById(userId);

      // Notify the unblocked user
      socketManager.emitUserUnblocked(userId, {
        unblockerId,
        unblockerName: currentUser.name,
        timestamp: new Date(),
      });

      // Notify the unblocker about successful unblock
      socketManager.emitUnblockSuccess(unblockerId, {
        unblockedUserId: userId,
        unblockedUserName: unblockedUser?.name,
        timestamp: new Date(),
      });

      // Create unblock message items and push notifications
      try {
        const otherLocale = getUserLocale(unblockedUser);
        const title = getLocalizedText('user_unblocked_title', otherLocale);
        const body = getLocalizedText('user_unblocked_body_named', otherLocale, { name: currentUser.name || 'Speedy' });

        for (const m of previouslyBlockedMatches) {
          const msg = await Message.create({
            matchId: m._id,
            senderId: unblockerId,
            receiverId: userId,
            content: body,
            messageType: 'user_unblocked',
            metadata: { systemEvent: 'unblock' },
          });

          try {
            socketManager.sendToUser(userId.toString(), 'message_created', msg);
            socketManager.sendToUser(unblockerId.toString(), 'message_created', msg);
          } catch (_) {}
        }

        try {
          await Notification.createMessageNotification(userId, currentUser, body, 'user_unblocked');
        } catch (_) {}

        try {
          await sendPushToUser(userId, { title, body }, { type: 'message', category: 'user_unblocked' });
        } catch (_) {}
      } catch (_) {}
    }

    res.json({
      success: true,
      message: 'User unblocked successfully',
    });
  } catch (error) {
    console.error('Unblock user error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during user unblock',
    });
  }
});

// @route   GET /api/users/block-status/:userId
// @desc    Get block status between current user and another user
// @access  Private
router.get('/block-status/:userId', auth, async (req, res) => {
  try {
    const { userId } = req.params;
    const currentUserId = req.user.id;

    // Check if the target user exists
    const targetUser = await User.findById(userId);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Get current user
    const currentUser = await User.findById(currentUserId);
    if (!currentUser) {
      return res.status(404).json({
        success: false,
        message: 'Current user not found',
      });
    }

    // Check if current user has blocked the other user
    const hasCurrentUserBlockedOther = currentUser.blockedUsers.includes(userId);

    // Check if the other user has blocked the current user
    const isCurrentUserBlockedByOther = targetUser.blockedUsers.includes(currentUserId);

    res.json({
      success: true,
      data: {
        hasCurrentUserBlockedOther,
        isCurrentUserBlockedByOther,
        hasAnyBlock: hasCurrentUserBlockedOther || isCurrentUserBlockedByOther,
      },
    });
  } catch (error) {
    console.error('Get block status error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during block status check',
    });
  }
});

// @route   POST /api/users/boost/purchase
// @desc    Purchase boost for user
// @access  Private
router.post('/boost/purchase', auth, async (req, res) => {
  try {
    const { boostType, duration } = req.body;

    // Validate boost type
    const validBoostTypes = ['profile', 'super_like', 'unlimited_likes'];
    if (!boostType || !validBoostTypes.includes(boostType)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid boost type. Valid types: profile, super_like, unlimited_likes',
      });
    }

    // Validate duration
    const validDurations = [1, 3, 7, 30]; // days
    if (!duration || !validDurations.includes(duration)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid duration. Valid durations: 1, 3, 7, 30 days',
      });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Calculate boost cost based on type and duration
    const boostPrices = {
      profile: { 1: 10, 3: 25, 7: 50, 30: 150 },
      super_like: { 1: 5, 3: 12, 7: 25, 30: 75 },
      unlimited_likes: { 1: 15, 3: 35, 7: 70, 30: 200 }
    };

    const cost = boostPrices[boostType][duration];
    const currentCredit = user.credit || 0;

    if (currentCredit < cost) {
      return res.status(400).json({
        success: false,
        message: 'Insufficient credit for boost purchase',
        currentCredit,
        requiredCredit: cost,
      });
    }

    // Calculate boost expiry
    const now = new Date();
    const expiresAt = new Date(now.getTime() + (duration * 24 * 60 * 60 * 1000));

    // Deduct credit
    const balanceBefore = currentCredit;
    user.credit = currentCredit - cost;

    // Add boost to user
    if (!user.boosts) {
      user.boosts = [];
    }

    user.boosts.push({
      type: boostType,
      purchasedAt: now,
      expiresAt: expiresAt,
      duration: duration,
      cost: cost,
      isActive: true
    });

    await user.save({ validateBeforeSave: false });
    await CreditLog.create({
      userId: user._id,
      action: 'boost_purchase',
      amount: cost,
      balanceBefore,
      balanceAfter: user.credit || 0,
      context: { boostType, duration, source: 'users.post/boost/purchase' }
    });

    // Remove sensitive data
    const userResponse = user.toObject();
    delete userResponse.password;
    delete userResponse.refreshToken;

    res.json({
      success: true,
      message: `${boostType} boost purchased successfully for ${duration} days`,
      data: {
        user: userResponse,
        boost: {
          type: boostType,
          duration: duration,
          cost: cost,
          expiresAt: expiresAt
        }
      },
    });
  } catch (error) {
    console.error('Purchase boost error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during boost purchase',
    });
  }
});

// @route   GET /api/users/boosts
// @desc    Get user's active boosts
// @access  Private
router.get('/boosts', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    const now = new Date();
    const activeBoosts = (user.boosts || []).filter(boost =>
      boost.isActive && boost.expiresAt > now
    );

    // Update expired boosts
    const expiredBoosts = (user.boosts || []).filter(boost =>
      boost.isActive && boost.expiresAt <= now
    );

    if (expiredBoosts.length > 0) {
      expiredBoosts.forEach(boost => {
        boost.isActive = false;
      });
      await user.save({ validateBeforeSave: false });
    }

    res.json({
      success: true,
      data: {
        activeBoosts,
        totalActiveBoosts: activeBoosts.length,
      },
    });
  } catch (error) {
    console.error('Get boosts error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching boosts',
    });
  }
});

// @route   POST /api/users/boost/convert
// @desc    Convert credits to boost count
// @access  Private
router.post('/boost/convert', auth, async (req, res) => {
  try {
    const { creditAmount, boostCount } = req.body;

    if (!creditAmount || creditAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Credit amount must be a positive number',
      });
    }

    if (!boostCount || boostCount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Boost count must be a positive number',
      });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    const currentCredit = user.credit || 0;
    if (currentCredit < creditAmount) {
      return res.status(400).json({
        success: false,
        message: 'Insufficient credit',
        currentCredit,
        requestedAmount: creditAmount,
      });
    }

    // Use the boostCount sent from frontend
    const actualBoostCount = boostCount;

    // Deduct credits and add boosts
    const balanceBefore = currentCredit;
    user.credit = currentCredit - creditAmount;
    user.boosts = (user.boosts || 0) + actualBoostCount;

    await user.save({ validateBeforeSave: false });
    await CreditLog.create({
      userId: user._id,
      action: 'boost_convert',
      amount: creditAmount,
      balanceBefore,
      balanceAfter: user.credit || 0,
      context: { boostCount: actualBoostCount, source: 'users.post/boost/convert' }
    });

    // Remove sensitive data
    const userResponse = user.toObject();
    delete userResponse.password;
    delete userResponse.refreshToken;

    res.json({
      success: true,
      message: `${creditAmount} credits converted to ${actualBoostCount} boosts successfully`,
      data: {
        user: userResponse,
        convertedCredits: creditAmount,
        receivedBoosts: actualBoostCount,
        remainingCredits: user.credit,
        totalBoosts: user.boosts,
        boosts: user.boosts,
        credit: user.credit
      },
    });
  } catch (error) {
    console.error('Convert credit to boost error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during credit to boost conversion',
    });
  }
});

router.post('/purchase', auth, async (req, res) => {
  try {
    const schema = Joi.object({
      userId: Joi.string().optional(),
      productId: Joi.string().required(),
      transactionId: Joi.string().optional(),
      store: Joi.string().optional()
    });
    const { error, value } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: error.details.map(d => d.message)
      });
    }
    const { productId, transactionId, store } = value;
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    const info = getProductInfo(productId);
    if (!info) {
      return res.status(400).json({ success: false, message: 'Unknown productId' });
    }
    const credits = info.credits || 0;
    const boostsToAdd = info.boost || 0;
    const type = info.type || 'one_time';
    const beforeCredit = user.credit || 0;
    const beforeBoosts = user.boosts || 0;
    user.credit = beforeCredit + credits;
    user.boosts = beforeBoosts + boostsToAdd;
    user.lastPurchaseDate = new Date();
    await user.save({ validateBeforeSave: false });
    try {
      const subsData = await RevenueCatService.getCustomerSubscriptions(user._id.toString());
      const purchasesData = await RevenueCatService.getCustomerPurchases(user._id.toString());
      let subs = [];
      if (subsData && Array.isArray(subsData.items)) {
        subs = subsData.items;
      } else if (Array.isArray(subsData)) {
        subs = subsData;
      } else if (subsData && subsData.subscriptions) {
        subs = Array.isArray(subsData.subscriptions) ? subsData.subscriptions : Object.values(subsData.subscriptions);
      } else if (subsData && subsData.data && subsData.data.subscriptions) {
        subs = Array.isArray(subsData.data.subscriptions) ? subsData.data.subscriptions : Object.values(subsData.data.subscriptions);
      }
      let subscribedProductId = null;
      let latestDate = null;
      const toDate = v => (v !== undefined && v !== null ? new Date(Number(v)) : null);
      subs.forEach(s => {
        const status = (s.status || s.state || '').toLowerCase();
        if (['active', 'trial', 'grace_period', 'paused'].includes(status)) {
          const entitlementKey = s.entitlements && s.entitlements.items && s.entitlements.items.length > 0
            ? (s.entitlements.items[0].lookup_key || s.entitlements.items[0].id)
            : null;
          const pid = s.product_id || s.product_identifier || s.productId || s.store_subscription_identifier || s.store_product_id || s.product || s.identifier || entitlementKey;
          const d = toDate(s.current_period_ends_at) || toDate(s.ends_at) || toDate(s.current_period_starts_at) || toDate(s.starts_at);
          if (pid && (!latestDate || (d && d > latestDate))) {
            latestDate = d || latestDate;
            subscribedProductId = pid;
          }
        }
      });
      let finalProductId = subscribedProductId || productId || (type === 'subscription' ? productId : null);
      try {
        const productsData = await RevenueCatService.getProducts({ limit: 200 });
        let products = [];
        if (productsData && Array.isArray(productsData.items)) {
          products = productsData.items;
        } else if (Array.isArray(productsData.products)) {
          products = productsData.products;
        } else if (Array.isArray(productsData)) {
          products = productsData;
        } else if (productsData && productsData.data && Array.isArray(productsData.data.items)) {
          products = productsData.data.items;
        }
        if (finalProductId && typeof finalProductId === 'string' && finalProductId.startsWith('prod')) {
          const p = products.find(p => p && (p.id === finalProductId || p.product_id === finalProductId || p.identifier === finalProductId));
          if (p) {
            finalProductId = p.product_identifier || p.platform_product_identifier || p.identifier || p.store_product_id || finalProductId;
          }
        }
      } catch (_) {}
      user.subscribeStatus = finalProductId || 'None';
      user.subscription = { subscriptions: subsData, purchases: purchasesData };
      await user.save({ validateBeforeSave: false });
      
const { assignPremiumRosette } = require('../utils/levelSystem');

// Trigger premium scenario scheduler if user is now premium
      if (user.subscribeStatus && user.subscribeStatus !== 'None') {
        try {
          // Schedule all premium scenarios for the user
          await triggerService.schedulePremiumScenarios(user._id);
          console.log(`🚀 Premium scenarios scheduled for user ${user._id}`);

          // Assign premium rosette
          await assignPremiumRosette(user._id);
        } catch (triggerError) {
          console.error('❌ Error triggering premium scenario scheduler:', triggerError);
        }
      }
    } catch (e) {
      user.subscribeStatus = productId || (type === 'subscription' ? productId : 'None');
      await user.save({ validateBeforeSave: false });
    }
    await CreditLog.create({
      userId: user._id,
      action: type === 'subscription' ? 'subscription_credit' : 'purchase_credit',
      amount: credits,
      balanceBefore: beforeCredit,
      balanceAfter: user.credit || 0,
      context: { productId, store, source: 'users.post/purchase' }
    });
 
    const notificationService = req.app.get('notificationService');
    if (notificationService) {
      await notificationService.sendPurchaseNotification(user, credits, type, productId);
    }
    const userObj = user.toObject();
    delete userObj.password;
    delete userObj.refreshToken;
    res.json({
      success: true,
      message: 'Purchase processed',
      data: {
        user: userObj,
        creditsAdded: credits,
        boostsAdded: boostsToAdd,
        productId,
        type,
        credit: user.credit,
        boosts: user.boosts
      }
    });
    try { setImmediate(() => { RevenueCatTransactionController.fetchAndProcessTransactions(10, false, null).catch(() => {}); }); } catch (_) {}
  } catch (error) {
    console.error('Process purchase error:', error);
    res.status(500).json({ success: false, message: 'Server error during purchase' });
  }
});

// @route   POST /api/users/verify-face
// @desc    Verify user face and update verification status
// @access  Private
router.post('/verify-face', auth, uploadMiddlewares.faceVerification, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Face image is required',
      });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Check if user is already verified
    if (user.isVerified) {
      return res.status(400).json({
        success: false,
        message: 'User is already verified',
      });
    }

    // Generate URL for the uploaded file
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const uploadsRoot = path.join(__dirname, '../../uploads');
    const relativePath = path.relative(uploadsRoot, req.file.path);
    const webPath = `/uploads/${relativePath.replace(/\\+/g, '/')}`;
    const fileUrl = `${baseUrl}${webPath}`;

    // Create face verification record (pending immediately)
    const faceVerificationData = {
      userId: user._id,
      imagePath: webPath,
      imageUrl: fileUrl,
      originalFilename: req.file.originalname,
      fileSize: req.file.size,
      mimeType: req.file.mimetype,
      status: 'pending',
      isSuccessful: false,
      confidence: 0,
      verificationMethod: 'ai_assisted',
      ipAddress: req.ip || req.connection.remoteAddress,
      processedAt: new Date(),
      errorMessage: undefined
    };

    let faceVerification = await FaceVerification.findOne({ userId: user._id }).sort({ createdAt: -1 });
    if (faceVerification) {
      await FaceVerification.findByIdAndUpdate(faceVerification._id, faceVerificationData, { new: true });
      faceVerification = await FaceVerification.findById(faceVerification._id);
    } else {
      faceVerification = await FaceVerification.create(faceVerificationData);
    }

    // Remove sensitive data
    const userResponse = user.toObject();
    delete userResponse.password;
    delete userResponse.refreshToken;

    res.json({
      success: true,
      message: 'Face verification submitted successfully. Your verification is pending review.',
      data: {
        user: userResponse,
        verified: false, // Still false until admin approval
        status: 'pending',
        verificationId: faceVerification._id,
        confidence: 0
      },
    });

    // Process AI verification in background to avoid delaying response
    setImmediate(async () => {
      try {
        const aiResult = await profileImageModerationService.analyzeFaceVerification(fileUrl, user._id);

        const updateDoc = {
          processedAt: new Date(),
          confidence: aiResult.confidence || 0,
          isSuccessful: !!aiResult.isApproved,
          status: aiResult.isApproved ? 'approved' : 'rejected',
          errorMessage: aiResult.isApproved ? undefined : (aiResult.detailedReport || 'Face verification failed.'),
          aiAnalysis: aiResult
        };

        await FaceVerification.findByIdAndUpdate(faceVerification._id, updateDoc, { new: true });

        if (!aiResult.isApproved) {
          const localizedReasons = Array.isArray(aiResult.rejectionReasons) ? aiResult.rejectionReasons.map(r => r.description).filter(Boolean) : [];
          const reasonText = localizedReasons.length ? localizedReasons.join(', ') : (aiResult.detailedReport || 'Face verification failed.');
          const userLocale = getUserLocale(req.user);
          const title = getLocalizedText('face_verification_rejected_title', userLocale) || 'Face Verification Rejected';
          const body = getLocalizedText('face_verification_rejected_body', userLocale, { reason: reasonText }) || reasonText;

          await Notification.createSystemNotification(
            req.user.id,
            title,
            body,
            {
              type: 'verification_rejected',
              reason: reasonText,
              rejectionReasons: aiResult.rejectionReasons,
              reasonsText: localizedReasons
            }
          );

          try {
            await sendPushToUser(
              req.user.id,
              { title, body },
              { type: 'system', category: 'verification_rejected', reason: reasonText }
            );
          } catch (_) {}
        } else {
          // Approved: update user flag and notify
          try {
            await User.updateOne({ _id: user._id }, { $set: { isVerified: true } });
          } catch (e) {
            console.error('Failed to update user isVerified:', e);
          }

          const userLocale = getUserLocale(req.user);
          const title = getLocalizedText('face_verification_approved_title', userLocale) || 'Face Verification Approved';
          const body = getLocalizedText('face_verification_approved_body', userLocale) || 'Your profile has been verified successfully.';

          await Notification.createSystemNotification(
            req.user.id,
            title,
            body,
            { type: 'verification_approved' }
          );

          try {
            await sendPushToUser(
              req.user.id,
              { title, body },
              { type: 'system', category: 'verification_approved' }
            );
          } catch (_) {}
        }
      } catch (bgErr) {
        console.error('Face verification background error:', bgErr);
        try {
          await FaceVerification.findByIdAndUpdate(
            faceVerification._id,
            {
              processedAt: new Date(),
              confidence: 0,
              isSuccessful: false,
              status: 'rejected',
              errorMessage: bgErr.message
            },
            { new: true }
          );
        } catch (_) {}
      }
    });
  } catch (error) {
    console.error('Face verification error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during face verification',
    });
  }
});

// @route   GET /api/users/verification-history
// @desc    Get user's face verification history
// @access  Private
router.get('/verification-history', auth, async (req, res) => {
  try {
    const { limit = 10, page = 1 } = req.query;
    const skip = (page - 1) * limit;

    const verifications = await FaceVerification.find({ userId: req.user.id })
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip(skip)
      .select('-imagePath -userAgent -ipAddress'); // Exclude sensitive data

    const totalCount = await FaceVerification.countDocuments({ userId: req.user.id });

    res.json({
      success: true,
      data: {
        verifications,
        pagination: {
          currentPage: parseInt(page),
          totalPages: Math.ceil(totalCount / limit),
          totalCount,
          hasNext: skip + verifications.length < totalCount,
          hasPrev: page > 1,
        }
      },
    });
  } catch (error) {
    console.error('Get verification history error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching verification history',
    });
  }
});

// @route   GET /api/users/verification-stats
// @desc    Get verification statistics (admin only)
// @access  Private
router.get('/verification-stats', auth, async (req, res) => {
  try {
    // Check if user is admin (you might want to add admin middleware)
    const user = await User.findById(req.user.id);
    if (!user || !user.isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Admin privileges required.',
      });
    }

    const { startDate, endDate } = req.query;
    const stats = await FaceVerification.getVerificationStats(startDate, endDate);

    res.json({
      success: true,
      data: {
        stats: stats[0] || {
          totalAttempts: 0,
          successfulVerifications: 0,
          failedVerifications: 0,
          successRate: 0,
          averageConfidence: 0,
        },
        period: {
          startDate: startDate || 'All time',
          endDate: endDate || 'All time',
        }
      },
    });
  } catch (error) {
    console.error('Get verification stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching verification statistics',
    });
  }
});

// @route   POST /api/users/spin-fortune-wheel
// @desc    Spin the fortune wheel and get a reward (once per day)
// @access  Private
router.post('/spin-fortune-wheel', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Check if already spun today
    if (user.lastFortuneWheelSpinDate) {
      const lastSpin = new Date(user.lastFortuneWheelSpinDate);
      const today = new Date();
      
      // Reset time components to compare just the dates
      const lastDate = new Date(lastSpin.getFullYear(), lastSpin.getMonth(), lastSpin.getDate());
      const currentDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());

      if (lastDate.getTime() === currentDate.getTime()) {
        return res.status(400).json({
          success: false,
          message: 'You can only spin the fortune wheel once per day.',
          nextSpinTime: new Date(currentDate.getTime() + 24 * 60 * 60 * 1000),
        });
      }
    }

    // Define rewards (matching frontend visuals)
    // 2 Pas, 2 Boosts, 4 Diamonds
    const rewards = [
      { type: 'diamond', amount: 300, probability: 0.005 }, // 0.5% (Jackpot)
      { type: 'pass', amount: 0, probability: 0.15 }, // 15%
      { type: 'boost', amount: 1, probability: 0.20 }, // 20%
      { type: 'diamond', amount: 50, probability: 0.10 }, // 10%
      { type: 'pass', amount: 0, probability: 0.15 }, // 15%
      { type: 'boost', amount: 2, probability: 0.10 }, // 10%
      { type: 'diamond', amount: 150, probability: 0.025 }, // 2.5%
      { type: 'diamond', amount: 25, probability: 0.27 }, // 27%
    ];

    // Normalize probabilities (just in case)
    const totalProb = rewards.reduce((sum, item) => sum + item.probability, 0);
    let random = Math.random() * totalProb;
    
    let selectedReward = rewards[0];
    for (const reward of rewards) {
      if (random < reward.probability) {
        selectedReward = reward;
        break;
      }
      random -= reward.probability;
    }

    // Apply reward
    if (selectedReward.type === 'diamond') {
      user.credit = (user.credit || 0) + selectedReward.amount;
      
      // Log credit transaction
      try {
        await CreditLog.create({
          userId: user._id,
          action: 'fortune_wheel_reward',
          amount: selectedReward.amount,
          balanceBefore: user.credit - selectedReward.amount,
          balanceAfter: user.credit,
          context: { source: 'fortune_wheel' }
        });
      } catch (err) {
        console.error('Failed to create credit log for fortune wheel:', err);
      }
    } else if (selectedReward.type === 'boost') {
      user.boosts = (user.boosts || 0) + selectedReward.amount;
    }
    // If type is 'pass', do nothing (just consume the spin)

    user.lastFortuneWheelSpinDate = new Date();
    await user.save();

    res.json({
      success: true,
      data: {
        reward: selectedReward,
        newCredit: user.credit,
        newBoosts: user.boosts,
        lastFortuneWheelSpinDate: user.lastFortuneWheelSpinDate,
      },
    });

  } catch (error) {
    console.error('Fortune wheel spin error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
});

module.exports = router;
