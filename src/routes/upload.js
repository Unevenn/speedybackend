const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { auth } = require('../middleware/auth');
const { protectAdminRoute } = require('../middleware/adminAuth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { sendPushToUser } = require('../middleware/sendNotification');

const router = express.Router();

// Ensure upload directories exist
const uploadDir = path.join(__dirname, '../../uploads');
const profilesDir = path.join(uploadDir, 'profiles');
const chatDir = path.join(uploadDir, 'chat');
const generalDir = path.join(uploadDir, 'general');
const mediaDir = path.join(uploadDir, 'media');

[uploadDir, profilesDir, chatDir, generalDir, mediaDir].forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// Configure local storage for different file types
const createLocalStorage = (folder) => {
  return multer.diskStorage({
    destination: (req, file, cb) => {
      const uploadPath = path.join(__dirname, '../../uploads', folder);
      cb(null, uploadPath);
    },
    filename: (req, file, cb) => {
      // Generate unique filename
      const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
      const ext = path.extname(file.originalname);
      cb(null, file.fieldname + '-' + uniqueSuffix + ext);
    }
  });
};

// Storage configurations
const profileImageStorage = createLocalStorage('profiles');
const chatMediaStorage = createLocalStorage('chat');
const generalStorage = createLocalStorage('general');
const mediaStorage = createLocalStorage('media');

// Multer configurations
const profileImageUpload = multer({
  storage: profileImageStorage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
  },
  fileFilter: (req, file, cb) => {
    // Check MIME type
    const isValidMimeType = file.mimetype.startsWith('image/');
    
    // Check file extension as fallback
    const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
    const fileExtension = file.originalname.toLowerCase().substring(file.originalname.lastIndexOf('.'));
    const isValidExtension = allowedExtensions.includes(fileExtension);
    
 
    
    if (isValidMimeType || isValidExtension) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed for profile pictures'), false);
    }
  },
});

const chatMediaUpload = multer({
  storage: chatMediaStorage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB
  },
  fileFilter: (req, file, cb) => {
    // Check MIME type
    const isValidMimeType = file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/') || file.mimetype.startsWith('audio/');
    
    // Check file extension as fallback
    const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.mov', '.avi', '.mp3', '.wav', '.m4a', '.aac', '.ogg'];
    const fileExtension = file.originalname.toLowerCase().substring(file.originalname.lastIndexOf('.'));
    const isValidExtension = allowedExtensions.includes(fileExtension);
    
    if (isValidMimeType || isValidExtension) {
      cb(null, true);
    } else {
      cb(new Error('Only image, video and audio files are allowed for chat media'), false);
    }
  },
});

const generalUpload = multer({
  storage: generalStorage,
  limits: {
    fileSize: 20 * 1024 * 1024, // 20MB
  },
});

const mediaUpload = multer({
  storage: mediaStorage,
  limits: {
    fileSize: 500 * 1024 * 1024, // 500MB for large video/audio files
  },
  fileFilter: (req, file, cb) => {
    // Check MIME type for images, videos, and audio
    const isValidMimeType = file.mimetype.startsWith('image/') || 
                           file.mimetype.startsWith('video/') || 
                           file.mimetype.startsWith('audio/');
    
    // Check file extension as fallback
    const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.mov', '.avi', '.mkv', '.webm', '.mp3', '.wav', '.aac', '.ogg', '.m4a'];
    const fileExtension = file.originalname.toLowerCase().substring(file.originalname.lastIndexOf('.'));
    const isValidExtension = allowedExtensions.includes(fileExtension);
    
    if (isValidMimeType || isValidExtension) {
      cb(null, true);
    } else {
      cb(new Error('Only image, video and audio files are allowed for media upload'), false);
    }
  },
});

// Rate limiting for upload endpoints
const uploadLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200, // 20 uploads per window
});

// Stricter rate limiting for profile images
const profileUploadLimiter = rateLimiter({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 200, // 10 profile image uploads per hour
});

// @route   POST /api/upload/profile-image
// @desc    Upload profile image
// @access  Private
router.post('/profile-image', auth, profileUploadLimiter, (req, res) => {
  profileImageUpload.single('image')(req, res, async (err) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
              success: false,
              message: 'File size too large. Maximum size is 5MB.',
            });
          }
        }
        return res.status(400).json({
          success: false,
          message: err.message || 'Upload failed',
        });
      }

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: 'No file provided',
        });
      }

      // Generate URL for the uploaded file
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const fileUrl = `${baseUrl}/uploads/profiles/${req.file.filename}`;

      // Get user to check for duplicate URLs
      const User = require('../models/User');
      const user = await User.findById(req.user.id);
      
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found',
        });
      }

      // Check if this URL already exists in user's profile images
      const isDuplicate = user.profileImages && user.profileImages.includes(fileUrl);
      
      if (isDuplicate) {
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

      res.json({
        success: true,
        message: 'Profile image uploaded successfully',
        data: {
          url: fileUrl,
          filename: req.file.filename,
          originalName: req.file.originalname,
          size: req.file.size,
          mimetype: req.file.mimetype,
          path: req.file.path,
        },
      });

      setImmediate(async () => {
        try {
          const moderationService = require('../services/profileImageModerationService');
          const Notification = require('../models/Notification');
          const { getLocalizedText, getUserLocale } = require('../utils/localization');
          const result = await moderationService.analyzeProfileImage(fileUrl, req.user.id);
          if (!result.isApproved) {
            const reason = result.detailedReport || 'Profile image verification failed.';
            const userLocale = getUserLocale(req.user);
            const title = getLocalizedText('profile_image_rejected_title', userLocale);
            const body = getLocalizedText('profile_image_rejected_body', userLocale, { reason });
          await Notification.createSystemNotification(
            req.user.id,
            title,
            body,
            {
              type: 'image_rejected',
              reason,
              flags: result.flags
            }
          );
            try {
              await sendPushToUser(
                req.user.id,
                { title, body },
                { type: 'system', category: 'image_rejected', reason, flags: result.flags }
              );
            } catch (_) {}
            try {
              const User = require('../models/User');
              await User.updateOne({ _id: req.user.id }, { $pull: { profileImages: fileUrl } });
            } catch (_) {}
          } else {
            try {
              const User = require('../models/User');
              const u = await User.findById(req.user.id).select('profileImages');
              if (u) {
                const imgs = Array.isArray(u.profileImages) ? u.profileImages : [];
                if (!imgs.includes(fileUrl)) {
                  imgs.push(fileUrl);
                  u.profileImages = imgs;
                  await u.save({ validateBeforeSave: false });
                }
              }
            } catch (_) {}
          }
        } catch (bgErr) {
          console.error('Profile image background moderation error:', bgErr);
        }
      });
    } catch (error) {
      console.error('Profile image upload error:', error);
      res.status(500).json({
        success: false,
        message: 'Server error during upload',
      });
    }
  });
});

// @route   POST /api/upload/profile-images
// @desc    Upload multiple profile images
// @access  Private
router.post('/profile-images', auth, profileUploadLimiter, (req, res) => {
  profileImageUpload.array('images', 6)(req, res, async (err) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
              success: false,
              message: 'One or more files are too large. Maximum size is 5MB per file.',
            });
          }
          if (err.code === 'LIMIT_UNEXPECTED_FILE') {
            return res.status(400).json({
              success: false,
              message: 'Too many files. Maximum is 6 images.',
            });
          }
        }
        return res.status(400).json({
          success: false,
          message: err.message || 'Upload failed',
        });
      }

      if (!req.files || req.files.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'No files provided',
        });
      }

      // Get user to check for duplicate URLs
      const User = require('../models/User');
      const user = await User.findById(req.user.id);
      
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found',
        });
      }

      // Process each uploaded image and check for duplicates
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const uploadedImages = [];
      const duplicateFiles = [];
      const fs = require('fs');

      for (const file of req.files) {
        const fileUrl = `${baseUrl}/uploads/profiles/${file.filename}`;
        
        // Check if this URL already exists in user's profile images
        const isDuplicate = user.profileImages && user.profileImages.includes(fileUrl);
        
        if (isDuplicate) {
          // Mark as duplicate and delete the file
          duplicateFiles.push({
            filename: file.originalname,
            url: fileUrl
          });
          
          try {
            fs.unlinkSync(file.path);
          } catch (deleteError) {
            console.error('Error deleting duplicate file:', deleteError);
          }
        } else {
          // Add to uploaded images if not duplicate
          uploadedImages.push({
            url: fileUrl,
            filename: file.filename,
            originalName: file.originalname,
            size: file.size,
            mimetype: file.mimetype,
            path: file.path,
          });
        }
      }

      // Prepare response
      const response = {
        success: true,
        message: `${uploadedImages.length} images uploaded successfully`,
        data: {
          images: uploadedImages,
          count: uploadedImages.length,
        },
      };

      // Add duplicate information if any
      if (duplicateFiles.length > 0) {
        response.duplicates = duplicateFiles;
        response.message += `. ${duplicateFiles.length} duplicate images were skipped.`;
      }

      res.json(response);
    } catch (error) {
      console.error('Multiple profile images upload error:', error);
      res.status(500).json({
        success: false,
        message: 'Server error during upload',
      });
    }
  });
});

// @route   POST /api/upload/chat-media
// @desc    Upload media for chat
// @access  Private
router.post('/chat-media', auth, uploadLimiter, (req, res) => {
  chatMediaUpload.single('media')(req, res, async (err) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
              success: false,
              message: 'File size too large. Maximum size is 10MB.',
            });
          }
        }
        return res.status(400).json({
          success: false,
          message: err.message || 'Upload failed',
        });
      }

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: 'No file provided',
        });
      }

      // Generate URL for the uploaded file
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const fileUrl = `${baseUrl}/uploads/chat/${req.file.filename}`;

      res.json({
        success: true,
        message: 'Media uploaded successfully',
        data: {
          url: fileUrl,
          filename: req.file.filename,
          originalName: req.file.originalname,
          type: req.file.mimetype.startsWith('image/') ? 'image' : req.file.mimetype.startsWith('video/') ? 'video' : 'audio',
          size: req.file.size,
          mimetype: req.file.mimetype,
          path: req.file.path,
        },
      });
    } catch (error) {
      console.error('Chat media upload error:', error);
      res.status(500).json({
        success: false,
        message: 'Server error during upload',
      });
    }
  });
});

// @route   POST /api/upload/general
// @desc    Upload general files
// @access  Private
router.post('/general', auth, uploadLimiter, (req, res) => {
  generalUpload.single('file')(req, res, async (err) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
              success: false,
              message: 'File size too large. Maximum size is 20MB.',
            });
          }
        }
        return res.status(400).json({
          success: false,
          message: err.message || 'Upload failed',
        });
      }

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: 'No file provided',
        });
      }

      // Generate URL for the uploaded file
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const fileUrl = `${baseUrl}/uploads/general/${req.file.filename}`;

      res.json({
        success: true,
        message: 'File uploaded successfully',
        data: {
          url: fileUrl,
          filename: req.file.filename,
          originalName: req.file.originalname,
          mimetype: req.file.mimetype,
          size: req.file.size,
          path: req.file.path,
        },
      });
    } catch (error) {
      console.error('General file upload error:', error);
      res.status(500).json({
        success: false,
        message: 'Server error during upload',
      });
    }
  });
});

// @route   POST /api/upload/media
// @desc    Upload media files for admin media management
// @access  Private (Admin only)
router.post('/media', protectAdminRoute, uploadLimiter, (req, res) => {
  // Set CORS headers specifically for media uploads (video/audio support)
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  res.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.header('Access-Control-Max-Age', '86400'); // 24 hours

  // Set timeout for large file uploads (10 minutes for video/audio)
  req.setTimeout(10 * 60 * 1000, () => {
    res.status(408).json({
      success: false,
      message: 'Request timeout - file upload took too long',
    });
  });


  mediaUpload.single('media')(req, res, async (err) => {

    try {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
              success: false,
              message: 'File is too large. Maximum size is 500MB.',
            });
          }
        }
        return res.status(400).json({
          success: false,
          message: err.message || 'Upload failed',
        });
      }

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: 'No file uploaded',
        });
      }

      // Determine media type based on MIME type
      let mediaType = 'other';
      if (req.file.mimetype.startsWith('image/')) {
        mediaType = 'image';
      } else if (req.file.mimetype.startsWith('video/')) {
        mediaType = 'video';
      } else if (req.file.mimetype.startsWith('audio/')) {
        mediaType = 'audio';
      }

      // Create file URL
      const fileUrl = `/uploads/media/${req.file.filename}`;


      res.json({
        success: true,
        message: 'Media file uploaded successfully',
        data: {
          url: fileUrl,
          filename: req.file.filename,
          originalName: req.file.originalname,
          size: req.file.size,
          mimetype: req.file.mimetype,
          type: mediaType,
          path: req.file.path,
        },
      });
    } catch (error) {
      console.log('Media upload error:', error);
      res.status(500).json({
        success: false,
        message: 'Server error during upload',
      });
    }
  });
});

// @route   DELETE /api/upload/:filename
// @desc    Delete uploaded file
// @access  Private
router.delete('/:filename', auth, async (req, res) => {
  try {
    const { filename } = req.params;
    const { type = 'general' } = req.query; // profiles, chat, or general

    // Construct file path
    const filePath = path.join(__dirname, '../../uploads', type, filename);

    // Check if file exists
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        success: false,
        message: 'File not found',
      });
    }

    // Delete the file
    fs.unlinkSync(filePath);

    res.json({
      success: true,
      message: 'File deleted successfully',
      data: { filename, type },
    });
  } catch (error) {
    console.error('Delete file error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during file deletion',
    });
  }
});

// @route   GET /api/upload/info/:filename
// @desc    Get file information
// @access  Private
router.get('/info/:filename', auth, async (req, res) => {
  try {
    const { filename } = req.params;
    const { type = 'general' } = req.query; // profiles, chat, or general

    // Construct file path
    const filePath = path.join(__dirname, '../../uploads', type, filename);

    // Check if file exists
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        success: false,
        message: 'File not found',
      });
    }

    // Get file stats
    const stats = fs.statSync(filePath);
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const fileUrl = `${baseUrl}/uploads/${type}/${filename}`;

    res.json({
      success: true,
      data: {
        filename,
        url: fileUrl,
        size: stats.size,
        created: stats.birthtime,
        modified: stats.mtime,
        type,
        path: filePath,
      },
    });
  } catch (error) {
    console.error('Get file info error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching file information',
    });
  }
});

// Error handling middleware for multer
router.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        message: 'File size too large',
      });
    }
    if (error.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({
        success: false,
        message: 'Too many files',
      });
    }
    if (error.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({
        success: false,
        message: 'Unexpected file field',
      });
    }
  }
  
  res.status(500).json({
    success: false,
    message: 'Upload error',
    error: error.message,
  });
});

module.exports = router;
