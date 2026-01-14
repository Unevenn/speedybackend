const cloudinary = require('cloudinary').v2;
const sharp = require('sharp');
const ffmpeg = require('fluent-ffmpeg');
const path = require('path');
const fs = require('fs');

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

class MediaService {
  constructor() {
    this.imageFormats = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
    this.videoFormats = ['mp4', 'mov', 'avi', 'mkv', 'webm'];
    this.audioFormats = ['mp3', 'wav', 'aac', 'm4a'];
    
    this.imageSizes = {
      thumbnail: { width: 150, height: 150 },
      small: { width: 300, height: 300 },
      medium: { width: 600, height: 600 },
      large: { width: 1200, height: 1200 },
    };
  }

  // Upload image to Cloudinary with multiple sizes
  async uploadImage(filePath, options = {}) {
    try {
      const {
        folder = 'general',
        generateSizes = true,
        quality = 'auto',
        format = 'auto',
        publicId = null,
      } = options;

      // Validate image
      await this.validateImage(filePath);

      const uploadOptions = {
        folder: `speedy/${folder}`,
        quality,
        format,
        resource_type: 'image',
        overwrite: false,
        unique_filename: true,
      };

      if (publicId) {
        uploadOptions.public_id = publicId;
      }

      // Upload original image
      const result = await cloudinary.uploader.upload(filePath, uploadOptions);

      const response = {
        publicId: result.public_id,
        url: result.secure_url,
        width: result.width,
        height: result.height,
        format: result.format,
        size: result.bytes,
      };

      // Generate different sizes if requested
      if (generateSizes) {
        response.sizes = {};
        
        for (const [sizeName, dimensions] of Object.entries(this.imageSizes)) {
          const sizedUrl = cloudinary.url(result.public_id, {
            width: dimensions.width,
            height: dimensions.height,
            crop: 'fill',
            gravity: 'face',
            quality: 'auto',
            format: 'auto',
          });
          
          response.sizes[sizeName] = {
            url: sizedUrl,
            width: dimensions.width,
            height: dimensions.height,
          };
        }
      }

      return response;
    } catch (error) {
      console.error('Error uploading image:', error);
      throw error;
    }
  }

  // Upload video to Cloudinary
  async uploadVideo(filePath, options = {}) {
    try {
      const {
        folder = 'general',
        quality = 'auto',
        generateThumbnail = true,
        publicId = null,
      } = options;

      // Validate video
      await this.validateVideo(filePath);

      const uploadOptions = {
        folder: `speedy/${folder}`,
        quality,
        resource_type: 'video',
        overwrite: false,
        unique_filename: true,
      };

      if (publicId) {
        uploadOptions.public_id = publicId;
      }

      // Upload video
      const result = await cloudinary.uploader.upload(filePath, uploadOptions);

      const response = {
        publicId: result.public_id,
        url: result.secure_url,
        duration: result.duration,
        width: result.width,
        height: result.height,
        format: result.format,
        size: result.bytes,
      };

      // Generate thumbnail if requested
      if (generateThumbnail) {
        response.thumbnail = cloudinary.url(result.public_id, {
          resource_type: 'video',
          format: 'jpg',
          width: 300,
          height: 300,
          crop: 'fill',
          start_offset: '1s',
        });
      }

      return response;
    } catch (error) {
      console.error('Error uploading video:', error);
      throw error;
    }
  }

  // Upload audio to Cloudinary
  async uploadAudio(filePath, options = {}) {
    try {
      const {
        folder = 'general',
        publicId = null,
      } = options;

      const uploadOptions = {
        folder: `speedy/${folder}`,
        resource_type: 'video', // Cloudinary treats audio as video
        overwrite: false,
        unique_filename: true,
      };

      if (publicId) {
        uploadOptions.public_id = publicId;
      }

      const result = await cloudinary.uploader.upload(filePath, uploadOptions);

      return {
        publicId: result.public_id,
        url: result.secure_url,
        duration: result.duration,
        format: result.format,
        size: result.bytes,
      };
    } catch (error) {
      console.error('Error uploading audio:', error);
      throw error;
    }
  }

  // Delete media from Cloudinary
  async deleteMedia(publicId, resourceType = 'image') {
    try {
      const result = await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType,
      });

      return result.result === 'ok';
    } catch (error) {
      console.error('Error deleting media:', error);
      return false;
    }
  }

  // Generate transformed URL
  generateTransformedUrl(publicId, transformations, resourceType = 'image') {
    return cloudinary.url(publicId, {
      resource_type: resourceType,
      ...transformations,
    });
  }

  // Validate image file
  async validateImage(filePath) {
    try {
      const metadata = await sharp(filePath).metadata();
      
      // Check dimensions
      if (metadata.width < 200 || metadata.height < 200) {
        throw new Error('Image must be at least 200x200 pixels');
      }

      // Check file size (5MB limit)
      const stats = fs.statSync(filePath);
      if (stats.size > 5 * 1024 * 1024) {
        throw new Error('Image file size must be less than 5MB');
      }

      return metadata;
    } catch (error) {
      throw new Error(`Invalid image file: ${error.message}`);
    }
  }

  // Validate video file
  async validateVideo(filePath) {
    return new Promise((resolve, reject) => {
      ffmpeg.ffprobe(filePath, (err, metadata) => {
        if (err) {
          return reject(new Error(`Invalid video file: ${err.message}`));
        }

        const videoStream = metadata.streams.find(stream => stream.codec_type === 'video');
        if (!videoStream) {
          return reject(new Error('No video stream found'));
        }

        // Check duration (60 seconds limit)
        if (metadata.format.duration > 60) {
          return reject(new Error('Video duration must be less than 60 seconds'));
        }

        // Check file size (10MB limit)
        const stats = fs.statSync(filePath);
        if (stats.size > 10 * 1024 * 1024) {
          return reject(new Error('Video file size must be less than 10MB'));
        }

        resolve(metadata);
      });
    });
  }

  // Process profile images
  async processProfileImages(imagePaths, userId) {
    try {
      const processedImages = [];

      for (const imagePath of imagePaths) {
        const result = await this.uploadImage(imagePath, {
          folder: `profiles/${userId}`,
          generateSizes: true,
          quality: 'auto:good',
        });

        processedImages.push(result);
      }

      return processedImages;
    } catch (error) {
      console.error('Error processing profile images:', error);
      throw error;
    }
  }

  // Process chat media
  async processChatMedia(filePath, mediaType, matchId) {
    try {
      let result;

      switch (mediaType) {
        case 'image':
          result = await this.uploadImage(filePath, {
            folder: `chat/${matchId}`,
            generateSizes: true,
            quality: 'auto:good',
          });
          break;

        case 'video':
          result = await this.uploadVideo(filePath, {
            folder: `chat/${matchId}`,
            generateThumbnail: true,
            quality: 'auto:good',
          });
          break;

        case 'audio':
          result = await this.uploadAudio(filePath, {
            folder: `chat/${matchId}`,
          });
          break;

        default:
          throw new Error('Unsupported media type');
      }

      return result;
    } catch (error) {
      console.error('Error processing chat media:', error);
      throw error;
    }
  }

  // Optimize image for web
  async optimizeImage(inputPath, outputPath, options = {}) {
    try {
      const {
        width = null,
        height = null,
        quality = 80,
        format = 'webp',
      } = options;

      let pipeline = sharp(inputPath);

      if (width || height) {
        pipeline = pipeline.resize(width, height, {
          fit: 'cover',
          position: 'center',
        });
      }

      await pipeline
        .toFormat(format, { quality })
        .toFile(outputPath);

      return outputPath;
    } catch (error) {
      console.error('Error optimizing image:', error);
      throw error;
    }
  }

  // Generate video thumbnail
  async generateVideoThumbnail(videoPath, outputPath, timeOffset = '00:00:01') {
    return new Promise((resolve, reject) => {
      ffmpeg(videoPath)
        .screenshots({
          timestamps: [timeOffset],
          filename: path.basename(outputPath),
          folder: path.dirname(outputPath),
          size: '300x300',
        })
        .on('end', () => resolve(outputPath))
        .on('error', reject);
    });
  }

  // Get media info
  async getMediaInfo(filePath) {
    try {
      const stats = fs.statSync(filePath);
      const ext = path.extname(filePath).toLowerCase().slice(1);

      const info = {
        size: stats.size,
        extension: ext,
        mimeType: this.getMimeType(ext),
        type: this.getMediaType(ext),
      };

      if (this.imageFormats.includes(ext)) {
        const metadata = await sharp(filePath).metadata();
        info.width = metadata.width;
        info.height = metadata.height;
        info.format = metadata.format;
      } else if (this.videoFormats.includes(ext)) {
        const metadata = await this.getVideoMetadata(filePath);
        info.duration = metadata.format.duration;
        info.width = metadata.streams[0]?.width;
        info.height = metadata.streams[0]?.height;
      }

      return info;
    } catch (error) {
      console.error('Error getting media info:', error);
      throw error;
    }
  }

  // Get video metadata
  getVideoMetadata(filePath) {
    return new Promise((resolve, reject) => {
      ffmpeg.ffprobe(filePath, (err, metadata) => {
        if (err) reject(err);
        else resolve(metadata);
      });
    });
  }

  // Get MIME type from extension
  getMimeType(extension) {
    const mimeTypes = {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      gif: 'image/gif',
      mp4: 'video/mp4',
      mov: 'video/quicktime',
      avi: 'video/x-msvideo',
      mkv: 'video/x-matroska',
      webm: 'video/webm',
      mp3: 'audio/mpeg',
      wav: 'audio/wav',
      aac: 'audio/aac',
      m4a: 'audio/mp4',
    };

    return mimeTypes[extension] || 'application/octet-stream';
  }

  // Get media type category
  getMediaType(extension) {
    if (this.imageFormats.includes(extension)) return 'image';
    if (this.videoFormats.includes(extension)) return 'video';
    if (this.audioFormats.includes(extension)) return 'audio';
    return 'file';
  }

  // Clean up local files
  cleanupLocalFile(filePath) {
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch (error) {
      console.error('Error cleaning up local file:', error);
    }
  }

  // Get Cloudinary usage stats
  async getUsageStats() {
    try {
      const usage = await cloudinary.api.usage();
      return {
        credits: usage.credits,
        used_percent: usage.used_percent,
        limit: usage.limit,
        resources: usage.resources,
        transformations: usage.transformations,
        bandwidth: usage.bandwidth,
      };
    } catch (error) {
      console.error('Error getting usage stats:', error);
      throw error;
    }
  }

  // Bulk delete media
  async bulkDeleteMedia(publicIds, resourceType = 'image') {
    try {
      const result = await cloudinary.api.delete_resources(publicIds, {
        resource_type: resourceType,
      });

      return result;
    } catch (error) {
      console.error('Error bulk deleting media:', error);
      throw error;
    }
  }
}

module.exports = new MediaService();
