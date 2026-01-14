const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { asyncMiddleware } = require('../utils/asyncHandler');

// Ensure upload directories exist
const ensureDirectoryExists = (dirPath) => {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
};

// Create upload directories
const uploadDirs = {
  profiles: path.join(__dirname, '../../uploads/profiles'),
  chat: path.join(__dirname, '../../uploads/chat'),
  general: path.join(__dirname, '../../uploads/general'),
  temp: path.join(__dirname, '../../uploads/temp'),
};

// Ensure all directories exist
Object.values(uploadDirs).forEach(ensureDirectoryExists);

// File type validation
const fileFilter = (allowedTypes) => {
  return (req, file, cb) => {
    const fileType = file.mimetype;
    const isAllowed = allowedTypes.some(type => {
      if (type.includes('*')) {
        return fileType.startsWith(type.replace('*', ''));
      }
      return fileType === type;
    });

    if (isAllowed) {
      cb(null, true);
    } else {
      cb(new Error(`File type ${fileType} is not allowed. Allowed types: ${allowedTypes.join(', ')}`), false);
    }
  };
};

// Generate unique filename
const generateFilename = (originalname) => {
  const timestamp = Date.now();
  const random = Math.round(Math.random() * 1E9);
  const ext = path.extname(originalname);
  return `${timestamp}-${random}${ext}`;
};

// Storage configurations
const createStorage = (destination) => {
  return multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, destination);
    },
    filename: (req, file, cb) => {
      const filename = generateFilename(file.originalname);
      cb(null, filename);
    },
  });
};

// Profile image upload configuration
const profileImageStorage = createStorage(uploadDirs.profiles);
const profileImageUpload = multer({
  storage: profileImageStorage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
    files: 6, // Maximum 6 profile images
  },
  fileFilter: fileFilter([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
  ]),
});

// Chat media upload configuration
const chatMediaStorage = createStorage(uploadDirs.chat);
const chatMediaUpload = multer({
  storage: chatMediaStorage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB
    files: 1,
  },
  fileFilter: fileFilter([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/quicktime',
    'video/x-msvideo',
  ]),
});

// General file upload configuration
const generalStorage = createStorage(uploadDirs.general);
const generalUpload = multer({
  storage: generalStorage,
  limits: {
    fileSize: 20 * 1024 * 1024, // 20MB
    files: 1,
  },
  fileFilter: fileFilter([
    'image/*',
    'video/*',
    'audio/*',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
  ]),
});

// Temporary upload configuration (for processing)
const tempStorage = createStorage(uploadDirs.temp);
const tempUpload = multer({
  storage: tempStorage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB
    files: 10,
  },
});

// Face verification upload configuration (more permissive for camera images)
const faceVerificationStorage = createStorage(uploadDirs.profiles);
const faceVerificationUpload = multer({
  storage: faceVerificationStorage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB
    files: 1,
  },
  fileFilter: (req, file, cb) => {
    // Accept any image file or octet-stream (common for camera images)
    const allowedTypes = [
      'image/jpeg',
      'image/jpg', 
      'image/png',
      'image/webp',
      'image/gif',
      'application/octet-stream' // Allow octet-stream for camera images
    ];
    
    const isAllowed = allowedTypes.includes(file.mimetype) || 
                     file.mimetype.startsWith('image/');
    
    if (isAllowed) {
      cb(null, true);
    } else {
      cb(new Error(`File type ${file.mimetype} is not allowed for face verification. Allowed types: images only`), false);
    }
  },
});

// File validation helpers
const validateImageDimensions = async (filePath, minWidth = 200, minHeight = 200) => {
  try {
    const sharp = require('sharp');
    const metadata = await sharp(filePath).metadata();
    
    if (metadata.width < minWidth || metadata.height < minHeight) {
      throw new Error(`Image dimensions must be at least ${minWidth}x${minHeight}px`);
    }
    
    return metadata;
  } catch (error) {
    throw new Error(`Invalid image file: ${error.message}`);
  }
};

// Create thumbnail for profile images
const createProfileThumbnail = async (originalFilePath) => {
  try {
    const sharp = require('sharp');
    const parsedPath = path.parse(originalFilePath);
    const thumbnailFilename = `${parsedPath.name}_256x256${parsedPath.ext}`;
    const thumbnailPath = path.join(parsedPath.dir, thumbnailFilename);
    
    let sharpInstance = sharp(originalFilePath)
      .resize(256, 256, {
        fit: 'cover',
        position: 'center'
      });
    
    // Preserve original format or convert to JPEG for better compatibility
    const ext = parsedPath.ext.toLowerCase();
    if (ext === '.png') {
      sharpInstance = sharpInstance.png({ quality: 95 });
    } else if (ext === '.webp') {
      sharpInstance = sharpInstance.webp({ quality: 95 });
    } else {
      // Default to JPEG for .jpg, .jpeg and other formats
      sharpInstance = sharpInstance.jpeg({ quality: 95 });
    }
    
    await sharpInstance.toFile(thumbnailPath);
    
    return {
      thumbnailPath,
      thumbnailFilename
    };
  } catch (error) {
    console.error('Error creating thumbnail:', error);
    throw new Error(`Failed to create thumbnail: ${error.message}`);
  }
};

const validateVideoDuration = async (filePath, maxDurationSeconds = 60) => {
  try {
    const ffprobe = require('ffprobe');
    const ffprobeStatic = require('ffprobe-static');
    
    const metadata = await ffprobe(filePath, { path: ffprobeStatic.path });
    const duration = metadata.streams[0].duration;
    
    if (duration > maxDurationSeconds) {
      throw new Error(`Video duration must not exceed ${maxDurationSeconds} seconds`);
    }
    
    return metadata;
  } catch (error) {
    throw new Error(`Invalid video file: ${error.message}`);
  }
};

// File cleanup utility
const cleanupFile = (filePath) => {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (error) {
    console.error('Error cleaning up file:', error);
  }
};

// Cleanup old temporary files (run periodically)
const cleanupTempFiles = (maxAgeHours = 24) => {
  try {
    const files = fs.readdirSync(uploadDirs.temp);
    const now = Date.now();
    const maxAge = maxAgeHours * 60 * 60 * 1000;

    files.forEach(file => {
      const filePath = path.join(uploadDirs.temp, file);
      const stats = fs.statSync(filePath);
      
      if (now - stats.mtime.getTime() > maxAge) {
        cleanupFile(filePath);
      }
    });
  } catch (error) {
    console.error('Error cleaning up temp files:', error);
  }
};

// Error handling middleware for multer
const handleMulterError = (error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    let message = 'File upload error';
    
    switch (error.code) {
      case 'LIMIT_FILE_SIZE':
        message = 'File size too large';
        break;
      case 'LIMIT_FILE_COUNT':
        message = 'Too many files uploaded';
        break;
      case 'LIMIT_UNEXPECTED_FILE':
        message = 'Unexpected file field';
        break;
      case 'LIMIT_PART_COUNT':
        message = 'Too many parts in multipart form';
        break;
      case 'LIMIT_FIELD_KEY':
        message = 'Field name too long';
        break;
      case 'LIMIT_FIELD_VALUE':
        message = 'Field value too long';
        break;
      case 'LIMIT_FIELD_COUNT':
        message = 'Too many fields';
        break;
      default:
        message = error.message;
    }

    return res.status(400).json({
      success: false,
      message,
      error: error.code,
    });
  }

  if (error.message.includes('File type') || error.message.includes('not allowed')) {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }

  next(error);
};

// Upload middleware factory
const createUploadMiddleware = (uploadConfig, options = {}) => {
  const {
    validateDimensions = false,
    validateDuration = false,
    cleanup = true,
  } = options;

  return asyncMiddleware(async (req, res, next) => {
    uploadConfig(req, res, async (error) => {
      if (error) {
        return handleMulterError(error, req, res, next);
      }

      try {
        // Validate uploaded files
        if (req.file) {
          req.files = [req.file];
        }

        if (req.files && req.files.length > 0) {
          for (const file of req.files) {
            // Validate image dimensions if required
            if (validateDimensions && file.mimetype.startsWith('image/')) {
              await validateImageDimensions(file.path);
            }

            // Validate video duration if required
            if (validateDuration && file.mimetype.startsWith('video/')) {
              await validateVideoDuration(file.path);
            }
          }
        }

        next();
      } catch (validationError) {
        // Cleanup uploaded files on validation error
        if (cleanup && req.files) {
          req.files.forEach(file => cleanupFile(file.path));
        }

        return res.status(400).json({
          success: false,
          message: validationError.message,
        });
      }
    });
  });
};

// Specific upload middlewares
const uploadMiddlewares = {
  // Single profile image
  profileImage: asyncMiddleware(async (req, res, next) => {
    console.log('=== MULTER PROFILE IMAGE MIDDLEWARE START ===');
    console.log('Request headers in middleware:', {
      'content-type': req.get('Content-Type'),
      'content-length': req.get('Content-Length'),
      'user-agent': req.get('User-Agent')
    });
    
    profileImageUpload.single('image')(req, res, async (error) => {
      console.log('Multer processing completed');
      console.log('Error:', error ? error.message : 'No error');
      console.log('File received:', req.file ? 'Yes' : 'No');
      
      if (error) {
        console.error('Multer error:', error);
        return handleMulterError(error, req, res, next);
      }

      try {
        if (req.file) {
          console.log('File details:', {
            originalname: req.file.originalname,
            mimetype: req.file.mimetype,
            size: req.file.size,
            path: req.file.path
          });
          
          // Validate image dimensions
          await validateImageDimensions(req.file.path);
          
          // Create thumbnail for profile image
          const thumbnailInfo = await createProfileThumbnail(req.file.path);
          req.file.thumbnail = thumbnailInfo;
        } else {
          console.log('No file received in multer middleware');
        }
        console.log('=== MULTER PROFILE IMAGE MIDDLEWARE END ===');
        next();
      } catch (validationError) {
        console.error('Validation error:', validationError);
        // Cleanup uploaded file on validation error
        if (req.file) {
          cleanupFile(req.file.path);
        }
        return res.status(400).json({
          success: false,
          message: validationError.message,
        });
      }
    });
  }),

  // Multiple profile images
  profileImages: asyncMiddleware(async (req, res, next) => {
    profileImageUpload.array('images', 6)(req, res, async (error) => {
      if (error) {
        return handleMulterError(error, req, res, next);
      }

      try {
        if (req.files && req.files.length > 0) {
          for (const file of req.files) {
            // Validate image dimensions
            await validateImageDimensions(file.path);
            
            // Create thumbnail for each profile image
            const thumbnailInfo = await createProfileThumbnail(file.path);
            file.thumbnail = thumbnailInfo;
          }
        }
        next();
      } catch (validationError) {
        // Cleanup uploaded files on validation error
        if (req.files) {
          req.files.forEach(file => {
            cleanupFile(file.path);
            if (file.thumbnail) {
              cleanupFile(file.thumbnail.thumbnailPath);
            }
          });
        }
        return res.status(400).json({
          success: false,
          message: validationError.message,
        });
      }
    });
  }),

  // Chat media (image or video)
  chatMedia: createUploadMiddleware(
    chatMediaUpload.single('media'),
    { validateDimensions: true, validateDuration: true }
  ),

  // General file upload
  general: createUploadMiddleware(
    generalUpload.single('file')
  ),

  // Face verification upload (accepts camera images with octet-stream)
  faceVerification: createUploadMiddleware(
    faceVerificationUpload.single('file'),
    { validateDimensions: true }
  ),

  // Temporary upload for processing
  temp: createUploadMiddleware(
    tempUpload.array('files', 10)
  ),
};

// File information helper
const getFileInfo = (file) => {
  return {
    originalName: file.originalname,
    filename: file.filename,
    path: file.path,
    size: file.size,
    mimetype: file.mimetype,
    url: `/uploads/${path.relative(path.join(__dirname, '../../uploads'), file.path)}`,
  };
};

// Schedule cleanup of temp files every hour
setInterval(() => {
  cleanupTempFiles();
}, 60 * 60 * 1000);

// Export the base multer instances for direct use
const upload = {
  single: (fieldName) => profileImageUpload.single(fieldName),
  array: (fieldName, maxCount) => profileImageUpload.array(fieldName, maxCount || 6),
  fields: (fields) => profileImageUpload.fields(fields),
};

const chatUpload = {
  single: (fieldName) => chatMediaUpload.single(fieldName),
};

module.exports = {
  // Main upload instance for backward compatibility
  upload,
  chatUpload,
  uploadMiddlewares,
  uploadDirs,
  handleMulterError,
  validateImageDimensions,
  validateVideoDuration,
  cleanupFile,
  cleanupTempFiles,
  getFileInfo,
  generateFilename,
  createProfileThumbnail,
};