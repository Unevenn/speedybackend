const aiService = require('./aiService');
const VerifiedProfileImage = require('../models/VerifiedProfileImage');
const User = require('../models/User');
const { getUserLocale } = require('../utils/localization');

class ProfileImageModerationService {
  constructor() {
    this.aiService = aiService;
    this.model = 'meta-llama/Llama-4-Scout-17B-16E-Instruct';
  }

  async analyzeProfileImage(imageUrl, userId) {
    try {
      const isGoogleProfile = /^(https?:\/\/lh3\.googleusercontent\.com\/a)/i.test(imageUrl) || imageUrl.includes('googleusercontent.com');
      if (isGoogleProfile) {
        return {
          isApproved: true,
          nsfwScore: 0,
          hasContactInfo: false,
          contactInfoDetails: [],
          imageQuality: { resolution: 'medium', clarity: 0.5, lighting: 'acceptable' },
          detailedReport: 'Google profil görseli için moderasyon atlandı',
          photoDescription: 'Google profil görseli',
          detectedObjects: [],
          rejectionReasons: [],
          confidence: 0,
          flags: []
        };
      }

      // Determine user's locale for localized analysis
      let locale = 'en';
      try {
        if (userId) {
          const u = await User.findById(userId).select('deviceLocale');
          locale = getUserLocale(u);
        }
      } catch (_) {}

      const client = await this.aiService.getTogetherClient();

      const prompt = `You are an image moderation assistant for a dating app.
      Output ONLY JSON following the provided schema. Do not include markdown or explanations.
      Language: ${locale}

      Requirements:
      - Provide a localized 'detailedReport' explaining the decision in ${locale}.
      - If rejected, include 'rejectionReasons' array with categorized reasons and localized descriptions in ${locale}.
      - Provide 'photoDescription' in ${locale} that thoroughly describes the content and context of the image.
      - Detect and list 'detectedObjects' (e.g., person, phone, mirror, text, watermark, logo, social handle).
      - Add 'tags' summarizing key attributes (e.g., selfie, indoor, outdoor, low_light, mirror, group, portrait).
      - Fill 'flags' with any notable issues and severities.

      Moderation criteria:
      - Reject if NSFW content, visible contact info, hate symbols/illegal content, or extremely low quality.
      - Approve if safe, no contact info, and acceptable quality.
      `;

      const moderationJsonSchema = {
        type: 'object',
        properties: {
          isApproved: { type: 'boolean' },
          nsfwScore: { type: 'number' },
          hasContactInfo: { type: 'boolean' },
          contactInfoDetails: { type: 'array', items: { type: 'string' } },
          imageQuality: {
            type: 'object',
            properties: {
              resolution: { type: 'string', enum: ['low', 'medium', 'high'] },
              clarity: { type: 'number' },
              lighting: { type: 'string', enum: ['poor', 'acceptable', 'good'] },
            },
            required: ['resolution', 'clarity', 'lighting']
          },
          detailedReport: { type: 'string' },
          photoDescription: { type: 'string' },
          detectedObjects: { type: 'array', items: { type: 'string' } },
          tags: { type: 'array', items: { type: 'string' } },
          flags: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['nsfw', 'contact_info', 'low_quality', 'inappropriate', 'other'] },
                severity: { type: 'string', enum: ['low', 'medium', 'high'] },
                description: { type: 'string' }
              },
              required: ['type', 'severity']
            }
          },
          rejectionReasons: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['nsfw', 'contact_info', 'hate_symbol', 'low_quality', 'other'] },
                description: { type: 'string' }
              },
              required: ['type', 'description']
            }
          }
        },
        required: ['isApproved', 'detailedReport']
      };

      const response = await client.chat.completions.create({
        model: this.model,
        messages: [
          { role: 'system', content: prompt },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: imageUrl } },
            ],
          },
        ],
        max_tokens: 700,
        temperature: 0.1,
        response_format: { type: 'json_object', schema: moderationJsonSchema }
      });

      let content = response.choices[0].message.content;
      
      // Clean up markdown code blocks if present
      content = content.replace(/```json/g, '').replace(/```/g, '').trim();

      let analysis;
      try {
        analysis = JSON.parse(content);
      } catch (e) {
        console.error('Failed to parse AI response:', content);
        // Fallback if parsing fails - default to approval pending manual review? Or reject?
        // Safest is to reject or flag for manual review.
        analysis = {
            isApproved: false,
            nsfwScore: 0,
            hasContactInfo: false,
            detailedReport: "AI Response parsing failed. Manual review required.",
            flags: [{ type: 'other', severity: 'medium', description: 'AI parsing error' }]
        };
      }

      // Ensure flags is an array
      if (!analysis.flags) analysis.flags = [];
      
      const updateDoc = {
        url: imageUrl,
        userId: userId,
        analyzedAt: new Date(),
        aiProvider: 'together',
        aiModel: this.model,
        aiAnalysis: {
          isApproved: analysis.isApproved,
          nsfwScore: analysis.nsfwScore || 0,
          hasContactInfo: analysis.hasContactInfo || false,
          contactInfoDetails: analysis.contactInfoDetails || [],
          imageQuality: analysis.imageQuality || { resolution: 'medium', clarity: 0.5, lighting: 'acceptable' },
          detailedReport: analysis.detailedReport || '',
          photoDescription: analysis.photoDescription || '',
          detectedObjects: analysis.detectedObjects || [],
          tags: analysis.tags || [],
          rejectionReasons: analysis.rejectionReasons || [],
          confidence: 0.9,
          flags: analysis.flags
        },
        finalStatus: analysis.isApproved ? 'approved' : 'rejected'
      };

      const verifiedImage = await VerifiedProfileImage.findOneAndUpdate(
        { url: imageUrl },
        updateDoc,
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );

      return verifiedImage.aiAnalysis;

    } catch (error) {
      console.error('Profile Image Moderation Error:', error);
      // In case of error, we might want to fail open or closed. 
      // Failsafe: Reject to be safe? Or Approve to not block user?
      // Let's return a safe default that flags for manual review.
      return {
        isApproved: false,
        detailedReport: "System error during analysis.",
        flags: [{ type: 'other', severity: 'high', description: error.message }]
      };
    }
  }

  async analyzeFaceVerification(imageUrl, userId) {
    try {
      // Determine user's locale for localized analysis
      let locale = 'en';
      try {
        if (userId) {
          const u = await User.findById(userId).select('deviceLocale');
          locale = getUserLocale(u);
        }
      } catch (_) {}

      const client = await this.aiService.getTogetherClient();

      const prompt = `You are a face verification assistant for a dating app.
      Output ONLY JSON following the provided schema. Do not include markdown or explanations.
      Language: ${locale}

      Requirements:
      - Verify if the image is a valid selfie for identity verification.
      - It MUST be a real human face.
      - It MUST be clearly visible, good lighting, sharp (not blurry).
      - It MUST contain only ONE person.
      - No sunglasses, masks, or heavy obstructions covering the face.
      - No screenshots or digital screens.
      - Provide a localized 'detailedReport' explaining the decision in ${locale}.
      - If rejected, include 'rejectionReasons' array with categorized reasons and localized descriptions in ${locale}.

      Moderation criteria:
      - Reject if: No face found, multiple faces, face obstructed (mask/sunglasses), blurry/low quality, screenshot of a screen, too dark/bright.
      - Approve if: Clear, single human face, good lighting, direct camera view.
      `;

      const verificationJsonSchema = {
        type: 'object',
        properties: {
          isApproved: { type: 'boolean' },
          confidence: { type: 'number' },
          imageQuality: {
            type: 'object',
            properties: {
              resolution: { type: 'string', enum: ['low', 'medium', 'high'] },
              clarity: { type: 'number' },
              lighting: { type: 'string', enum: ['poor', 'acceptable', 'good'] },
            },
            required: ['resolution', 'clarity', 'lighting']
          },
          detailedReport: { type: 'string' },
          rejectionReasons: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['no_face', 'multiple_faces', 'obstructed', 'low_quality', 'fake/screen', 'other'] },
                description: { type: 'string' }
              },
              required: ['type', 'description']
            }
          }
        },
        required: ['isApproved', 'detailedReport']
      };

      const response = await client.chat.completions.create({
        model: this.model,
        messages: [
          { role: 'system', content: prompt },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: imageUrl } },
            ],
          },
        ],
        max_tokens: 500,
        temperature: 0.1,
        response_format: { type: 'json_object', schema: verificationJsonSchema }
      });

      let content = response.choices[0].message.content;
      
      // Clean up markdown code blocks if present
      content = content.replace(/```json/g, '').replace(/```/g, '').trim();

      let analysis;
      try {
        analysis = JSON.parse(content);
      } catch (e) {
        console.error('Failed to parse AI response for verification:', content);
        analysis = {
            isApproved: false,
            detailedReport: "AI Response parsing failed. Manual review required.",
            rejectionReasons: [{ type: 'other', description: 'AI parsing error' }]
        };
      }
      
      return analysis;

    } catch (error) {
      console.error('Face Verification Analysis Error:', error);
      return {
        isApproved: false,
        detailedReport: "System error during analysis.",
        rejectionReasons: [{ type: 'other', description: error.message }]
      };
    }
  }
}

module.exports = new ProfileImageModerationService();
