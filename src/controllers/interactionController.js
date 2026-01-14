const Interaction = require('../models/Interaction');
const { validationResult } = require('express-validator');

// Yeni etkileşim oluştur
exports.createInteraction = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const {
      targetId,
      targetType,
      type,
      data = {}
    } = req.body;

    // Check for duplicate interaction
    const existingInteraction = await Interaction.findOne({
      userId: req.user.id,
      targetId,
      targetType,
      type
    });

    if (existingInteraction) {
      return res.status(200).json({
        success: true,
        message: 'Interaction already exists',
        data: existingInteraction
      });
    }

    const interaction = new Interaction({
      userId: req.user.id,
      targetId,
      targetType,
      type,
      data
    });

    await interaction.save();

    res.status(201).json({
      success: true,
      message: 'Interaction created successfully',
      data: interaction
    });
  } catch (error) {
    console.error('Create interaction error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Kullanıcının etkileşimlerini getir
exports.getUserInteractions = async (req, res) => {
  try {
    const { type, limit = 50, page = 1 } = req.query;
    const userId = req.params.userId || req.user.id;

    // Sadece kendi etkileşimlerini görebilir (admin hariç)
    if (userId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const skip = (page - 1) * limit;
    const query = { userId };
    
    if (type) {
      query.type = type;
    }

    const interactions = await Interaction.find(query)
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip(skip)
      .populate('targetId');

    const total = await Interaction.countDocuments(query);

    res.json({
      success: true,
      data: {
        interactions,
        pagination: {
          current: parseInt(page),
          total: Math.ceil(total / limit),
          count: interactions.length,
          totalRecords: total
        }
      }
    });
  } catch (error) {
    console.error('Get user interactions error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Belirli bir hedefe yapılan etkileşimleri getir
exports.getTargetInteractions = async (req, res) => {
  try {
    const { targetId, targetType } = req.params;
    const { type, limit = 50, page = 1 } = req.query;

    const skip = (page - 1) * limit;
    const query = { targetId, targetType };
    
    if (type) {
      query.type = type;
    }

    const interactions = await Interaction.find(query)
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip(skip)
      .populate('userId', 'name profilePicture');

    const total = await Interaction.countDocuments(query);

    res.json({
      success: true,
      data: {
        interactions,
        pagination: {
          current: parseInt(page),
          total: Math.ceil(total / limit),
          count: interactions.length,
          totalRecords: total
        }
      }
    });
  } catch (error) {
    console.error('Get target interactions error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Etkileşim istatistikleri
exports.getInteractionStats = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const userId = req.params.userId || req.user.id;

    // Sadece kendi istatistiklerini görebilir (admin hariç)
    if (userId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const stats = await Interaction.getInteractionStats(userId, startDate, endDate);

    res.json({
      success: true,
      data: stats
    });
  } catch (error) {
    console.error('Get interaction stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Popüler hedefleri getir
exports.getPopularTargets = async (req, res) => {
  try {
    const { targetType, type, limit = 10 } = req.query;

    if (!targetType) {
      return res.status(400).json({
        success: false,
        message: 'Target type is required'
      });
    }

    const popularTargets = await Interaction.getPopularTargets(
      targetType,
      type,
      parseInt(limit)
    );

    res.json({
      success: true,
      data: popularTargets
    });
  } catch (error) {
    console.error('Get popular targets error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Günlük aktif kullanıcılar (Admin only)
exports.getDailyActiveUsers = async (req, res) => {
  try {
    // Sadece admin erişebilir
    if (req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Admin access required'
      });
    }

    const { date } = req.query;
    const targetDate = date ? new Date(date) : new Date();

    const activeUsers = await Interaction.getDailyActiveUsers(targetDate);

    res.json({
      success: true,
      data: {
        date: targetDate.toISOString().split('T')[0],
        activeUserCount: activeUsers.length,
        activeUsers
      }
    });
  } catch (error) {
    console.error('Get daily active users error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Etkileşim silme (Admin only)
exports.deleteInteraction = async (req, res) => {
  try {
    // Sadece admin silebilir
    if (req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Admin access required'
      });
    }

    const { id } = req.params;

    const interaction = await Interaction.findByIdAndDelete(id);

    if (!interaction) {
      return res.status(404).json({
        success: false,
        message: 'Interaction not found'
      });
    }

    res.json({
      success: true,
      message: 'Interaction deleted successfully'
    });
  } catch (error) {
    console.error('Delete interaction error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Toplu etkileşim oluşturma
exports.createBulkInteractions = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation errors',
        errors: errors.array()
      });
    }

    const { interactions } = req.body;

    if (!Array.isArray(interactions) || interactions.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Interactions array is required'
      });
    }

    // Her etkileşime kullanıcı bilgilerini ekle
    const processedInteractions = interactions.map(interaction => ({
      ...interaction,
      userId: req.user.id
    }));

    const createdInteractions = await Interaction.insertMany(processedInteractions);

    res.status(201).json({
      success: true,
      message: 'Bulk interactions created successfully',
      data: {
        count: createdInteractions.length,
        interactions: createdInteractions
      }
    });
  } catch (error) {
    console.error('Create bulk interactions error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Etkileşim türlerini listele
exports.getInteractionTypes = async (req, res) => {
  try {
    res.json({
      success: true,
      message: 'Interaction types are flexible - any string value is accepted for type and targetType fields'
    });
  } catch (error) {
    console.error('Get interaction types error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};