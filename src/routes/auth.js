const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const appleSignin = require('apple-signin-auth');
const axios = require('axios');
const crypto = require('crypto');
const User = require('../models/User');
const { auth } = require('../middleware/auth');
const { validateInput } = require('../middleware/validation');
const { rateLimiter } = require('../middleware/rateLimiter');
const NotificationService = require('../services/notificationService');
const RevenueCatService = require('../services/revenueCatService');
const facebookService = require('../services/facebookService');
const FacebookCampaign = require('../models/FacebookCampaign');
const { sendWelcomeNotification } = require('../middleware/sendNotification');
const { generateTokens, verifyRefreshToken } = require('../utils/tokenUtils');
const triggerService = require('../services/triggerService');

const router = express.Router();
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const notificationService = new NotificationService();

const { mapCountryToLocale } = require('../utils/country_locales');

// Helper function for Facebook Attribution
async function handleFacebookAttribution(referrer, targetObject, context = 'Unknown') {
  try {
    if (typeof referrer === 'string' && /(facebook|apps\.facebook\.com|fbclid|utm_source=facebook)/i.test(referrer)) {
      const attribution = await facebookService.processInstallReferrer(referrer);
      if (attribution.success && attribution.decrypted) {
        const campaignId = attribution.decrypted.campaign_group_id || attribution.decrypted.campaign_id;
        if (campaignId) {
          targetObject.campaignId = campaignId;
        }
        targetObject.installReferrer = attribution.parsed;
        targetObject.facebookAttribution = attribution.decrypted;
        return attribution;
      }
    }
  } catch (attrErr) {
    console.error(`${context} attribution error:`, attrErr.message);
  }
  return null;
}

// IP bilgisi alma fonksiyonu
async function getIpInfo(ip, countryCode) {
  try {


    // Clean and normalize IP address
    let cleanIp = ip;

    // Handle IPv4-mapped IPv6 addresses (::ffff:x.x.x.x)
    if (ip && ip.startsWith('::ffff:')) {
      cleanIp = ip.substring(7); // Remove ::ffff: prefix

    }

    // Skip localhost IPs (both IPv4 and IPv6 formats)
    const localhostIps = ['::1', '127.0.0.1', 'localhost', '0.0.0.0', '::'];
    if (localhostIps.includes(cleanIp) || cleanIp.startsWith('127.') || cleanIp.startsWith('192.168.') || cleanIp.startsWith('10.') || cleanIp.startsWith('172.')) {
      return {
        country: 'Local',
        city: 'Local',
        isp: 'Local Development',
        query: cleanIp,
        countryLocale: 'en'
      };
    }

    // Validate IP format
    const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
    const ipv6Regex = /^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/;

    if (!ipv4Regex.test(cleanIp) && !ipv6Regex.test(cleanIp)) {
      return {
        country: 'Unknown',
        city: 'Unknown',
        isp: 'Invalid IP Format',
        query: cleanIp,
        countryLocale: 'en'
      };
    }


    const res = await axios.get(`http://ip-api.com/json/${cleanIp}`, {
      timeout: 5000 // 5 second timeout
    });



    if (res.data && res.data.status === 'success') {
      const cc = (countryCode && String(countryCode)) || res.data.countryCode || '';
      const countryLocale = mapCountryToLocale(cc);
      return {
        country: res.data.country || 'Unknown',
        city: res.data.city || 'Unknown',
        isp: res.data.org || res.data.isp || 'Unknown',
        query: res.data.query || cleanIp,
        countryLocale
      };
    } else if (res.data && res.data.status === 'fail') {

      return {
        country: 'Unknown',
        city: 'Unknown',
        isp: `API Error: ${res.data.message}`,
        query: cleanIp,
        countryLocale: mapCountryToLocale(countryCode)
      };
    }

    return null;
  } catch (err) {
    console.error('IP info fetch error:', err.message);
    return {
      country: 'Unknown',
      city: 'Unknown',
      isp: 'Fetch Error',
      query: ip,
      countryLocale: mapCountryToLocale(countryCode)
    };
  }
}

// Rate limiting for auth endpoints
const authLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200, // 5 attempts per window
  message: 'Too many authentication attempts, please try again later.',
});

// Use validation schemas from validation middleware
// These will be referenced by string name in validateInput()

/**
 * @swagger
 * components:
 *   schemas:
 *     LoginRequest:
 *       type: object
 *       required:
 *         - email
 *         - password
 *       properties:
 *         email:
 *           type: string
 *           format: email
 *           example: "user@example.com"
 *         password:
 *           type: string
 *           minLength: 6
 *           example: "password123"
 *         deviceId:
 *           type: string
 *           example: "device_123456"
 *         pushToken:
 *           type: string
 *           example: "fcm_token_here"
 *     
 *     RegisterRequest:
 *       type: object
 *       required:
 *         - email
 *         - password
 *         - name
 *       properties:
 *         email:
 *           type: string
 *           format: email
 *           example: "newuser@example.com"
 *         password:
 *           type: string
 *           minLength: 6
 *           example: "password123"
 *         name:
 *           type: string
 *           example: "John Doe"
 *         birthDate:
 *           type: string
 *           format: date
 *           example: "1995-05-15"
 *         gender:
 *           type: string
 *           enum: [male, female, other]
 *           example: "male"
 *         deviceId:
 *           type: string
 *           example: "device_123456"
 *         pushToken:
 *           type: string
 *           example: "fcm_token_here"
 *     
 *     AuthResponse:
 *       type: object
 *       properties:
 *         success:
 *           type: boolean
 *           example: true
 *         message:
 *           type: string
 *           example: "Login successful"
 *         data:
 *           type: object
 *           properties:
 *             user:
 *               $ref: '#/components/schemas/User'
 *             accessToken:
 *               type: string
 *               example: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *             refreshToken:
 *               type: string
 *               example: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 */

/**
 * @swagger
 * /api/auth/register:
 *   post:
 *     summary: Register a new user
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/RegisterRequest'
 *     responses:
 *       201:
 *         description: User registered successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AuthResponse'
 *       400:
 *         description: Bad request - User already exists or validation error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */

// @route   POST /api/auth/register
// @desc    Register a new user
// @access  Public
router.post('/register', authLimiter, validateInput('register'), async (req, res) => {
  try {
    const { email, password, name, birthDate, gender, deviceId, pushToken, deviceLocale, deviceCountry, referrer } = req.body;

    // Check if user already exists
    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: 'User already exists with this email',
      });
    }

    // Generate deviceId if not provided
    const finalDeviceId = deviceId || `device_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    // Check if device ID is already used by another user
    if (deviceId) {
      const existingDeviceUser = await User.findOne({ deviceId: deviceId });
      if (existingDeviceUser) {
        return res.status(400).json({
          success: false,
          message: 'Bu cihazdan zaten bir hesap oluşturulmuş. Lütfen mevcut hesabınızla giriş yapın.',
          code: 'DEVICE_ALREADY_REGISTERED'
        });
      }
    }

    // Create user data object
    const userData = {
      email: email.toLowerCase(),
      password,
      name: name.trim(),
      deviceId: finalDeviceId,
      pushToken,
      deviceLocale: deviceLocale,
      deviceCountry: deviceCountry,
      referrer: referrer,
      profileSetupStep: 1,
    };

    // Only add gender if provided
    if (gender) {
      userData.gender = gender;
    }

    // Only add birthDate and age if birthDate is provided
    if (birthDate) {
      userData.birthDate = new Date(birthDate);
      userData.age = Math.floor((new Date() - new Date(birthDate)) / (365.25 * 24 * 60 * 60 * 1000));
    }

    // Don't initialize location field - it will be set when user provides location
    // This prevents MongoDB geo index errors with empty coordinates


    // Get IP information
    const clientIp = req.ip || req.connection.remoteAddress || req.socket.remoteAddress || (req.connection.socket ? req.connection.socket.remoteAddress : null);

    const ipInfo = await getIpInfo(clientIp, deviceCountry);
    if (ipInfo) {
      userData.ipInfo = ipInfo;
    }

    // Attempt to process Facebook install referrer for attribution before save
    await handleFacebookAttribution(referrer, userData, 'Register');

    // Create new user
    const user = new User(userData);

    await user.save();

    // Generate tokens
    const { accessToken, refreshToken } = generateTokens(user._id);

    // Update user with refresh token
    user.refreshToken = refreshToken;
    await user.save({ validateBeforeSave: false });

    // If campaignId was attributed, update metrics
    try {
      if (user.campaignId) {
        await FacebookCampaign.updateCampaignMetrics(user.campaignId);
      }
    } catch (metricErr) {
      console.error('Register campaign metrics update error:', metricErr.message);
    }

    // Remove sensitive data
    const userResponse = user.toObject();
    delete userResponse.password;
    delete userResponse.refreshToken;

    // Send welcome notification to new user
    try {
      await sendWelcomeNotification(user);
    } catch (notificationError) {
      console.error('Welcome notification error:', notificationError);
      // Don't fail registration if notification fails
    }

    // Create registration triggers for automated follow-ups
    try {
      await triggerService.createUserRegistrationTriggers(user._id);

    } catch (triggerError) {
      console.error('Registration triggers error:', triggerError);
      // Don't fail registration if trigger creation fails
    }

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      data: {
        user: userResponse,
        accessToken,
        refreshToken,
      },
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during registration',
    });
  }
});

/**
 * @swagger
 * /api/auth/login:
 *   post:
 *     summary: Login user
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoginRequest'
 *     responses:
 *       200:
 *         description: Login successful
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AuthResponse'
 *       401:
 *         description: Invalid credentials
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Account suspended
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */

// @route   POST /api/auth/login
// @desc    Login user
// @access  Public
router.post('/login', authLimiter, validateInput('login'), async (req, res) => {
  try {
    const { email, password, deviceId, pushToken, deviceLocale, deviceCountry, referrer, platform = 'android' } = req.body;

    // Find user by email
    const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    // Check if account is suspended
    if (user.accountStatus === 'suspended') {
      return res.status(403).json({
        success: false,
        message: 'Account is suspended. Please contact support.',
      });
    }

    // Check if account is deleted
    if (user.accountStatus === 'deleted') {
      const deletionDate = new Date(user.deletedAt);
      const now = new Date();
      const diffTime = Math.abs(now - deletionDate);
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

      if (diffDays > 7) {
        return res.status(403).json({
          success: false,
          message: 'Account has been permanently deleted.',
        });
      }
      // If less than 7 days, allow login. Frontend will handle the UI.
    }

    // Check password
    const isPasswordValid = await user.correctPassword(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    // Update device info and last active
    if (deviceId) user.deviceId = deviceId;
    if (pushToken) user.pushToken = pushToken;
    if (deviceLocale) user.deviceLocale = deviceLocale;
    if (deviceCountry) user.deviceCountry = deviceCountry;
    if (referrer) user.referrer = referrer;
    if (platform) user.platform = platform;
    user.lastSeen = new Date();
    user.isOnline = true;

    // Attempt to process Facebook install referrer for attribution
    await handleFacebookAttribution(referrer, user, 'Login');

    // Get and update IP information
    const clientIp = req.ip || req.connection.remoteAddress || req.socket.remoteAddress || (req.connection.socket ? req.connection.socket.remoteAddress : null);

    const ipInfo = await getIpInfo(clientIp, deviceCountry);

    if (ipInfo) {
      user.ipInfo = ipInfo;
    }

    // Generate tokens
    const { accessToken, refreshToken } = generateTokens(user._id);
    user.refreshToken = refreshToken;

    await user.save({ validateBeforeSave: false });

    // If campaignId was attributed, update metrics
    try {
      if (user.campaignId) {
        await FacebookCampaign.updateCampaignMetrics(user.campaignId);
      }
    } catch (metricErr) {
      console.error('Login campaign metrics update error:', metricErr.message);
    }

    // Remove sensitive data
    const userResponse = user.toObject();
    delete userResponse.password;
    delete userResponse.refreshToken;

    res.json({
      success: true,
      message: 'Login successful',
      data: {
        user: userResponse,
        accessToken,
        refreshToken,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during login',
    });
  }
});

// @route   POST /api/auth/google
// @desc    Google OAuth login
// @access  Public
router.post('/google', authLimiter, async (req, res) => {
  try {
    const { idToken, accessToken: googleAccessToken, deviceId, pushToken, deviceLocale, deviceCountry, referrer, platform = 'android' } = req.body;

    let googleId, email, name, picture;

    if (idToken && idToken.trim() !== '') {
      // Verify Google ID token
      const ticket = await googleClient.verifyIdToken({
        idToken,
        audience: process.env.GOOGLE_CLIENT_ID,
      });

      const payload = ticket.getPayload();
      ({ sub: googleId, email, name, picture } = payload);
      // Get high quality profile picture by modifying the URL
      picture = picture ? picture.replace(/=s\d+/, '=s400') : picture;
    } else if (googleAccessToken && googleAccessToken.trim() !== '') {
      // Use access token to get user info from Google API
      const response = await axios.get(`https://www.googleapis.com/oauth2/v2/userinfo?access_token=${googleAccessToken}`);
      const userInfo = response.data;
      googleId = userInfo.id;
      email = userInfo.email;
      name = userInfo.name;

      // Get high quality profile picture by modifying the URL
      picture = userInfo.picture ? userInfo.picture.replace(/=s\d+/, '=s400') : userInfo.picture;
    } else {
      return res.status(400).json({
        success: false,
        message: 'Google ID token or access token is required',
      });
    }


    // Get IP information
    const clientIp = req.ip || req.connection.remoteAddress || req.socket.remoteAddress || (req.connection.socket ? req.connection.socket.remoteAddress : null);

    const ipInfo = await getIpInfo(clientIp);

    // Find or create user atomically to prevent parallel save errors
    let user = await User.findOne({
      $or: [
        { googleId },
        { email: email.toLowerCase() },
      ],
    });

    let accessToken, refreshToken;

    if (user) {
      // Generate tokens first
      const tokens = generateTokens(user._id);
      accessToken = tokens.accessToken;
      refreshToken = tokens.refreshToken;



      // Update existing user atomically
      const updateData = {
        refreshToken,
        lastActive: new Date(),
        isOnline: true,
      };

      if (!user.googleId) updateData.googleId = googleId;
      if (picture && (!user.profileImages || user.profileImages.length === 0)) {
        updateData.profileImages = [picture];
      } else if (picture && user.profileImages && user.profileImages.length > 0) {
        // Check if Google picture already exists in profileImages to prevent duplicates
        if (!user.profileImages.includes(picture)) {
          updateData.profileImages = [...user.profileImages, picture];
        }
      }
      if (deviceId) updateData.deviceId = deviceId;
      if (pushToken) updateData.pushToken = pushToken;
      if (deviceLocale) updateData.deviceLocale = deviceLocale;
      if (deviceCountry) updateData.deviceCountry = deviceCountry;
      if (referrer) updateData.referrer = referrer;
      if (ipInfo) updateData.ipInfo = ipInfo;
      if (platform) updateData.platform = platform;

      await handleFacebookAttribution(referrer, updateData, 'Google login');

      user = await User.findByIdAndUpdate(
        user._id,
        updateData,
        { new: true, runValidators: false }
      );

      // Check if account is suspended
      if (user.accountStatus === 'suspended') {
        return res.status(403).json({
          success: false,
          message: 'Account is suspended. Please contact support.',
        });
      }

      // Check if account is deleted
      if (user.accountStatus === 'deleted') {
        const deletionDate = new Date(user.deletedAt);
        const now = new Date();
        const diffTime = Math.abs(now - deletionDate);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

        if (diffDays > 7) {
          return res.status(403).json({
            success: false,
            message: 'Account has been permanently deleted.',
          });
        }
        // If less than 7 days, allow login. Frontend will handle the UI.
      }
    } else {
      // Check if device ID is already used by another user (for new Google users)
      if (deviceId) {
        const existingDeviceUser = await User.findOne({ deviceId: deviceId });
        if (existingDeviceUser) {
          return res.status(400).json({
            success: false,
            message: 'Bu cihazdan zaten bir hesap oluşturulmuş. Lütfen mevcut hesabınızla giriş yapın.',
            code: 'DEVICE_ALREADY_REGISTERED'
          });
        }
      }

      // Create new user
      const userData = {
        email: email.toLowerCase(),
        name,
        googleId,
        profileImages: picture ? [picture] : [],
        deviceId,
        deviceCountry,
        deviceLocale,
        referrer, ipInfo,
        pushToken,
        platform,
        // isVerified: true, // Google accounts are pre-verified
        profileSetupStep: 1,
      };

      // Attempt to process Facebook install referrer before save
      await handleFacebookAttribution(referrer, userData, 'Google new user');

      if (ipInfo) {
        userData.ipInfo = ipInfo;
      }

      user = new User(userData);

      // Generate tokens
      const tokens = generateTokens(user._id);
      accessToken = tokens.accessToken;
      refreshToken = tokens.refreshToken;
      user.refreshToken = refreshToken;

      await user.save({ validateBeforeSave: false });

      // If campaignId was attributed, update metrics
      try {
        if (user.campaignId) {
          await FacebookCampaign.updateCampaignMetrics(user.campaignId);
        }
      } catch (metricErr) {
        console.error('Google campaign metrics update error:', metricErr.message);
      }

      // Send welcome notification to new user
      try {
        await sendWelcomeNotification(user);
      } catch (notificationError) {
        console.error('Welcome notification error:', notificationError);
        // Don't fail login if notification fails
      }
      // Create registration triggers for automated follow-ups
      try {
        await triggerService.createUserRegistrationTriggers(user._id);

      } catch (triggerError) {
        console.error('Google registration triggers error:', triggerError);
        // Don't fail login if trigger creation fails
      }
    }

    // Remove sensitive data
    const userResponse = user.toObject();
    delete userResponse.password;
    delete userResponse.refreshToken;

    res.json({
      success: true,
      message: 'Google login successful',
      data: {
        user: userResponse,
        accessToken,
        refreshToken,
      },
    });
  } catch (error) {
    console.error('Google login error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during Google login',
    });
  }
});

// @route   POST /api/auth/apple
// @desc    Apple Sign In
// @access  Public
router.post('/apple', authLimiter, async (req, res) => {
  try {
    const { identityToken, user: appleUser, deviceId, pushToken, deviceLocale, deviceCountry, referrer, platform = 'ios' } = req.body;

    if (!identityToken) {
      return res.status(400).json({
        success: false,
        message: 'Apple identity token is required',
      });
    }

    // Redact token in logs and log aud/iss for debugging
    const redactedToken = `${identityToken.slice(0, 16)}...${identityToken.slice(-16)}`;
    const decodedAppleToken = jwt.decode(identityToken);


    // Verify Apple token
    // IMPORTANT: audience must match the token's `aud` claim.
    // For native iOS, this is typically your app's Bundle ID.
    // For web, it is your Service ID.
    const allowedAudiences = [
      process.env.APPLE_CLIENT_ID,       // e.g. your iOS bundle id or service id
      process.env.APPLE_SERVICE_ID,      // optional: if you also support web sign-in
      process.env.APPLE_BUNDLE_ID,       // optional: sometimes named differently in env
    ].filter(Boolean);

    if (!allowedAudiences.length) {
      console.error('Apple Sign-In config error: No audience configured. Set APPLE_CLIENT_ID (and optionally APPLE_SERVICE_ID/APPLE_BUNDLE_ID).');
      return res.status(500).json({
        success: false,
        message: 'Apple Sign-In misconfigured on server: missing audience configuration.',
      });
    }

    const appleData = await appleSignin.verifyIdToken(identityToken, {
      audience: allowedAudiences, // accept any of the configured client IDs
      issuer: 'https://appleid.apple.com',
      ignoreExpiration: false,
    });

    const { sub: appleId, email } = appleData;
    const name = appleUser?.name ? `${appleUser.name.firstName} ${appleUser.name.lastName}` : 'Apple User';

    // Find or create user
    let user = await User.findOne({
      $or: [
        { appleId },
        { email: email?.toLowerCase() },
      ],
    });

    if (user) {
      // Update existing user
      if (!user.appleId) user.appleId = appleId;
      if (deviceId) user.deviceId = deviceId;
      if (pushToken) user.pushToken = pushToken;
      if (deviceLocale) user.deviceLocale = deviceLocale;
      if (deviceCountry) user.deviceCountry = deviceCountry;
      if (referrer) user.referrer = referrer;
      if (platform) user.platform = platform;
      // Ensure we do not start multiple saves in parallel
      await user.updateLastActive();
      user.isOnline = true;

      // Attempt to process Facebook install referrer for attribution
      await handleFacebookAttribution(referrer, user, 'Apple login');

      // Check if account is suspended
      if (user.accountStatus === 'suspended') {
        return res.status(403).json({
          success: false,
          message: 'Account is suspended. Please contact support.',
        });
      }

      // Check if account is deleted
      if (user.accountStatus === 'deleted') {
        const deletionDate = new Date(user.deletedAt);
        const now = new Date();
        const diffTime = Math.abs(now - deletionDate);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

        if (diffDays > 7) {
          return res.status(403).json({
            success: false,
            message: 'Account has been permanently deleted.',
          });
        }
        // If less than 7 days, allow login. Frontend will handle the UI.
      }
    } else {
      // Check if device ID is already used by another user (for new Apple users)
      if (deviceId) {
        const existingDeviceUser = await User.findOne({ deviceId: deviceId });
        if (existingDeviceUser) {
          return res.status(400).json({
            success: false,
            message: 'Bu cihazdan zaten bir hesap oluşturulmuş. Lütfen mevcut hesabınızla giriş yapın.',
            code: 'DEVICE_ALREADY_REGISTERED'
          });
        }
      }

      // Get IP information for new user
      const clientIp = req.ip || req.connection.remoteAddress || req.socket.remoteAddress || (req.connection.socket ? req.connection.socket.remoteAddress : null);
      const ipInfo = await getIpInfo(clientIp, deviceCountry);

      // Create new user
      const userData = {
        email: email?.toLowerCase(),
        name,
        appleId,
        deviceId,
        pushToken,
        deviceLocale,
        deviceCountry,
        referrer, ipInfo,
        platform,
        // isVerified: true, // Apple accounts are pre-verified
        profileSetupStep: 1,
      };

      // Attempt to process Facebook install referrer before save
      await handleFacebookAttribution(referrer, userData, 'Apple new user');

      if (ipInfo) {
        userData.ipInfo = ipInfo;
      }

      user = new User(userData);

      // Send welcome notification to new user
      try {
        await sendWelcomeNotification(user);
      } catch (notificationError) {
        console.error('Welcome notification error:', notificationError);
        // Don't fail login if notification fails
      }

      // Create registration triggers for automated follow-ups
      try {
        await triggerService.createUserRegistrationTriggers(user._id);

      } catch (triggerError) {
        console.error('Apple registration triggers error:', triggerError);
        // Don't fail login if trigger creation fails
      }
    }

    // Generate tokens
    const { accessToken, refreshToken } = generateTokens(user._id);
    user.refreshToken = refreshToken;

    await user.save({ validateBeforeSave: false });

    // If campaignId was attributed, update metrics
    try {
      if (user.campaignId) {
        await FacebookCampaign.updateCampaignMetrics(user.campaignId);
      }
    } catch (metricErr) {
      console.error('Apple campaign metrics update error:', metricErr.message);
    }

    // Remove sensitive data
    const userResponse = user.toObject();
    delete userResponse.password;
    delete userResponse.refreshToken;

    res.json({
      success: true,
      message: 'Apple login successful',
      data: {
        user: userResponse,
        accessToken,
        refreshToken,
      },
    });
  } catch (error) {
    console.error('Apple login error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during Apple login',
    });
  }
});

// @route   POST /api/auth/refresh
// @desc    Refresh access token
// @access  Public
router.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(401).json({
        success: false,
        message: 'Refresh token is required',
      });
    }

    // Verify refresh token
    const decoded = verifyRefreshToken(refreshToken);
    if (!decoded) {
      return res.status(401).json({
        success: false,
        message: 'Invalid refresh token',
      });
    }

    // Find user and verify refresh token
    const user = await User.findById(decoded.userId);
    if (!user || user.refreshToken !== refreshToken) {
      return res.status(401).json({
        success: false,
        message: 'Invalid refresh token',
      });
    }

    // Generate new tokens
    const { accessToken, refreshToken: newRefreshToken } = generateTokens(user._id);
    user.refreshToken = newRefreshToken;
    await user.save({ validateBeforeSave: false });

    res.json({
      success: true,
      data: {
        accessToken,
        refreshToken: newRefreshToken,
      },
    });
  } catch (error) {
    console.error('Token refresh error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during token refresh',
    });
  }
});

// @route   POST /api/auth/logout
// @desc    Logout user
// @access  Private
router.post('/logout', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (user) {
      user.refreshToken = null;
      user.isOnline = false;
      await user.save({ validateBeforeSave: false });
    }

    res.json({
      success: true,
      message: 'Logout successful',
    });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during logout',
    });
  }
});

// @route   POST /api/auth/forgot-password
// @desc    Send password reset email
// @access  Public
router.post('/forgot-password', authLimiter, async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({
        success: false,
        message: 'Email is required',
      });
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      // Don't reveal if email exists or not
      return res.json({
        success: true,
        message: 'If an account with that email exists, a password reset link has been sent.',
      });
    }

    // Generate reset token
    const resetToken = jwt.sign(
      { userId: user._id, type: 'password_reset' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    // Save reset token
    user.passwordResetToken = resetToken;
    user.passwordResetExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await user.save({ validateBeforeSave: false });

    // Send reset email
    const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${resetToken}`;
    await notificationService.sendEmail(
      user.email,
      'Password Reset - speedy',
      'password-reset',
      {
        name: user.name,
        resetUrl,
      }
    );

    res.json({
      success: true,
      message: 'If an account with that email exists, a password reset link has been sent.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during password reset request',
    });
  }
});

// @route   POST /api/auth/reset-password
// @desc    Reset password with token
// @access  Public
router.post('/reset-password', authLimiter, async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    if (!token || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Token and new password are required',
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters long',
      });
    }

    // Verify reset token
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired reset token',
      });
    }

    // Find user and verify token
    const user = await User.findById(decoded.userId);
    if (!user || user.passwordResetToken !== token || user.passwordResetExpires < new Date()) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired reset token',
      });
    }

    // Update password
    user.password = newPassword;
    user.passwordResetToken = null;
    user.passwordResetExpires = null;
    user.refreshToken = null; // Invalidate all sessions
    await user.save();

    res.json({
      success: true,
      message: 'Password reset successful',
    });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during password reset',
    });
  }
});

// @route   GET /api/auth/me
// @desc    Get current user
// @access  Private
router.get('/me', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password -refreshToken');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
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
      } catch (_) { }
      user.subscribeStatus = finalProductId || 'None';
      user.subscription = { subscriptions: subsData, purchases: purchasesData };
      await user.save({ validateBeforeSave: false });
    } catch (e) { }

    res.json({
      success: true,
      data: { user },
    });
  } catch (error) {
    console.error('Get current user error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
});

// @route   DELETE /api/auth/account
// @desc    Delete user account
// @access  Private
router.delete('/account', auth, async (req, res) => {
  try {
    const { password } = req.body;
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Verify password for email/password accounts
    // Skip if user has googleId or appleId (social login)
    const isSocialLogin = user.googleId || user.appleId;

    if (!isSocialLogin && user.password) {
      if (!password) {
        return res.status(400).json({
          success: false,
          message: 'Password is required',
        });
      }

      const isMatch = await user.comparePassword(password);
      if (!isMatch) {
        return res.status(401).json({
          success: false,
          message: 'Invalid password',
        });
      }
    }

    // Soft delete - mark as deleted instead of removing
    user.accountStatus = 'deleted';
    user.deletedAt = new Date();
    user.refreshToken = null;
    await user.save({ validateBeforeSave: false });

    res.json({
      success: true,
      message: 'Account deleted successfully',
    });
  } catch (error) {
    console.error('Delete account error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during account deletion',
    });
  }
});

// @route   POST /api/auth/cancel-deletion
// @desc    Cancel account deletion
// @access  Private
router.post('/cancel-deletion', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    if (user.accountStatus !== 'deleted') {
      return res.status(400).json({
        success: false,
        message: 'Account is not in deletion process',
      });
    }

    user.accountStatus = 'active';
    user.deletedAt = null;
    await user.save({ validateBeforeSave: false });

    res.json({
      success: true,
      message: 'Account deletion cancelled successfully',
      data: { user }
    });
  } catch (error) {
    console.error('Cancel deletion error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during cancellation',
    });
  }
});



module.exports = router;
