const Joi = require('joi');

// Custom validation schemas
const schemas = {
  // User registration schema
  register: Joi.object({
    name: Joi.string().min(2).max(50).required().messages({
      'string.min': 'Name must be at least 2 characters long',
      'string.max': 'Name cannot exceed 50 characters',
      'any.required': 'Name is required',
    }),
    email: Joi.string().email().required().messages({
      'string.email': 'Please provide a valid email address',
      'any.required': 'Email is required',
    }),
    password: Joi.string().min(6).required().messages({
      'string.min': 'Password must be at least 6 characters long',
      // 'string.pattern.base': 'Password must contain at least one lowercase letter, one uppercase letter, one number, and one special character',
      'any.required': 'Password is required',
    }),
    // password: Joi.string().min(8).pattern(new RegExp('^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[!@#\$%\^&\*])')).required().messages({
    //   'string.min': 'Password must be at least 6 characters long',
    //   // 'string.pattern.base': 'Password must contain at least one lowercase letter, one uppercase letter, one number, and one special character',
    //   'any.required': 'Password is required',
    // }),
    birthDate: Joi.date().max('now').optional().messages({
      'date.max': 'Birth date cannot be in the future',
    }),
    gender: Joi.string().valid('male', 'female', 'non-binary', 'other').optional().messages({
      'any.only': 'Gender must be one of: male, female, non-binary, other',
    }),
    deviceId: Joi.string().optional().messages({
      'string.base': 'Device ID must be a string',
    }),
    deviceLocale: Joi.string().optional(),
    deviceCountry: Joi.string().optional(),
    referrer: Joi.string().optional(),
    pushToken: Joi.string().optional().messages({
      'string.base': 'Push token must be a string',
    }),
    deviceInfo: Joi.object({
      deviceId: Joi.string(),
      platform: Joi.string().valid('ios', 'android', 'web'),
      version: Joi.string(),
      model: Joi.string(),
    }).optional(),
  }),

  // User login schema
  login: Joi.object({
    email: Joi.string().email().required().messages({
      'string.email': 'Please provide a valid email address',
      'any.required': 'Email is required',
    }),
    password: Joi.string().required().messages({
      'any.required': 'Password is required',
    }),
    deviceId: Joi.string().optional(),
    deviceLocale: Joi.string().optional(),
    deviceCountry: Joi.string().optional(),
    referrer: Joi.string().optional(),
    pushToken: Joi.string().optional(),
    deviceInfo: Joi.object({
      deviceId: Joi.string(),
      platform: Joi.string().valid('ios', 'android', 'web'),
      version: Joi.string(),
      model: Joi.string(),
    }).optional(),
  }),

  // Profile update schema
  profileUpdate: Joi.object({
    name: Joi.string().min(2).max(50).optional(),
    bio: Joi.string().max(500).optional(),
    height: Joi.number().min(100).max(250).optional(),
    zodiac: Joi.string().optional(),
    interests: Joi.array().items(Joi.string().max(50)).max(20).optional(),
    profileImages: Joi.array().items(Joi.string().uri()).max(6).optional(),
    location: Joi.object({
      type: Joi.string().valid('Point').default('Point'),
      coordinates: Joi.array().items(Joi.number()).length(2).required(),
      city: Joi.string().max(100),
      country: Joi.string().max(100),
    }).optional(),
    preferences: Joi.object({
      ageRange: Joi.object({
        min: Joi.number().min(18).max(100),
        max: Joi.number().min(18).max(100),
      }),
      maxDistance: Joi.number().min(1).max(500),
      interestedIn: Joi.array().items(Joi.string().valid('male', 'female', 'non-binary', 'other')),
      pushNotifications: Joi.boolean(),
      emailNotifications: Joi.boolean(),
      showOnlineStatus: Joi.boolean(),
      showDistance: Joi.boolean(),
    }).optional(),
  }),

  // Message schema
  message: Joi.object({
    matchId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required().messages({
      'string.pattern.base': 'Invalid match ID format',
      'any.required': 'Match ID is required',
    }),
    content: Joi.string().min(1).max(1000).required().messages({
      'string.min': 'Message cannot be empty',
      'string.max': 'Message cannot exceed 1000 characters',
      'any.required': 'Message content is required',
    }),
    messageType: Joi.string().valid('text', 'image', 'emoji', 'gif', 'voice', 'video', 'file', 'location').default('text'),
    replyTo: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).optional(),
  }),

  // Location update schema
  locationUpdate: Joi.object({
    coordinates: Joi.array().items(Joi.number()).length(2).required().messages({
      'array.length': 'Coordinates must contain exactly 2 numbers [longitude, latitude]',
      'any.required': 'Coordinates are required',
    }),
    city: Joi.string().max(100).optional(),
    country: Joi.string().max(100).optional(),
  }),

  // Report user schema
  reportUser: Joi.object({
    reportedUserId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required(),
    reason: Joi.string().valid(
      'inappropriate_messages', 'harassment', 'fake_profile',
      'spam', 'inappropriate_photos', 'other'
    ).required(),
    description: Joi.string().max(1000).allow(null, '').optional(),
    matchId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).optional(),
  }),

  // Password reset schema
  passwordReset: Joi.object({
    email: Joi.string().email().required().messages({
      'string.email': 'Please provide a valid email address',
      'any.required': 'Email is required',
    }),
  }),

  // Password change schema
  passwordChange: Joi.object({
    currentPassword: Joi.string().required().messages({
      'any.required': 'Current password is required',
    }),
    newPassword: Joi.string().min(8).pattern(new RegExp('^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[!@#\$%\^&\*])')).required().messages({
      'string.min': 'New password must be at least 8 characters long',
      'string.pattern.base': 'New password must contain at least one lowercase letter, one uppercase letter, one number, and one special character',
      'any.required': 'New password is required',
    }),
  }),

  // Quiz submission schema
  quizSubmission: Joi.object({
    quizVersion: Joi.string().required(),
    quizType: Joi.string().valid('personality', 'compatibility', 'lifestyle', 'values').required(),
    answers: Joi.array().items(
      Joi.object({
        questionId: Joi.string().required(),
        questionText: Joi.string().required(),
        answer: Joi.string().required(),
        answerText: Joi.string().optional(),
        weight: Joi.number().min(0).max(10).default(1),
        category: Joi.string().default('general'),
      })
    ).min(1).required(),
    durationSeconds: Joi.number().min(0).optional(),
    sessionId: Joi.string().optional(),
    deviceInfo: Joi.object({
      platform: Joi.string(),
      version: Joi.string(),
      model: Joi.string(),
    }).optional(),
  }),

  // Notification settings schema
  notificationSettings: Joi.object({
    pushNotifications: Joi.boolean().optional(),
    emailNotifications: Joi.boolean().optional(),
    matchNotifications: Joi.boolean().optional(),
    messageNotifications: Joi.boolean().optional(),
    likeNotifications: Joi.boolean().optional(),
    systemNotifications: Joi.boolean().optional(),
    marketingNotifications: Joi.boolean().optional(),
    quietHours: Joi.object({
      enabled: Joi.boolean(),
      startTime: Joi.string().pattern(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/),
      endTime: Joi.string().pattern(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/),
    }).optional(),
  }),

  // Admin user update schema
  adminUserUpdate: Joi.object({
    isActive: Joi.boolean().optional(),
    isVerified: Joi.boolean().optional(),
    role: Joi.string().valid('user', 'moderator', 'admin').optional(),
    reason: Joi.string().max(500).optional(),
  }),

  // Prompt schemas
  createPrompt: Joi.object({
    title: Joi.string().min(3).max(200).required().messages({
      'string.min': 'Prompt title must be at least 3 characters long',
      'string.max': 'Prompt title cannot exceed 200 characters',
      'any.required': 'Prompt title is required',
    }),
    text: Joi.string().min(10).max(5000).required().messages({
      'string.min': 'Prompt text must be at least 10 characters long',
      'string.max': 'Prompt text cannot exceed 5000 characters',
      'any.required': 'Prompt text is required',
    }),
    locale: Joi.string().valid('en', 'tr', 'es', 'fr', 'de', 'it', 'pt', 'ru', 'ar', 'zh', 'ka').required().messages({
      'any.only': 'Locale must be one of: en, tr, es, fr, de, it, pt, ru, ar, zh,ka',
      'any.required': 'Locale is required',
    }),
    seconds: Joi.number().min(1).max(300).optional().messages({
      'number.min': 'Seconds must be at least 1',
      'number.max': 'Seconds cannot exceed 300 (5 minutes)',
    }),
    userId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).allow(null).optional(),
    isActive: Joi.boolean().default(true),
    category: Joi.string().max(50).optional(),
    tags: Joi.array().items(Joi.string().max(30)).max(10).optional(),
    allowBlock: Joi.boolean().default(false),
    allowVoice: Joi.boolean().default(false),
    voiceId: Joi.string().max(100).allow('').optional(),
    voiceModelId: Joi.string().max(100).allow('').optional(),
  }),

  updatePrompt: Joi.object({
    title: Joi.string().min(3).max(200).optional().messages({
      'string.min': 'Prompt title must be at least 3 characters long',
      'string.max': 'Prompt title cannot exceed 200 characters',
    }),
    text: Joi.string().min(10).max(5000).optional().messages({
      'string.min': 'Prompt text must be at least 10 characters long',
      'string.max': 'Prompt text cannot exceed 5000 characters',
    }),
    locale: Joi.string().valid('en', 'tr', 'es', 'fr', 'de', 'it', 'pt', 'ru', 'ar', 'zh', 'ka').optional().messages({
      'any.only': 'Locale must be one of: en, tr, es, fr, de, it, pt, ru, ar, zh,ka',
    }),
    seconds: Joi.number().min(1).max(300).optional().messages({
      'number.min': 'Seconds must be at least 1',
      'number.max': 'Seconds cannot exceed 300 (5 minutes)',
    }),
    userId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).allow(null).optional(),
    isActive: Joi.boolean().optional(),
    category: Joi.string().max(50).optional(),
    tags: Joi.array().items(Joi.string().max(30)).max(10).optional(),
    allowBlock: Joi.boolean().optional(),
    allowVoice: Joi.boolean().optional(),
    voiceId: Joi.string().max(100).allow('').optional(),
    voiceModelId: Joi.string().max(100).allow('').optional(),
  }),
};

// Generic validation middleware factory
const validateInput = (schema) => {
  return (req, res, next) => {
    console.log(req.body)
    // Determine which schema to use
    let validationSchema;

    if (typeof schema === 'string') {
      validationSchema = schemas[schema];
    } else if (schema && typeof schema === 'object') {
      // Try to use the schema directly first
      try {
        // Test if it's already a Joi schema by trying to validate with it
        schema.validate({});
        validationSchema = schema;
      } catch (err) {
        // If it fails, try to convert it to a Joi schema
        try {
          validationSchema = Joi.object(schema);
        } catch (conversionErr) {
          return res.status(500).json({
            success: false,
            message: 'Invalid validation schema configuration',
          });
        }
      }
    } else {
      return res.status(500).json({
        success: false,
        message: 'Invalid validation schema configuration',
      });
    }

    if (!validationSchema) {
      return res.status(500).json({
        success: false,
        message: 'Validation schema not found',
      });
    }


    // Validate request body
    const { error, value } = validationSchema.validate(req.body, {
      abortEarly: false, // Return all validation errors
      stripUnknown: true, // Remove unknown fields
      convert: true, // Convert types when possible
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



    // Replace req.body with validated and sanitized data
    req.body = value;
    next();
  };
};

// Validate query parameters
const validateQuery = (schema) => {
  return (req, res, next) => {
    let validationSchema;

    if (typeof schema === 'string') {
      validationSchema = schemas[schema];
    } else if (schema && typeof schema === 'object' && (schema.isJoi || schema._type || schema.type === 'object')) {
      validationSchema = schema;
    } else if (typeof schema === 'object') {
      validationSchema = Joi.object(schema);
    } else {
      return res.status(500).json({
        success: false,
        message: 'Invalid validation schema configuration',
      });
    }

    const { error, value } = validationSchema.validate(req.query, {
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
        message: 'Query validation failed',
        errors,
      });
    }

    req.query = value;
    next();
  };
};

// Validate URL parameters
const validateParams = (schema) => {
  return (req, res, next) => {
    let validationSchema;

    if (schema && typeof schema === 'object' && (schema.isJoi || schema._type || schema.type === 'object')) {
      validationSchema = schema;
    } else if (typeof schema === 'object') {
      validationSchema = Joi.object(schema);
    } else {
      return res.status(500).json({
        success: false,
        message: 'Invalid validation schema configuration',
      });
    }

    const { error, value } = validationSchema.validate(req.params, {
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
        message: 'Parameter validation failed',
        errors,
      });
    }

    req.params = value;
    next();
  };
};

// Custom validators
const customValidators = {
  // Validate MongoDB ObjectId
  objectId: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).messages({
    'string.pattern.base': 'Invalid ID format',
  }),

  // Validate age (must be 18+)
  age: Joi.number().min(18).max(100).messages({
    'number.min': 'Must be at least 18 years old',
    'number.max': 'Age cannot exceed 100',
  }),

  // Validate coordinates [longitude, latitude]
  coordinates: Joi.array().items(
    Joi.number().min(-180).max(180), // longitude
    Joi.number().min(-90).max(90)    // latitude
  ).length(2).messages({
    'array.length': 'Coordinates must contain exactly 2 numbers [longitude, latitude]',
  }),

  // Validate phone number (international format)
  phone: Joi.string().pattern(/^\+[1-9]\d{1,14}$/).messages({
    'string.pattern.base': 'Phone number must be in international format (+1234567890)',
  }),

  // Validate URL
  url: Joi.string().uri().messages({
    'string.uri': 'Must be a valid URL',
  }),

  // Validate date range
  dateRange: (startField, endField) => Joi.object({
    [startField]: Joi.date().required(),
    [endField]: Joi.date().min(Joi.ref(startField)).required(),
  }).messages({
    'date.min': `${endField} must be after ${startField}`,
  }),
};

// Sanitization helpers
const sanitize = {
  // Remove HTML tags and trim whitespace
  text: (value) => {
    if (typeof value !== 'string') return value;
    return value.replace(/<[^>]*>/g, '').trim();
  },

  // Normalize email
  email: (value) => {
    if (typeof value !== 'string') return value;
    return value.toLowerCase().trim();
  },

  // Sanitize and normalize name
  name: (value) => {
    if (typeof value !== 'string') return value;
    return value.trim().replace(/\s+/g, ' ');
  },
};

module.exports = {
  validateInput,
  validateQuery,
  validateParams,
  schemas,
  customValidators,
  sanitize,
  Joi, // Export Joi for custom schemas
};
