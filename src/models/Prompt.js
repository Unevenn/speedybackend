const mongoose = require('mongoose');

const promptSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  },
  text: {
    type: String,
    required: true,
    trim: true,
    maxlength: 5000
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: false,
    default: null
  },
  locale: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    default: 'en'
  },
  seconds: {
    type: Number,
    required: false,
    min: 1,
    max: 300000,
    default: 120 // Default 2 minutes (120 seconds)
  },
  allowBlock: {
    type: Boolean,
    required: false,
    default: false
  },
  allowVoice: {
    type: Boolean,
    required: false,
    default: false
  },
  voiceId: {
    type: String,
    required: false,
    trim: true,
    default: ''
  },
  voiceModelId: {
    type: String,
    required: false,
    trim: true,
    default: 'eleven_multilingual_v2'
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Index for efficient queries
promptSchema.index({ title: 1 });
promptSchema.index({ locale: 1 });
promptSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Prompt', promptSchema);
