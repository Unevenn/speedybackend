const Prompt = require('../models/Prompt');
const { validationResult } = require('express-validator');

// Yeni prompt oluştur
exports.createPrompt = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { title, text, locale, seconds, userId, allowBlock, allowVoice, voiceId, voiceModelId } = req.body;

    const prompt = new Prompt({
      title,
      text,
      locale,
      seconds,
      userId,
      allowBlock: !!allowBlock,
      allowVoice: !!allowVoice,
      voiceId: voiceId || '',
      voiceModelId: voiceModelId || 'eleven_multilingual_v2'
    });

    await prompt.save();
    await prompt.populate('userId', 'name profileImages other');

    res.status(201).json({
      success: true,
      message: 'Prompt created successfully',
      data: prompt
    });
  } catch (error) {
    console.error('Create prompt error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
};

// Tüm prompt'ları getir
exports.getAllPrompts = async (req, res) => {
  try {
    const { locale, page = 1, limit = 10, allowBlock } = req.query;
    
    const filter = {};
    if (locale) {
      filter.locale = locale;
    }
    if (typeof allowBlock !== 'undefined' && allowBlock !== '') {
      const val = allowBlock === 'true' || allowBlock === true;
      filter.allowBlock = val;
    }

    const skip = (page - 1) * limit;
    
    const prompts = await Prompt.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .populate('userId', 'name profileImages other');

    const total = await Prompt.countDocuments(filter);

    res.status(200).json({
      success: true,
      data: prompts,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Get prompts error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
};

// ID ile prompt getir
exports.getPromptById = async (req, res) => {
  try {
    const { id } = req.params;

    const prompt = await Prompt.findById(id)
      .populate('userId', 'name profileImages other');

    if (!prompt) {
      return res.status(404).json({
        success: false,
        message: 'Prompt not found'
      });
    }

    res.status(200).json({
      success: true,
      data: prompt
    });
  } catch (error) {
    console.error('Get prompt error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
};

// Prompt güncelle
exports.updatePrompt = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { id } = req.params;
    const { title, text, locale, seconds, userId, allowBlock, allowVoice, voiceId, voiceModelId } = req.body;

    let prompt = await Prompt.findByIdAndUpdate(
      id,
      { title, text, locale, seconds, userId, allowBlock, allowVoice, voiceId, voiceModelId },
      { new: true, runValidators: true }
    );

    console.log('Updated prompt:', prompt);
    if (!prompt) {
      return res.status(404).json({
        success: false,
        message: 'Prompt not found'
      });
    }

    if (prompt) {
      prompt = await prompt.populate('userId', 'name profileImages other');
    }

    res.status(200).json({
      success: true,
      message: 'Prompt updated successfully',
      data: prompt
    });
  } catch (error) {
    console.error('Update prompt error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
};

// Prompt sil
exports.deletePrompt = async (req, res) => {
  try {
    const { id } = req.params;

    const prompt = await Prompt.findByIdAndDelete(id);

    if (!prompt) {
      return res.status(404).json({
        success: false,
        message: 'Prompt not found'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Prompt deleted successfully'
    });
  } catch (error) {
    console.error('Delete prompt error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
};

// Locale'e göre prompt'ları getir
exports.getPromptsByLocale = async (req, res) => {
  try {
    const { locale } = req.params;
    
    const prompts = await Prompt.find({ locale })
      .sort({ createdAt: -1 })
      .populate('userId', 'name profileImages other');

    res.status(200).json({
      success: true,
      data: prompts
    });
  } catch (error) {
    console.error('Get prompts by locale error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
};

// Rastgele prompt getir
exports.getRandomPrompt = async (req, res) => {
  try {
    const { locale } = req.query;
    
    const filter = {};
    if (locale) {
      filter.locale = locale;
    }

    const prompts = await Prompt.aggregate([
      { $match: filter },
      { $sample: { size: 1 } }
    ]);

    if (prompts.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'No prompts found'
      });
    }

    res.status(200).json({
      success: true,
      data: prompts[0]
    });
  } catch (error) {
    console.error('Get random prompt error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
};

// Prompt istatistikleri
exports.getPromptStats = async (req, res) => {
  try {
    const stats = await Prompt.aggregate([
      {
        $group: {
          _id: '$locale',
          count: { $sum: 1 }
        }
      },
      {
        $sort: { count: -1 }
      }
    ]);

    const totalPrompts = await Prompt.countDocuments();

    res.status(200).json({
      success: true,
      data: {
        total: totalPrompts,
        byLocale: stats
      }
    });
  } catch (error) {
    console.error('Get prompt stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
};

// allowBlock alanını ayarla
exports.setAllowBlock = async (req, res) => {
  try {
    const { id } = req.params;
    const { allowBlock } = req.body;
    const value = allowBlock === 'true' || allowBlock === true;
    let prompt = await Prompt.findByIdAndUpdate(
      id,
      { allowBlock: value },
      { new: true, runValidators: true }
    );
    if (!prompt) {
      return res.status(404).json({
        success: false,
        message: 'Prompt not found'
      });
    }
    prompt = await prompt.populate('userId', 'name profileImages other');
    res.status(200).json({
      success: true,
      message: 'allowBlock updated',
      data: prompt
    });
  } catch (error) {
    console.error('Set allowBlock error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
};
