const express = require('express');
const { protectAdminRoute } = require('../../middleware/adminAuth');
const { uploadMiddlewares } = require('../../middleware/upload');
const path = require('path');

const router = express.Router();

// Debug endpoint to test mobile connectivity
router.post('/debug', protectAdminRoute, (req, res) => {
  console.log('=== ADMIN UPLOAD DEBUG ENDPOINT ===');
  console.log('Request method:', req.method);
  console.log('Request URL:', req.url);
  console.log('Request headers:', JSON.stringify(req.headers, null, 2));
  console.log('Request body:', req.body);
  console.log('Request IP:', req.ip);
  console.log('User Agent:', req.get('User-Agent'));
  console.log('Content-Type:', req.get('Content-Type'));
  console.log('Content-Length:', req.get('Content-Length'));
  console.log('==================================');
  
  res.json({
    success: true,
    message: 'Debug endpoint working',
    timestamp: new Date().toISOString(),
    requestInfo: {
      method: req.method,
      url: req.url,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      contentType: req.get('Content-Type'),
      contentLength: req.get('Content-Length')
    }
  });
});

// @route   POST /api/admin/upload/profile-images
// @desc    Upload multiple profile images for bots (admin only)
// @access  Private (Admin)
router.post('/profile-images', protectAdminRoute, uploadMiddlewares.profileImages, async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No files provided'
      });
    }

    // Process each uploaded image
    const baseUrl = `https://${req.get('host')}`;
    const imageUrls = req.files.map(file => {
      const relativePath = path.relative(
        path.join(__dirname, '../../../uploads'),
        file.path
      ).replace(/\\/g, '/');
      
      return `${baseUrl}/uploads/${relativePath}`;
    });

    res.json({
      success: true,
      message: `${imageUrls.length} images uploaded successfully`,
      imageUrls: imageUrls,
      data: {
        images: req.files.map(file => ({
          url: `${baseUrl}/uploads/${path.relative(path.join(__dirname, '../../../uploads'), file.path).replace(/\\/g, '/')}`,
          filename: file.filename,
          originalName: file.originalname,
          size: file.size,
          mimetype: file.mimetype
        })),
        count: req.files.length
      }
    });
  } catch (error) {
    console.error('Admin profile images upload error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during upload'
    });
  }
});

// @route   POST /api/admin/upload/profile-image
// @desc    Upload single profile image for bots (admin only)
// @access  Private (Admin)
router.post('/profile-image', protectAdminRoute, uploadMiddlewares.profileImage, async (req, res) => {
  try {
    // Enhanced logging for mobile debugging
    console.log('=== ADMIN PROFILE IMAGE UPLOAD DEBUG ===');
    console.log('Request headers:', JSON.stringify(req.headers, null, 2));
    console.log('Request body keys:', Object.keys(req.body));
    console.log('Request file:', req.file ? {
      fieldname: req.file.fieldname,
      originalname: req.file.originalname,
      encoding: req.file.encoding,
      mimetype: req.file.mimetype,
      size: req.file.size,
      destination: req.file.destination,
      filename: req.file.filename,
      path: req.file.path
    } : 'No file received');
    console.log('Request IP:', req.ip);
    console.log('User Agent:', req.get('User-Agent'));
    console.log('Content-Type:', req.get('Content-Type'));
    console.log('Content-Length:', req.get('Content-Length'));
    console.log('========================================');

    if (!req.file) {
      console.error('No file provided in request');
      return res.status(400).json({
        success: false,
        message: 'No file provided'
      });
    }

    // Generate URL for the uploaded file
    const baseUrl = `https://${req.get('host')}`;
    const relativePath = path.relative(
      path.join(__dirname, '../../../uploads'),
      req.file.path
    ).replace(/\\/g, '/');
    
    const fileUrl = `${baseUrl}/uploads/${relativePath}`;

    console.log('File uploaded successfully:', {
      fileUrl,
      filename: req.file.filename,
      size: req.file.size
    });

    res.json({
      success: true,
      message: 'Profile image uploaded successfully',
      imageUrl: fileUrl,
      data: {
        url: fileUrl,
        filename: req.file.filename,
        originalName: req.file.originalname,
        size: req.file.size,
        mimetype: req.file.mimetype
      }
    });
  } catch (error) {
    console.error('Admin profile image upload error:', error);
    console.error('Error stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Server error during upload',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   POST /api/admin/upload/scenario
// @desc    Upload single file for scenario messages (admin only)
// @access  Private (Admin)
router.post('/scenario', protectAdminRoute, uploadMiddlewares.general, async (req, res) => {
  try {
    console.log('=== ADMIN SCENARIO UPLOAD DEBUG ===');
    console.log('Request headers:', JSON.stringify(req.headers, null, 2));
    console.log('Request body keys:', Object.keys(req.body));
    console.log('Request file:', req.file ? {
      fieldname: req.file.fieldname,
      originalname: req.file.originalname,
      encoding: req.file.encoding,
      mimetype: req.file.mimetype,
      size: req.file.size,
      destination: req.file.destination,
      filename: req.file.filename,
      path: req.file.path
    } : 'No file received');
    console.log('Request IP:', req.ip);
    console.log('User Agent:', req.get('User-Agent'));
    console.log('Content-Type:', req.get('Content-Type'));
    console.log('Content-Length:', req.get('Content-Length'));
    console.log('====================================');

    if (!req.file) {
      console.error('No file provided in request');
      return res.status(400).json({
        success: false,
        message: 'No file provided'
      });
    }

    // Generate URL for the uploaded file
    const baseUrl = `https://${req.get('host')}`;
    const relativePath = path.relative(
      path.join(__dirname, '../../../uploads'),
      req.file.path
    ).replace(/\\/g, '/');
    
    const fileUrl = `${baseUrl}/uploads/${relativePath}`;

    console.log('Scenario file uploaded successfully:', {
      fileUrl,
      filename: req.file.filename,
      size: req.file.size
    });

    res.json({
      success: true,
      message: 'Scenario file uploaded successfully',
      url: fileUrl,
      data: {
        url: fileUrl,
        filename: req.file.filename,
        originalName: req.file.originalname,
        size: req.file.size,
        mimetype: req.file.mimetype
      }
    });
  } catch (error) {
    console.error('Admin scenario upload error:', error);
    console.error('Error stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Server error during upload',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

module.exports = router;