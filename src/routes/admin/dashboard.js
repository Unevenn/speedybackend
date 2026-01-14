const express = require('express');
const User = require('../../models/User');
const Match = require('../../models/Match');
const Message = require('../../models/Message');
const Notification = require('../../models/Notification');
const { protectAdminRoute } = require('../../middleware/adminAuth');
// const { rateLimiter } = require('../../middleware/rateLimiter'); // Rate limiter removed for admin routes

const router = express.Router();

// Apply admin protection to all routes
router.use(protectAdminRoute);

// Rate limiting for admin endpoints - REMOVED
// const adminLimiter = rateLimiter({
//     windowMs: 15 * 60 * 1000, // 15 minutes
//     max: 100 // 100 requests per window
// });

  // @route   GET /api/admin/dashboard
  // @desc    Get admin dashboard statistics
  // @access  Private (Admin only)
  router.get('/', async (req, res) => {
    try {
    // Gerçek kullanıcılar (other: false) - cinsiyet bazlı
    const realUserStats = await User.aggregate([
      { $match: { other: { $ne: true } } },
      {
        $group: {
          _id: '$gender',
          count: { $sum: 1 }
        }
      }
    ]);

    // Bot kullanıcılar (other: true) - cinsiyet bazlı
    const botUserStats = await User.aggregate([
      { $match: { other: true } },
      {
        $group: {
          _id: '$gender',
          count: { $sum: 1 }
        }
      }
    ]);

    // DeviceCountry istatistikleri - sadece gerçek kullanıcılar (other: false)
    const deviceCountryStats = await User.aggregate([
      { 
        $match: { 
          deviceCountry: { $exists: true, $ne: null, $ne: '' },
          other: { $ne: true } // Sadece gerçek kullanıcılar
        } 
      },
      {
        $group: {
          _id: '$deviceCountry',
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 10 } // En çok kullanılan 10 ülke
    ]);


    const deviceLocaleStats = await User.aggregate([
      { 
        $match: { 
          deviceLocale: { $exists: true, $ne: null, $ne: '' },
          other: { $ne: true } // Sadece gerçek kullanıcılar
        } 
      },
      {
        $group: {
          _id: '$deviceLocale',
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 10 } // En çok kullanılan 10 locale
    ]);

    // Toplam kullanıcı sayıları
    const totalRealUsers = await User.countDocuments({ other: { $ne: true } });
    const totalBotUsers = await User.countDocuments({ other: true });
    const totalUsers = await User.countDocuments();

    // Online kullanıcı sayısı (son 30 dakika)
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
    const onlineUsers = await User.countDocuments({
      lastSeen: { $gte: thirtyMinutesAgo },
      other: { $ne: true } // Sadece gerçek kullanıcılar
    });

    // Sonuçları formatla
    const formatGenderStats = (stats) => {
      const result = {
        male: 0,
        female: 0,
        'non-binary': 0,
        other: 0,
        undefined: 0
      };
      
      stats.forEach(stat => {
        if (stat._id) {
          result[stat._id] = stat.count;
        } else {
          result.undefined = stat.count;
        }
      });
      
      return result;
    };

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const yesterdayStart = new Date(todayStart);
    yesterdayStart.setDate(todayStart.getDate() - 1);
    const weekStart = new Date(todayStart);
    const offset = (todayStart.getDay() + 6) % 7; // Monday as start of week
    weekStart.setDate(todayStart.getDate() - offset);
    const monthStart = new Date(todayStart.getFullYear(), todayStart.getMonth(), 1);

    const [todayTotal, yesterdayTotal, weekTotal, monthTotal] = await Promise.all([
      User.countDocuments({ createdAt: { $gte: todayStart } }),
      User.countDocuments({ createdAt: { $gte: yesterdayStart, $lt: todayStart } }),
      User.countDocuments({ createdAt: { $gte: weekStart } }),
      User.countDocuments({ createdAt: { $gte: monthStart } })
    ]);

    const countReferrerByRange = async (start, end) => {
      const base = { createdAt: { $gte: start, ...(end ? { $lt: end } : {}) } };
      const organic = await User.countDocuments({
        ...base,
        referrer: { $regex: /(utm_medium=(organic|direct)|organic|direct)/i }
      });
      const google = await User.countDocuments({
        ...base,
        referrer: { $regex: /(google|play\.google|gclid|utm_source=google)/i }
      });
      const facebook = await User.countDocuments({
        ...base,
        referrer: { $regex: /(facebook|apps\.facebook\.com|fbclid|utm_source=facebook)/i }
      });
      const instagram = await User.countDocuments({
        ...base,
        referrer: { $regex: /(instagram|utm_source=instagram)/i }
      });
      const total = await User.countDocuments(base);
      const unknownExplicit = await User.countDocuments({
        ...base,
        $or: [
          { referrer: { $exists: false } },
          { referrer: null },
          { referrer: '' }
        ]
      });
      const categorized = organic + google + facebook + instagram;
      const unknown = Math.max(0, total - categorized);
      return {
        organic,
        google,
        facebook,
        instagram,
        unknown: Math.max(unknown, unknownExplicit)
      };
    };

    const [todayReferrers, yesterdayReferrers, weekReferrers, monthReferrers] = await Promise.all([
      countReferrerByRange(todayStart, null),
      countReferrerByRange(yesterdayStart, todayStart),
      countReferrerByRange(weekStart, null),
      countReferrerByRange(monthStart, null)
    ]);

    // IP-based stats
    const ipTopCountries = await User.aggregate([
      {
        $match: {
          'ipInfo.country': { $exists: true, $ne: null, $ne: '' }
        }
      },
      {
        $group: {
          _id: '$ipInfo.country',
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 10 }
    ]);

    const ipTopCities = await User.aggregate([
      {
        $match: {
          'ipInfo.city': { $exists: true, $ne: null, $ne: '' }
        }
      },
      {
        $group: {
          _id: '$ipInfo.city',
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 10 }
    ]);

    const ipTopISPs = await User.aggregate([
      {
        $match: {
          'ipInfo.isp': { $exists: true, $ne: null, $ne: '' }
        }
      },
      {
        $group: {
          _id: '$ipInfo.isp',
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 10 }
    ]);

    const response = {
      success: true,
      data: {
        metrics: {
          totalUsers,
          totalRealUsers,
          totalBotUsers,
          onlineUsers,
        },
        quickStats: {
          today: todayTotal,
          yesterday: yesterdayTotal,
          thisWeek: weekTotal,
          thisMonth: monthTotal
        },
        referrerStats: {
          today: todayReferrers,
          yesterday: yesterdayReferrers,
          thisWeek: weekReferrers,
          thisMonth: monthReferrers
        },
        ipStats: {
          topCountries: ipTopCountries,
          topCities: ipTopCities,
          topISPs: ipTopISPs
        },
        users: {
          real: formatGenderStats(realUserStats),
          bot: formatGenderStats(botUserStats)
        },
        deviceStats: {
          topCountries: deviceCountryStats,
          topLocales: deviceLocaleStats
        }
      }
    };

    res.status(200).json(response);

  } catch (error) {
    console.error('Dashboard stats error:', error);
    res.status(500).json({
      success: false,
      message: 'İstatistikler alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/dashboard/user-growth
// @desc    Get user growth analytics with time-based filtering
// @access  Private (Admin only)
router.get('/user-growth', async (req, res) => {
  try {
    const { period = 'daily', days = 30 } = req.query;
    
    // Calculate date range
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(endDate.getDate() - parseInt(days));
    
    // Determine grouping format based on period
    let dateFormat;
    let groupBy;
    
    switch (period) {
      case 'monthly':
        dateFormat = '%Y-%m';
        groupBy = { 
          year: { $year: '$createdAt' },
          month: { $month: '$createdAt' }
        };
        break;
      case 'weekly':
        dateFormat = '%Y-%U';
        groupBy = { 
          year: { $year: '$createdAt' },
          week: { $week: '$createdAt' }
        };
        break;
      case 'daily':
      default:
        dateFormat = '%Y-%m-%d';
        groupBy = { 
          year: { $year: '$createdAt' },
          month: { $month: '$createdAt' },
          day: { $dayOfMonth: '$createdAt' }
        };
        break;
    }

    // Get user growth data for real users
    const realUserGrowth = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate },
          other: { $ne: true } // Sadece gerçek kullanıcılar
        }
      },
      {
        $group: {
          _id: groupBy,
          count: { $sum: 1 },
          dateStr: { $first: { $dateToString: { format: dateFormat, date: '$createdAt' } } }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1, '_id.week': 1 } }
    ]);

    // Get user growth data for bot users
    const botUserGrowth = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate },
          other: true // Sadece bot kullanıcılar
        }
      },
      {
        $group: {
          _id: groupBy,
          count: { $sum: 1 },
          dateStr: { $first: { $dateToString: { format: dateFormat, date: '$createdAt' } } }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1, '_id.week': 1 } }
    ]);

    // Get total user growth (all users)
    const totalUserGrowth = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate }
        }
      },
      {
        $group: {
          _id: groupBy,
          count: { $sum: 1 },
          dateStr: { $first: { $dateToString: { format: dateFormat, date: '$createdAt' } } }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1, '_id.week': 1 } }
    ]);

    // Calculate cumulative data
    let realCumulative = 0;
    let botCumulative = 0;
    let totalCumulative = 0;

    const realUserGrowthWithCumulative = realUserGrowth.map(item => {
      realCumulative += item.count;
      return {
        ...item,
        cumulative: realCumulative
      };
    });

    const botUserGrowthWithCumulative = botUserGrowth.map(item => {
      botCumulative += item.count;
      return {
        ...item,
        cumulative: botCumulative
      };
    });

    const totalUserGrowthWithCumulative = totalUserGrowth.map(item => {
      totalCumulative += item.count;
      return {
        ...item,
        cumulative: totalCumulative
      };
    });

    const response = {
      success: true,
      data: {
        period,
        days: parseInt(days),
        startDate,
        endDate,
        realUsers: realUserGrowthWithCumulative,
        botUsers: botUserGrowthWithCumulative,
        totalUsers: totalUserGrowthWithCumulative,
        summary: {
          totalRealUsersInPeriod: realUserGrowth.reduce((sum, item) => sum + item.count, 0),
          totalBotUsersInPeriod: botUserGrowth.reduce((sum, item) => sum + item.count, 0),
          totalUsersInPeriod: totalUserGrowth.reduce((sum, item) => sum + item.count, 0)
        }
      }
    };

    res.status(200).json(response);

  } catch (error) {
    console.error('User growth analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Kullanıcı büyüme analizi alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/dashboard/user-activity
// @desc    Get user activity analytics for chart
// @access  Private (Admin only)
router.get('/user-activity', async (req, res) => {
  try {
    const { days = 30 } = req.query;
    const endDate = new Date();
    const startDate = new Date(endDate);
    startDate.setDate(endDate.getDate() - parseInt(days));

    const activityData = await User.aggregate([
      {
        $match: {
          lastSeen: { $gte: startDate },
          other: { $ne: true } // Sadece gerçek kullanıcılar
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$lastSeen' },
            month: { $month: '$lastSeen' },
            day: { $dayOfMonth: '$lastSeen' }
          },
          users: { $sum: 1 },
          dayStr: { $first: { $dateToString: { format: '%Y-%m-%d', date: '$lastSeen' } } }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } }
    ]);

    const formattedData = activityData.map(item => ({
      day: item._id.day,
      users: item.users,
      date: item.dateStr
    }));

    res.status(200).json({
      success: true,
      data: formattedData
    });

  } catch (error) {
    console.error('User activity stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Aktivite verileri alınırken hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/dashboard/daily-users
// @desc    Get daily user count analytics (how many users joined each day)
// @access  Private (Admin only)
router.get('/daily-users', async (req, res) => {
  try {
    const { days = 30 } = req.query;
    
    // Calculate date range
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(endDate.getDate() - parseInt(days));
    
    // Get daily user registration data for real users
    const dailyRealUsers = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate },
          other: { $ne: true } // Sadece gerçek kullanıcılar
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' },
            day: { $dayOfMonth: '$createdAt' }
          },
          count: { $sum: 1 },
          dateStr: { 
            $first: { 
              $dateToString: { 
                format: '%Y-%m-%d', 
                date: '$createdAt' 
              } 
            } 
          }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } }
    ]);

    // Get daily user registration data for bot users
    const dailyBotUsers = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate },
          other: true // Sadece bot kullanıcılar
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' },
            day: { $dayOfMonth: '$createdAt' }
          },
          count: { $sum: 1 },
          dateStr: { 
            $first: { 
              $dateToString: { 
                format: '%Y-%m-%d', 
                date: '$createdAt' 
              } 
            } 
          }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } }
    ]);

    // Get daily user registration data for all users
    const dailyTotalUsers = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate }
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' },
            day: { $dayOfMonth: '$createdAt' }
          },
          count: { $sum: 1 },
          dateStr: { 
            $first: { 
              $dateToString: { 
                format: '%Y-%m-%d', 
                date: '$createdAt' 
              } 
            } 
          }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } }
    ]);

    // Create a complete date range to fill missing days with 0
    const dateRange = [];
    const currentDate = new Date(startDate);
    
    while (currentDate <= endDate) {
      const dateStr = currentDate.toISOString().split('T')[0];
      dateRange.push({
        dateStr,
        year: currentDate.getFullYear(),
        month: currentDate.getMonth() + 1,
        day: currentDate.getDate()
      });
      currentDate.setDate(currentDate.getDate() + 1);
    }

    // Fill missing dates with 0 count
    const fillMissingDates = (data) => {
      return dateRange.map(dateInfo => {
        const existingData = data.find(item => item.dateStr === dateInfo.dateStr);
        return existingData || {
          _id: {
            year: dateInfo.year,
            month: dateInfo.month,
            day: dateInfo.day
          },
          count: 0,
          dateStr: dateInfo.dateStr
        };
      });
    };

    const completeRealUsers = fillMissingDates(dailyRealUsers);
    const completeBotUsers = fillMissingDates(dailyBotUsers);
    const completeTotalUsers = fillMissingDates(dailyTotalUsers);

    const aggregateDailyByRegex = async (regex) => {
      const data = await User.aggregate([
        {
          $match: {
            createdAt: { $gte: startDate, $lte: endDate },
            referrer: { $regex: regex }
          }
        },
        {
          $group: {
            _id: {
              year: { $year: '$createdAt' },
              month: { $month: '$createdAt' },
              day: { $dayOfMonth: '$createdAt' }
            },
            count: { $sum: 1 },
            dateStr: {
              $first: {
                $dateToString: {
                  format: '%Y-%m-%d',
                  date: '$createdAt'
                }
              }
            }
          }
        },
        { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } }
      ]);
      return fillMissingDates(data);
    };

    const organicSeries = await aggregateDailyByRegex(/(utm_medium=(organic|direct)|organic|direct)/i);
    const googleSeries = await aggregateDailyByRegex(/(google|play\.google|gclid|utm_source=google)/i);
    const facebookSeries = await aggregateDailyByRegex(/(facebook|apps\.facebook\.com|fbclid|utm_source=facebook)/i);
    const instagramSeries = await aggregateDailyByRegex(/(instagram|utm_source=instagram)/i);

    const unknownSeries = completeTotalUsers.map((t) => {
      const ds = t.dateStr;
      const sumKnown =
        (organicSeries.find((x) => x.dateStr === ds)?.count || 0) +
        (googleSeries.find((x) => x.dateStr === ds)?.count || 0) +
        (facebookSeries.find((x) => x.dateStr === ds)?.count || 0) +
        (instagramSeries.find((x) => x.dateStr === ds)?.count || 0);
      const c = t.count - sumKnown;
      return {
        _id: t._id,
        count: c < 0 ? 0 : c,
        dateStr: t.dateStr
      };
    });

    const response = {
      success: true,
      data: {
        days: parseInt(days),
        startDate,
        endDate,
        realUsers: completeRealUsers,
        botUsers: completeBotUsers,
        totalUsers: completeTotalUsers,
        referrers: {
          organic: organicSeries,
          google: googleSeries,
          facebook: facebookSeries,
          instagram: instagramSeries,
          unknown: unknownSeries
        },
        summary: {
          totalRealUsersInPeriod: completeRealUsers.reduce((sum, item) => sum + item.count, 0),
          totalBotUsersInPeriod: completeBotUsers.reduce((sum, item) => sum + item.count, 0),
          totalUsersInPeriod: completeTotalUsers.reduce((sum, item) => sum + item.count, 0),
          averageRealUsersPerDay: Math.round(completeRealUsers.reduce((sum, item) => sum + item.count, 0) / parseInt(days)),
          averageBotUsersPerDay: Math.round(completeBotUsers.reduce((sum, item) => sum + item.count, 0) / parseInt(days)),
          averageTotalUsersPerDay: Math.round(completeTotalUsers.reduce((sum, item) => sum + item.count, 0) / parseInt(days))
        }
      }
    };

    res.status(200).json(response);

  } catch (error) {
    console.error('Daily users analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Günlük kullanıcı analizi alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/dashboard/weekly-users
// @desc    Get weekly user registration analytics
// @access  Private (Admin only)
router.get('/weekly-users', async (req, res) => {
  try {
    const { weeks = 12 } = req.query;
    
    // Calculate date range
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(endDate.getDate() - (parseInt(weeks) * 7));
    
    // Get weekly user registration data for real users
    const weeklyRealUsers = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate },
          other: { $ne: true } // Sadece gerçek kullanıcılar
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            week: { $week: '$createdAt' }
          },
          count: { $sum: 1 },
          startOfWeek: {
            $min: '$createdAt'
          }
        }
      },
      { $sort: { '_id.year': 1, '_id.week': 1 } }
    ]);

    // Get weekly user registration data for bot users
    const weeklyBotUsers = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate },
          other: true // Sadece bot kullanıcılar
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            week: { $week: '$createdAt' }
          },
          count: { $sum: 1 },
          startOfWeek: {
            $min: '$createdAt'
          }
        }
      },
      { $sort: { '_id.year': 1, '_id.week': 1 } }
    ]);

    // Get weekly user registration data for all users
    const weeklyTotalUsers = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate }
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            week: { $week: '$createdAt' }
          },
          count: { $sum: 1 },
          startOfWeek: {
            $min: '$createdAt'
          }
        }
      },
      { $sort: { '_id.year': 1, '_id.week': 1 } }
    ]);

    const aggregateWeeklyByRegex = async (regex) => {
      return User.aggregate([
        {
          $match: {
            createdAt: { $gte: startDate, $lte: endDate },
            referrer: { $regex: regex }
          }
        },
        {
          $group: {
            _id: {
              year: { $year: '$createdAt' },
              week: { $week: '$createdAt' }
            },
            count: { $sum: 1 },
            startOfWeek: { $min: '$createdAt' }
          }
        },
        { $sort: { '_id.year': 1, '_id.week': 1 } }
      ]);
    };

    const organicSeries = await aggregateWeeklyByRegex(/(utm_medium=(organic|direct)|organic|direct)/i);
    const googleSeries = await aggregateWeeklyByRegex(/(google|play\.google|gclid|utm_source=google)/i);
    const facebookSeries = await aggregateWeeklyByRegex(/(facebook|apps\.facebook\.com|fbclid|utm_source=facebook)/i);
    const instagramSeries = await aggregateWeeklyByRegex(/(instagram|utm_source=instagram)/i);

    const unknownSeries = weeklyTotalUsers.map((t) => {
      const key = `${t._id.year}-${t._id.week}`;
      const sumKnown =
        (organicSeries.find((x) => `${x._id.year}-${x._id.week}` === key)?.count || 0) +
        (googleSeries.find((x) => `${x._id.year}-${x._id.week}` === key)?.count || 0) +
        (facebookSeries.find((x) => `${x._id.year}-${x._id.week}` === key)?.count || 0) +
        (instagramSeries.find((x) => `${x._id.year}-${x._id.week}` === key)?.count || 0);
      const c = t.count - sumKnown;
      return {
        _id: t._id,
        count: c < 0 ? 0 : c,
        startOfWeek: t.startOfWeek
      };
    });

    const response = {
      success: true,
      data: {
        weeks: parseInt(weeks),
        startDate,
        endDate,
        realUsers: weeklyRealUsers,
        botUsers: weeklyBotUsers,
        totalUsers: weeklyTotalUsers,
        referrers: {
          organic: organicSeries,
          google: googleSeries,
          facebook: facebookSeries,
          instagram: instagramSeries,
          unknown: unknownSeries
        },
        summary: {
          totalRealUsersInPeriod: weeklyRealUsers.reduce((sum, item) => sum + item.count, 0),
          totalBotUsersInPeriod: weeklyBotUsers.reduce((sum, item) => sum + item.count, 0),
          totalUsersInPeriod: weeklyTotalUsers.reduce((sum, item) => sum + item.count, 0),
          averageRealUsersPerWeek: Math.round(weeklyRealUsers.reduce((sum, item) => sum + item.count, 0) / parseInt(weeks)),
          averageBotUsersPerWeek: Math.round(weeklyBotUsers.reduce((sum, item) => sum + item.count, 0) / parseInt(weeks)),
          averageTotalUsersPerWeek: Math.round(weeklyTotalUsers.reduce((sum, item) => sum + item.count, 0) / parseInt(weeks))
        }
      }
    };

    res.status(200).json(response);

  } catch (error) {
    console.error('Weekly users analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Haftalık kullanıcı analizi alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/dashboard/monthly-users
// @desc    Get monthly user registration analytics
// @access  Private (Admin only)
router.get('/monthly-users', async (req, res) => {
  try {
    const { months = 12 } = req.query;
    
    // Calculate date range
    const endDate = new Date();
    const startDate = new Date();
    startDate.setMonth(endDate.getMonth() - parseInt(months));
    
    // Get monthly user registration data for real users
    const monthlyRealUsers = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate },
          other: { $ne: true } // Sadece gerçek kullanıcılar
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          count: { $sum: 1 },
          monthStr: {
            $first: {
              $dateToString: {
                format: '%Y-%m',
                date: '$createdAt'
              }
            }
          }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    // Get monthly user registration data for bot users
    const monthlyBotUsers = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate },
          other: true // Sadece bot kullanıcılar
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          count: { $sum: 1 },
          monthStr: {
            $first: {
              $dateToString: {
                format: '%Y-%m',
                date: '$createdAt'
              }
            }
          }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    // Get monthly user registration data for all users
    const monthlyTotalUsers = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate }
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          count: { $sum: 1 },
          monthStr: {
            $first: {
              $dateToString: {
                format: '%Y-%m',
                date: '$createdAt'
              }
            }
          }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    const aggregateMonthlyByRegex = async (regex) => {
      return User.aggregate([
        {
          $match: {
            createdAt: { $gte: startDate, $lte: endDate },
            referrer: { $regex: regex }
          }
        },
        {
          $group: {
            _id: {
              year: { $year: '$createdAt' },
              month: { $month: '$createdAt' }
            },
            count: { $sum: 1 },
            monthStr: {
              $first: {
                $dateToString: { format: '%Y-%m', date: '$createdAt' }
              }
            }
          }
        },
        { $sort: { '_id.year': 1, '_id.month': 1 } }
      ]);
    };

    const organicSeries = await aggregateMonthlyByRegex(/(utm_medium=(organic|direct)|organic|direct)/i);
    const googleSeries = await aggregateMonthlyByRegex(/(google|play\.google|gclid|utm_source=google)/i);
    const facebookSeries = await aggregateMonthlyByRegex(/(facebook|apps\.facebook\.com|fbclid|utm_source=facebook)/i);
    const instagramSeries = await aggregateMonthlyByRegex(/(instagram|utm_source=instagram)/i);

    const unknownSeries = monthlyTotalUsers.map((t) => {
      const key = `${t._id.year}-${t._id.month}`;
      const sumKnown =
        (organicSeries.find((x) => `${x._id.year}-${x._id.month}` === key)?.count || 0) +
        (googleSeries.find((x) => `${x._id.year}-${x._id.month}` === key)?.count || 0) +
        (facebookSeries.find((x) => `${x._id.year}-${x._id.month}` === key)?.count || 0) +
        (instagramSeries.find((x) => `${x._id.year}-${x._id.month}` === key)?.count || 0);
      const c = t.count - sumKnown;
      return {
        _id: t._id,
        count: c < 0 ? 0 : c,
        monthStr: t.monthStr
      };
    });

    const response = {
      success: true,
      data: {
        months: parseInt(months),
        startDate,
        endDate,
        realUsers: monthlyRealUsers,
        botUsers: monthlyBotUsers,
        totalUsers: monthlyTotalUsers,
        referrers: {
          organic: organicSeries,
          google: googleSeries,
          facebook: facebookSeries,
          instagram: instagramSeries,
          unknown: unknownSeries
        },
        summary: {
          totalRealUsersInPeriod: monthlyRealUsers.reduce((sum, item) => sum + item.count, 0),
          totalBotUsersInPeriod: monthlyBotUsers.reduce((sum, item) => sum + item.count, 0),
          totalUsersInPeriod: monthlyTotalUsers.reduce((sum, item) => sum + item.count, 0),
          averageRealUsersPerMonth: Math.round(monthlyRealUsers.reduce((sum, item) => sum + item.count, 0) / parseInt(months)),
          averageBotUsersPerMonth: Math.round(monthlyBotUsers.reduce((sum, item) => sum + item.count, 0) / parseInt(months)),
          averageTotalUsersPerMonth: Math.round(monthlyTotalUsers.reduce((sum, item) => sum + item.count, 0) / parseInt(months))
        }
      }
    };

    res.status(200).json(response);

  } catch (error) {
    console.error('Monthly users analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Aylık kullanıcı analizi alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Country-based user registrations (daily)
router.get('/daily-country-users', async (req, res) => {
  try {
    const { days = 30, limit = 6 } = req.query;
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(endDate.getDate() - parseInt(days));

    const dateRange = [];
    const currentDate = new Date(startDate);
    while (currentDate <= endDate) {
      const dateStr = currentDate.toISOString().split('T')[0];
      dateRange.push({ dateStr, year: currentDate.getFullYear(), month: currentDate.getMonth() + 1, day: currentDate.getDate() });
      currentDate.setDate(currentDate.getDate() + 1);
    }

    const fillMissingDates = (data) => {
      return dateRange.map((dateInfo) => {
        const existing = data.find((x) => x.dateStr === dateInfo.dateStr);
        return (
          existing || {
            _id: { year: dateInfo.year, month: dateInfo.month, day: dateInfo.day },
            count: 0,
            dateStr: dateInfo.dateStr,
          }
        );
      });
    };

    const topCountriesAgg = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate },
          other: false,
          deviceCountry: { $exists: true, $ne: null, $ne: '' },
        },
      },
      { $group: { _id: '$deviceCountry', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: parseInt(limit) },
    ]).option({ allowDiskUse: true });

    const topCountryCodes = topCountriesAgg.map((c) => c._id).filter(Boolean);

    const [dailyAgg] = await User.aggregate([
      {
        $facet: {
          totalUsers: [
            { $match: { createdAt: { $gte: startDate, $lte: endDate } } },
            {
              $group: {
                _id: {
                  year: { $year: '$createdAt' },
                  month: { $month: '$createdAt' },
                  day: { $dayOfMonth: '$createdAt' },
                },
                count: { $sum: 1 },
                dateStr: { $first: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } } },
              },
            },
            { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } },
          ],
          countryUsers: [
            {
              $match: {
                createdAt: { $gte: startDate, $lte: endDate },
                other: false,
                deviceCountry: { $in: topCountryCodes },
              },
            },
            {
              $group: {
                _id: {
                  country: '$deviceCountry',
                  year: { $year: '$createdAt' },
                  month: { $month: '$createdAt' },
                  day: { $dayOfMonth: '$createdAt' },
                },
                count: { $sum: 1 },
                dateStr: { $first: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } } },
              },
            },
            { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } },
          ],
        },
      },
    ]).option({ allowDiskUse: true });

    const countrySeriesMap = new Map();
    for (const row of dailyAgg?.countryUsers || []) {
      const code = row?._id?.country;
      if (!code) continue;
      if (!countrySeriesMap.has(code)) countrySeriesMap.set(code, []);
      countrySeriesMap.get(code).push({
        _id: { year: row._id.year, month: row._id.month, day: row._id.day },
        count: row.count,
        dateStr: row.dateStr,
      });
    }

    const countries = topCountryCodes.map((code) => {
      const series = fillMissingDates(countrySeriesMap.get(code) || []);
      return { code, series };
    });

    res.status(200).json({
      success: true,
      data: {
        days: parseInt(days),
        startDate,
        endDate,
        totalUsers: fillMissingDates(dailyAgg?.totalUsers || []),
        countries,
      },
    });
  } catch (error) {
    console.error('Daily country users analytics error:', error);
    res.status(500).json({ success: false, message: 'Günlük ülke analizi alınırken hata oluştu', error: process.env.NODE_ENV === 'development' ? error.message : undefined });
  }
});

router.get('/weekly-country-users', async (req, res) => {
  try {
    const { weeks = 12, limit = 6 } = req.query;
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(endDate.getDate() - parseInt(weeks) * 7);

    const topCountriesAgg = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate },
          other: false,
          deviceCountry: { $exists: true, $ne: null, $ne: '' },
        },
      },
      { $group: { _id: '$deviceCountry', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: parseInt(limit) },
    ]).option({ allowDiskUse: true });

    const topCountryCodes = topCountriesAgg.map((c) => c._id).filter(Boolean);

    const [weeklyAgg] = await User.aggregate([
      {
        $facet: {
          totalUsers: [
            { $match: { createdAt: { $gte: startDate, $lte: endDate } } },
            {
              $group: {
                _id: { year: { $year: '$createdAt' }, week: { $week: '$createdAt' } },
                count: { $sum: 1 },
                startOfWeek: { $min: '$createdAt' },
              },
            },
            { $sort: { '_id.year': 1, '_id.week': 1 } },
          ],
          countryUsers: [
            {
              $match: {
                createdAt: { $gte: startDate, $lte: endDate },
                other: false,
                deviceCountry: { $in: topCountryCodes },
              },
            },
            {
              $group: {
                _id: {
                  country: '$deviceCountry',
                  year: { $year: '$createdAt' },
                  week: { $week: '$createdAt' },
                },
                count: { $sum: 1 },
                startOfWeek: { $min: '$createdAt' },
              },
            },
            { $sort: { '_id.year': 1, '_id.week': 1 } },
          ],
        },
      },
    ]).option({ allowDiskUse: true });

    const weeklyTotalUsers = weeklyAgg?.totalUsers || [];
    const countrySeriesMap = new Map();
    for (const row of weeklyAgg?.countryUsers || []) {
      const code = row?._id?.country;
      if (!code) continue;
      if (!countrySeriesMap.has(code)) countrySeriesMap.set(code, []);
      countrySeriesMap.get(code).push({
        _id: { year: row._id.year, week: row._id.week },
        count: row.count,
        startOfWeek: row.startOfWeek,
      });
    }

    const countries = topCountryCodes.map((code) => {
      const series = countrySeriesMap.get(code) || [];
      const seriesMap = new Map(series.map((x) => [`${x._id.year}-${x._id.week}`, x]));
      const complete = weeklyTotalUsers.map((t) => {
        const key = `${t._id.year}-${t._id.week}`;
        return seriesMap.get(key) || { _id: t._id, count: 0, startOfWeek: t.startOfWeek };
      });
      return { code, series: complete };
    });

    res.status(200).json({
      success: true,
      data: {
        weeks: parseInt(weeks),
        startDate,
        endDate,
        totalUsers: weeklyTotalUsers,
        countries,
      },
    });
  } catch (error) {
    console.error('Weekly country users analytics error:', error);
    res.status(500).json({ success: false, message: 'Haftalık ülke analizi alınırken hata oluştu', error: process.env.NODE_ENV === 'development' ? error.message : undefined });
  }
});

router.get('/monthly-country-users', async (req, res) => {
  try {
    const { months = 12, limit = 6 } = req.query;
    const endDate = new Date();
    const startDate = new Date();
    startDate.setMonth(endDate.getMonth() - parseInt(months));

    const topCountriesAgg = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: startDate, $lte: endDate },
          other: false,
          deviceCountry: { $exists: true, $ne: null, $ne: '' },
        },
      },
      { $group: { _id: '$deviceCountry', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: parseInt(limit) },
    ]).option({ allowDiskUse: true });

    const topCountryCodes = topCountriesAgg.map((c) => c._id).filter(Boolean);

    const [monthlyAgg] = await User.aggregate([
      {
        $facet: {
          totalUsers: [
            { $match: { createdAt: { $gte: startDate, $lte: endDate } } },
            {
              $group: {
                _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
                count: { $sum: 1 },
                monthStr: { $first: { $dateToString: { format: '%Y-%m', date: '$createdAt' } } },
              },
            },
            { $sort: { '_id.year': 1, '_id.month': 1 } },
          ],
          countryUsers: [
            {
              $match: {
                createdAt: { $gte: startDate, $lte: endDate },
                other: false,
                deviceCountry: { $in: topCountryCodes },
              },
            },
            {
              $group: {
                _id: {
                  country: '$deviceCountry',
                  year: { $year: '$createdAt' },
                  month: { $month: '$createdAt' },
                },
                count: { $sum: 1 },
                monthStr: { $first: { $dateToString: { format: '%Y-%m', date: '$createdAt' } } },
              },
            },
            { $sort: { '_id.year': 1, '_id.month': 1 } },
          ],
        },
      },
    ]).option({ allowDiskUse: true });

    const monthlyTotalUsers = monthlyAgg?.totalUsers || [];
    const countrySeriesMap = new Map();
    for (const row of monthlyAgg?.countryUsers || []) {
      const code = row?._id?.country;
      if (!code) continue;
      if (!countrySeriesMap.has(code)) countrySeriesMap.set(code, []);
      countrySeriesMap.get(code).push({
        _id: { year: row._id.year, month: row._id.month },
        count: row.count,
        monthStr: row.monthStr,
      });
    }

    const countries = topCountryCodes.map((code) => {
      const series = countrySeriesMap.get(code) || [];
      const seriesMap = new Map(series.map((x) => [`${x._id.year}-${x._id.month}`, x]));
      const complete = monthlyTotalUsers.map((t) => {
        const key = `${t._id.year}-${t._id.month}`;
        return seriesMap.get(key) || { _id: t._id, count: 0, monthStr: t.monthStr };
      });
      return { code, series: complete };
    });

    res.status(200).json({
      success: true,
      data: {
        months: parseInt(months),
        startDate,
        endDate,
        totalUsers: monthlyTotalUsers,
        countries,
      },
    });
  } catch (error) {
    console.error('Monthly country users analytics error:', error);
    res.status(500).json({ success: false, message: 'Aylık ülke analizi alınırken hata oluştu', error: process.env.NODE_ENV === 'development' ? error.message : undefined });
  }
});

module.exports = router;
