const express = require('express');
const Purchase = require('../../models/Purchase');
const User = require('../../models/User');
const { protectAdminRoute } = require('../../middleware/adminAuth');
const RevenueCatTransactionController = require('../../controllers/revenueCatTransactionController');

const router = express.Router();

// Apply admin protection to all routes
router.use(protectAdminRoute);

/**
 * @swagger
 * /api/admin/purchases/sync:
 *   post:
 *     summary: Sync transactions from RevenueCat
 *     tags: [Admin Purchases]
 *     parameters:
 *       - in: query
 *         name: fetchAll
 *         schema:
 *           type: boolean
 *         description: If true, fetches all transactions from the beginning. If false, fetches recent ones.
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *         description: Number of transactions to fetch per request
 *       - in: query
 *         name: start_from
 *         schema:
 *           type: string
 *         description: Timestamp (ms) to start fetching from (optional)
 *     responses:
 *       200:
 *         description: Transactions synced successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *       500:
 *         description: Server error
 */
router.post('/sync', RevenueCatTransactionController.syncTransactions);

// @route   GET /api/admin/purchases
// @desc    Get all purchases with pagination and filtering
// @access  Private (Admin only)
router.get('/', async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      sortBy = 'purchaseDate',
      sortOrder = 'desc',
      type,
      store,
      isRenewal,
      isSandbox,
      wasRefunded,
      subscriberCountryCode,
      startDate,
      endDate
    } = req.query;

    const filter = {};
    if (type) filter.type = type;
    if (store) filter.store = store;
    if (isRenewal !== undefined) filter.isRenewal = isRenewal === 'true';
    if (isSandbox !== undefined) filter.isSandbox = isSandbox === 'true';
    if (wasRefunded !== undefined) filter.wasRefunded = wasRefunded === 'true';
    if (subscriberCountryCode) filter.subscriberCountryCode = subscriberCountryCode;
    if (startDate || endDate) {
      filter.purchaseDate = {};
      if (startDate) filter.purchaseDate.$gte = new Date(startDate);
      if (endDate) filter.purchaseDate.$lte = new Date(endDate);
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const sortOptions = {};
    sortOptions[sortBy] = sortOrder === 'desc' ? -1 : 1;

    const pipeline = [
      { $match: filter },
      { $sort: sortOptions },
      { $skip: skip },
      { $limit: parseInt(limit) },
      {
        $lookup: {
          from: 'users',
          let: { subId: '$subscriberId' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $eq: [
                    '$_id',
                    { $convert: { input: '$$subId', to: 'objectId', onError: null, onNull: null } }
                  ]
                }
              }
            },
            {
              $project: {
                _id: 1,
                name: 1,
                email: 1,
                profileImages: 1,
                referrer: 1,
                campaignId: 1
              }
            }
          ],
          as: 'subscriberData'
        }
      },
      {
        $addFields: {
          subscriber: { $arrayElemAt: ['$subscriberData', 0] }
        }
      },
      {
        $lookup: {
          from: 'facebook_campaigns',
          localField: 'subscriber.campaignId',
          foreignField: 'campaignId',
          as: 'facebookCampaign'
        }
      },
      {
        $addFields: {
          facebookCampaign: { $arrayElemAt: ['$facebookCampaign', 0] }
        }
      },
      { $project: { subscriberData: 0 } }
    ];

    const [purchases, totalCount] = await Promise.all([
      Purchase.aggregate(pipeline),
      Purchase.countDocuments(filter)
    ]);

    const totalPages = Math.ceil(totalCount / parseInt(limit));

    // Debug: Check if referrer data is present
    if (purchases.length > 0) {
      console.log('Sample purchase subscriber:', JSON.stringify(purchases[0].subscriber, null, 2));
    }

    res.status(200).json({
      success: true,
      data: {
        purchases,
        pagination: {
          currentPage: parseInt(page),
          totalPages,
          totalCount,
          hasNext: parseInt(page) < totalPages,
          hasPrev: parseInt(page) > 1
        }
      }
    });

  } catch (error) {
    console.error('Get purchases error:', error);
    res.status(500).json({
      success: false,
      message: 'Satın alma verileri alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/purchases/:id
// @desc    Get single purchase by ID
// @access  Private (Admin only)
router.get('/:id', async (req, res) => {
  try {
    const purchase = await Purchase.findById(req.params.id);

    if (!purchase) {
      return res.status(404).json({
        success: false,
        message: 'Satın alma kaydı bulunamadı'
      });
    }

    res.status(200).json({
      success: true,
      data: purchase
    });

  } catch (error) {
    console.error('Get purchase error:', error);
    res.status(500).json({
      success: false,
      message: 'Satın alma verisi alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});



// @route   GET /api/admin/purchases/analytics/overview
// @desc    Get purchase analytics overview
// @access  Private (Admin only)
router.get('/analytics/overview', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    console.log('Analytics Overview Request:', { startDate, endDate });

    // Build date filter
    const dateFilter = {};
    if (startDate || endDate) {
      dateFilter.purchaseDate = {};
      if (startDate) dateFilter.purchaseDate.$gte = new Date(startDate);
      if (endDate) dateFilter.purchaseDate.$lte = new Date(endDate);
    }
    console.log('Analytics Overview DateFilter:', JSON.stringify(dateFilter, null, 2));

    // Debug: Check a sample purchase date
    const sample = await Purchase.findOne().select('purchaseDate createdAt').lean();
    console.log('Sample Purchase Dates:', sample);

    // Get overview statistics
    const [
      totalPurchases,
      totalRevenue,
      subscriptionCount,
      oneTimeCount,
      refundedCount,
      trialConversions,
      renewalCount,
      sandboxCount,
      revenueByCountry
    ] = await Promise.all([
      Purchase.countDocuments(dateFilter),
      Purchase.aggregate([
        { $match: dateFilter },
        { $group: { _id: null, total: { $sum: '$revenue' } } }
      ]),
      Purchase.countDocuments({ ...dateFilter, isRenewal: { $ne: true }, type: { $ne: 'one_time' } }),
      Purchase.countDocuments({ ...dateFilter, type: 'one_time', isRenewal: { $ne: true } }),
      Purchase.countDocuments({ ...dateFilter, wasRefunded: true }),
      Purchase.countDocuments({ ...dateFilter, isTrialConversion: true }),
      Purchase.countDocuments({ ...dateFilter, isRenewal: true }),
      Purchase.countDocuments({ ...dateFilter, isSandbox: true }),
      Purchase.aggregate([
        { $match: dateFilter },
        {
          $group: {
            _id: { $ifNull: ['$subscriberCountryCode', 'UNKNOWN'] },
            subscriptionRevenue: {
              $sum: { 
                $cond: [
                  { 
                    $and: [
                      { $ne: ['$isRenewal', true] },
                      { $ne: ['$type', 'one_time'] }
                    ] 
                  }, 
                  '$revenue', 
                  0
                ] 
              }
            },
            oneTimeRevenue: {
              $sum: { 
                $cond: [
                  { 
                    $and: [
                      { $eq: ['$type', 'one_time'] },
                      { $ne: ['$isRenewal', true] }
                    ]
                  }, 
                  '$revenue', 
                  0
                ] 
              }
            },
            renewalRevenue: {
              $sum: { $cond: ['$isRenewal', '$revenue', 0] }
            }
          }
        }
      ])
    ]);

    // Country multipliers for net revenue
    const countryNetMultipliers = {
      GE: 0.72,
      TR: 0.708,
      US: 0.70,
      GB: 0.70,
      DE: 0.70,
      FR: 0.70,
      PL: 0.70,
      SA: 0.70,
      CA: 0.70,
      IT: 0.70,
      ES: 0.70,
      NL: 0.70,
      SE: 0.70,
    };

    let subscriptionRevenueGross = 0;
    let oneTimeRevenueGross = 0;
    let renewalRevenueGross = 0;
    let subscriptionRevenueNet = 0;
    let oneTimeRevenueNet = 0;
    let renewalRevenueNet = 0;

    revenueByCountry.forEach(row => {
      const cc = (row._id || '').toUpperCase();
      const mult = countryNetMultipliers[cc] ?? 0.70;
      const sub = row.subscriptionRevenue || 0;
      const one = row.oneTimeRevenue || 0;
      const ren = row.renewalRevenue || 0;
      subscriptionRevenueGross += sub;
      oneTimeRevenueGross += one;
      renewalRevenueGross += ren;
      subscriptionRevenueNet += sub * mult;
      oneTimeRevenueNet += one * mult;
      renewalRevenueNet += ren * mult;
    });

    res.status(200).json({
      success: true,
      data: {
        overview: {
          totalPurchases,
          totalRevenue: totalRevenue[0]?.total || 0,
          subscriptionCount,
          oneTimeCount,
          refundedCount,
          trialConversions,
          renewalCount,
          sandboxCount,
          subscriptionRevenue: subscriptionRevenueGross,
          oneTimeRevenue: oneTimeRevenueGross,
          renewalRevenue: renewalRevenueGross,
          subscriptionNetRevenue: subscriptionRevenueNet,
          oneTimeNetRevenue: oneTimeRevenueNet,
          renewalNetRevenue: renewalRevenueNet
        }
      }
    });

  } catch (error) {
    console.error('Purchase analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Satın alma analitikleri alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/purchases/analytics/kpis
// @desc    Get KPI counts for today, yesterday, this week, this month
// @access  Private (Admin only)
/**
 * @swagger
 * components:
 *   schemas:
 *     NewUserStats:
 *       type: object
 *       properties:
 *         count:
 *           type: integer
 *         totalRevenue:
 *           type: number
 *         subscriptionRevenue:
 *           type: number
 *         oneTimeRevenue:
 *           type: number
 *         renewalRevenue:
 *           type: number
 *         subscriptionCount:
 *           type: integer
 *         oneTimeCount:
 *           type: integer
 *         renewalCount:
 *           type: integer
 *         subscriptionNetRevenue:
 *           type: number
 *         oneTimeNetRevenue:
 *           type: number
 *         renewalNetRevenue:
 *           type: number
 * 
 * /api/admin/purchases/analytics/kpis:
 *   get:
 *     summary: Get KPI counts for purchases
 *     description: Retrieve purchase KPIs for today, yesterday, this week, and this month, including new user statistics.
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: KPIs retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     kpis:
 *                       type: object
 *                       properties:
 *                         todayCount:
 *                           type: integer
 *                         todayRevenue:
 *                           type: number
 *                         yesterdayCount:
 *                           type: integer
 *                         yesterdayRevenue:
 *                           type: number
 *                         weekCount:
 *                           type: integer
 *                         weekRevenue:
 *                           type: number
 *                         monthCount:
 *                           type: integer
 *                         monthRevenue:
 *                           type: number
 *                         todayNewUserStats:
 *                           $ref: '#/components/schemas/NewUserStats'
 *                         yesterdayNewUserStats:
 *                           $ref: '#/components/schemas/NewUserStats'
 *                         weekNewUserStats:
 *                           $ref: '#/components/schemas/NewUserStats'
 *                         monthNewUserStats:
 *                           $ref: '#/components/schemas/NewUserStats'
 *       500:
 *         description: Server error
 */
router.get('/analytics/kpis', async (req, res) => {
  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfYesterday = new Date(startOfToday);
    startOfYesterday.setDate(startOfYesterday.getDate() - 1);
    const dow = startOfToday.getDay();
    const diffToMonday = (dow + 6) % 7;
    const startOfWeek = new Date(startOfToday);
    startOfWeek.setDate(startOfWeek.getDate() - diffToMonday);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      // Helper for New User Sales (User created in same period as purchase)
    const getNewUserStats = async (startDate, endDate) => {
      try {
        // 1. Get Users created in this period
        const userQuery = { createdAt: { $gte: startDate } };
        if (endDate) {
          userQuery.createdAt.$lt = endDate;
        } else {
          userQuery.createdAt.$lte = new Date();
        }
        
        // Use select and lean for performance
        const newUsers = await User.find(userQuery).select('_id').lean();
        
        // If no new users, return empty stats immediately
        if (!newUsers.length) {
          return { 
            totalRevenue: 0, count: 0, subscriptionRevenue: 0, 
            oneTimeRevenue: 0, renewalRevenue: 0,
            subscriptionCount: 0, oneTimeCount: 0, renewalCount: 0
          };
        }

        const newUserIds = newUsers.map(u => u._id.toString());

        // 2. Aggregate Purchases for these users in the same period
        // IMPORTANT: Use purchaseDate for purchase timing, not createdAt
        const purchaseMatch = {
          purchaseDate: { $gte: startDate },
          subscriberId: { $in: newUserIds }
        };
        if (endDate) {
          purchaseMatch.purchaseDate.$lt = endDate;
        }

        const result = await Purchase.aggregate([
          { $match: purchaseMatch },
          {
            $group: {
              _id: null,
              totalRevenue: { $sum: '$revenue' },
              count: { $sum: 1 },
              subscriptionRevenue: {
                $sum: { 
                  $cond: [
                    { 
                      $and: [
                        { $ne: ['$isRenewal', true] },
                        { $ne: ['$type', 'one_time'] }
                      ] 
                    }, 
                    '$revenue', 
                    0
                  ] 
                }
              },
              oneTimeRevenue: {
                $sum: { 
                  $cond: [
                    { 
                      $and: [
                        { $eq: ['$type', 'one_time'] },
                        { $ne: ['$isRenewal', true] }
                      ]
                    }, 
                    '$revenue', 
                    0
                  ] 
                }
              },
              renewalRevenue: {
                $sum: { $cond: ['$isRenewal', '$revenue', 0] }
              },
              subscriptionCount: {
                $sum: { 
                  $cond: [
                    { 
                      $and: [
                        { $ne: ['$isRenewal', true] },
                        { $ne: ['$type', 'one_time'] }
                      ] 
                    }, 
                    1, 
                    0
                  ] 
                }
              },
              oneTimeCount: {
                $sum: { 
                  $cond: [
                    { 
                      $and: [
                        { $eq: ['$type', 'one_time'] },
                        { $ne: ['$isRenewal', true] }
                      ]
                    }, 
                    1, 
                    0
                  ] 
                }
              },
              renewalCount: {
                $sum: { $cond: ['$isRenewal', 1, 0] }
              }
            }
          }
        ]);
        
        return result[0] || { 
          totalRevenue: 0, count: 0, subscriptionRevenue: 0, 
          oneTimeRevenue: 0, renewalRevenue: 0,
          subscriptionCount: 0, oneTimeCount: 0, renewalCount: 0
        };
      } catch (err) {
        console.error('getNewUserStats error:', err);
        return { 
          totalRevenue: 0, count: 0, subscriptionRevenue: 0, 
          oneTimeRevenue: 0, renewalRevenue: 0,
          subscriptionCount: 0, oneTimeCount: 0, renewalCount: 0
        };
      }
    };

    const [
      todayCount,
      todayRevenueAgg,
      yesterdayCount,
      yesterdayRevenueAgg,
      weekCount,
      weekRevenueAgg,
      monthCount,
      monthRevenueAgg,
      todayNewUserStats,
      yesterdayNewUserStats,
      weekNewUserStats,
      monthNewUserStats
    ] = await Promise.all([
      Purchase.countDocuments({ purchaseDate: { $gte: startOfToday } }),
      Purchase.aggregate([
        { $match: { purchaseDate: { $gte: startOfToday } } },
        { $group: { _id: null, total: { $sum: '$revenue' } } }
      ]),
      Purchase.countDocuments({ purchaseDate: { $gte: startOfYesterday, $lt: startOfToday } }),
      Purchase.aggregate([
        { $match: { purchaseDate: { $gte: startOfYesterday, $lt: startOfToday } } },
        { $group: { _id: null, total: { $sum: '$revenue' } } }
      ]),
      Purchase.countDocuments({ purchaseDate: { $gte: startOfWeek } }),
      Purchase.aggregate([
        { $match: { purchaseDate: { $gte: startOfWeek } } },
        { $group: { _id: null, total: { $sum: '$revenue' } } }
      ]),
      Purchase.countDocuments({ purchaseDate: { $gte: startOfMonth } }),
      Purchase.aggregate([
        { $match: { purchaseDate: { $gte: startOfMonth } } },
        { $group: { _id: null, total: { $sum: '$revenue' } } }
      ]),
      getNewUserStats(startOfToday),
      getNewUserStats(startOfYesterday, startOfToday),
      getNewUserStats(startOfWeek),
      getNewUserStats(startOfMonth)
    ]);

    // Calculate Net Revenues for New User Stats (using global approximation or country-based if possible, but for KPI summary global avg is acceptable or 0.7)
    // For simplicity and consistency with other KPI endpoints which might not do precise country-based net calc in summary:
    // Actually, analytics/overview does precise calculation.
    // Here, to avoid complexity, I'll use a flat 0.7 multiplier or just pass gross.
    // The PurchaseOverview model has NetRevenue fields. I should populate them.
    // Let's use 0.7 as a safe default for aggregated KPIs if we don't want to do the country join here.
    const deriveNet = (val) => val * 0.7; 

    const formatNewUserStats = (stats) => ({
      count: stats.count,
      totalRevenue: stats.totalRevenue,
      subscriptionRevenue: stats.subscriptionRevenue,
      oneTimeRevenue: stats.oneTimeRevenue,
      renewalRevenue: stats.renewalRevenue,
      subscriptionCount: stats.subscriptionCount,
      oneTimeCount: stats.oneTimeCount,
      renewalCount: stats.renewalCount,
      subscriptionNetRevenue: deriveNet(stats.subscriptionRevenue),
      oneTimeNetRevenue: deriveNet(stats.oneTimeRevenue),
      renewalNetRevenue: deriveNet(stats.renewalRevenue)
    });

    res.status(200).json({
      success: true,
      data: {
        kpis: {
          todayCount,
          yesterdayCount,
          weekCount,
          monthCount,
          todayRevenue: todayRevenueAgg[0]?.total || 0,
          yesterdayRevenue: yesterdayRevenueAgg[0]?.total || 0,
          weekRevenue: weekRevenueAgg[0]?.total || 0,
          monthRevenue: monthRevenueAgg[0]?.total || 0,
          
          todayNewUserStats: formatNewUserStats(todayNewUserStats),
          yesterdayNewUserStats: formatNewUserStats(yesterdayNewUserStats),
          weekNewUserStats: formatNewUserStats(weekNewUserStats),
          monthNewUserStats: formatNewUserStats(monthNewUserStats),
        }
      }
    });
  } catch (error) {
    console.error('KPIs analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'KPIs alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/purchases/analytics/revenue-by-period
// @desc    Get revenue analytics by time period
// @access  Private (Admin only)

const { getProductInfo } = require('../../utils/productCredits');

// @route   GET /api/admin/purchases/analytics/by-country
// @desc    Get purchase analytics by country
// @access  Private (Admin only)
router.get('/analytics/by-country', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    // Build date filter
    const dateFilter = {};
    if (startDate || endDate) {
      dateFilter.createdAt = {};
      if (startDate) dateFilter.createdAt.$gte = new Date(startDate);
      if (endDate) dateFilter.createdAt.$lte = new Date(endDate);
    }

    // 1. Aggregate by Country AND Product to calculate coins
    const coinAgg = await Purchase.aggregate([
      { $match: { ...dateFilter, subscriberCountryCode: { $exists: true, $ne: null } } },
      {
        $group: {
          _id: {
            country: '$subscriberCountryCode',
            product: '$productId'
          },
          count: { $sum: 1 }
        }
      }
    ]);

    // 2. Aggregate by Country for type-separated counts and revenues
    const typeAgg = await Purchase.aggregate([
      { $match: { ...dateFilter, subscriberCountryCode: { $exists: true, $ne: null } } },
      {
        $group: {
          _id: '$subscriberCountryCode',
          totalRevenue: { $sum: '$revenue' },
          purchaseCount: { $sum: 1 },
          subscriptionCount: {
            $sum: { $cond: [{ $eq: ['$type', 'subscription'] }, 1, 0] }
          },
          oneTimeCount: {
            $sum: { $cond: [{ $eq: ['$type', 'one_time'] }, 1, 0] }
          },
          renewalCount: {
            $sum: { $cond: ['$isRenewal', 1, 0] }
          },
          subscriptionRevenue: {
            $sum: { $cond: [{ $eq: ['$type', 'subscription'] }, '$revenue', 0] }
          },
          oneTimeRevenue: {
            $sum: { $cond: [{ $eq: ['$type', 'one_time'] }, '$revenue', 0] }
          },
          renewalRevenue: {
            $sum: { $cond: ['$isRenewal', '$revenue', 0] }
          }
        }
      }
    ]);

    // 3. Process results: start from typeAgg, then add coins from coinAgg
    const countryMap = {};

    typeAgg.forEach(item => {
      const country = item._id;
      countryMap[country] = {
        country,
        totalRevenue: item.totalRevenue || 0,
        purchaseCount: item.purchaseCount || 0,
        subscriptionCount: item.subscriptionCount || 0,
        oneTimeCount: item.oneTimeCount || 0,
        renewalCount: item.renewalCount || 0,
        totalCoins: 0,
        subscriptionRevenue: item.subscriptionRevenue || 0,
        oneTimeRevenue: item.oneTimeRevenue || 0,
        renewalRevenue: item.renewalRevenue || 0
      };
    });

    coinAgg.forEach(item => {
      const { country, product } = item._id;
      if (!countryMap[country]) {
        countryMap[country] = {
          country,
          totalRevenue: 0,
          purchaseCount: 0,
          subscriptionCount: 0,
          oneTimeCount: 0,
          renewalCount: 0,
          totalCoins: 0,
          subscriptionRevenue: 0,
          oneTimeRevenue: 0,
          renewalRevenue: 0
        };
      }
      const stats = countryMap[country];
      const productInfo = getProductInfo(product);
      if (productInfo && productInfo.credits) {
        stats.totalCoins += productInfo.credits * item.count;
      }
    });

    // 4. Convert to array and sort
    const countryData = Object.values(countryMap)
      .sort((a, b) => b.totalRevenue - a.totalRevenue)
      .slice(0, 20);

    res.status(200).json({
      success: true,
      data: {
        countryData
      }
    });

  } catch (error) {
    console.error('Country analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Ülke analitikleri alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/purchases/analytics/daily-by-country
// @desc    Get daily purchase analytics grouped by country (purchases, renewals, coins)
// @access  Private (Admin only)
router.get('/analytics/daily-by-country', async (req, res) => {
  try {
    const { startDate, endDate, days = 30 } = req.query;

    // Build date range
    let start, end;
    if (startDate && endDate) {
      start = new Date(startDate);
      end = new Date(endDate);
    } else {
      end = new Date();
      start = new Date();
      start.setDate(start.getDate() - parseInt(days));
    }

    // Normalize to day bounds
    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);

    const baseMatch = {
      purchaseDate: { $gte: start, $lte: end },
      subscriberCountryCode: { $exists: true, $ne: null }
    };

    // 1) Type-based daily aggregation per country
    const typeAgg = await Purchase.aggregate([
      { $match: baseMatch },
      {
        $group: {
          _id: {
            date: { $dateToString: { format: '%Y-%m-%d', date: '$purchaseDate' } },
            country: '$subscriberCountryCode'
          },
          purchases: { $sum: 1 },
          subscriptionCount: { $sum: { $cond: [{ $eq: ['$type', 'subscription'] }, 1, 0] } },
          oneTimeCount: { $sum: { $cond: [{ $eq: ['$type', 'one_time'] }, 1, 0] } },
          renewalCount: { $sum: { $cond: ['$isRenewal', 1, 0] } },
          revenue: { $sum: '$revenue' }
        }
      },
      { $sort: { '_id.date': 1 } }
    ]);

    // 2) Coin aggregation per country per day (by product credits)
    const coinAgg = await Purchase.aggregate([
      { $match: baseMatch },
      {
        $group: {
          _id: {
            date: { $dateToString: { format: '%Y-%m-%d', date: '$purchaseDate' } },
            country: '$subscriberCountryCode',
            product: '$productId'
          },
          count: { $sum: 1 }
        }
      }
    ]);

    // Build map keyed by date+country
    const key = (d, c) => `${d}__${c}`;
    const map = new Map();

    // Seed with typeAgg
    typeAgg.forEach(item => {
      const date = item._id.date;
      const country = item._id.country;
      const k = key(date, country);
      map.set(k, {
        date,
        country,
        purchases: item.purchases || 0,
        subscriptionCount: item.subscriptionCount || 0,
        oneTimeCount: item.oneTimeCount || 0,
        renewalCount: item.renewalCount || 0,
        coins: 0,
        revenue: item.revenue || 0
      });
    });

    // Add coins from coinAgg
    coinAgg.forEach(item => {
      const { date, country, product } = item._id;
      const k = key(date, country);
      if (!map.has(k)) {
        map.set(k, {
          date,
          country,
          purchases: 0,
          subscriptionCount: 0,
          oneTimeCount: 0,
          renewalCount: 0,
          coins: 0,
          revenue: 0
        });
      }
      const row = map.get(k);
      const info = getProductInfo(product);
      if (info && info.credits) {
        row.coins += info.credits * item.count;
      }
    });

    // Convert to array and sort by date
    const dailyCountryData = Array.from(map.values()).sort((a, b) => {
      if (a.date === b.date) return a.country.localeCompare(b.country);
      return a.date.localeCompare(b.date);
    });

    res.status(200).json({
      success: true,
      data: {
        dailyCountryData,
        dateRange: {
          start: start.toISOString(),
          end: end.toISOString()
        }
      }
    });

  } catch (error) {
    console.error('Daily by country analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Ülke bazlı günlük analitikler alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/purchases/analytics/by-store
// @desc    Get purchase analytics by store
// @access  Private (Admin only)
router.get('/analytics/by-store', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    // Build date filter
    const dateFilter = {};
    if (startDate || endDate) {
      dateFilter.purchaseDate = {};
      if (startDate) dateFilter.purchaseDate.$gte = new Date(startDate);
      if (endDate) dateFilter.purchaseDate.$lte = new Date(endDate);
    }

    const storeData = await Purchase.aggregate([
      { $match: { ...dateFilter, store: { $exists: true, $ne: null } } },
      {
        $group: {
          _id: '$store',
          totalRevenue: { $sum: '$revenue' },
          purchaseCount: { $sum: 1 },
          subscriptionCount: {
            $sum: {
              $cond: [{ $eq: ['$type', 'subscription'] }, 1, 0]
            }
          },
          oneTimeCount: {
            $sum: {
              $cond: [{ $eq: ['$type', 'one_time'] }, 1, 0]
            }
          },
          refundCount: {
            $sum: {
              $cond: ['$wasRefunded', 1, 0]
            }
          }
        }
      },
      { $sort: { totalRevenue: -1 } }
    ]);

    res.status(200).json({
      success: true,
      data: {
        storeData
      }
    });

  } catch (error) {
    console.error('Store analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Mağaza analitikleri alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/purchases/analytics/by-referrer
// @desc    Get purchase analytics by referrer
// @access  Private (Admin only)
router.get('/analytics/by-referrer', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    // Build date filter
    const dateFilter = {};
    if (startDate || endDate) {
      dateFilter.purchaseDate = {};
      if (startDate) dateFilter.purchaseDate.$gte = new Date(startDate);
      if (endDate) dateFilter.purchaseDate.$lte = new Date(endDate);
    }

    const referrerData = await Purchase.aggregate([
      { $match: dateFilter },
      {
        $lookup: {
          from: 'users',
          let: { subId: '$subscriberId' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $eq: [
                    '$_id',
                    { $convert: { input: '$$subId', to: 'objectId', onError: null, onNull: null } }
                  ]
                }
              }
            },
            { $project: { referrer: 1 } }
          ],
          as: 'user'
        }
      },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      {
        $addFields: {
          referrerCategory: {
            $switch: {
              branches: [
                {
                  case: { $regexMatch: { input: { $ifNull: ['$user.referrer', ''] }, regex: '(utm_medium=(organic|direct)|organic|direct)', options: 'i' } },
                  then: 'Organic'
                },
                {
                  case: { $regexMatch: { input: { $ifNull: ['$user.referrer', ''] }, regex: '(google|play\\.google|gclid|utm_source=google)', options: 'i' } },
                  then: 'Google'
                },
                {
                  case: { $regexMatch: { input: { $ifNull: ['$user.referrer', ''] }, regex: '(facebook|apps\\.facebook\\.com|fbclid|utm_source=facebook)', options: 'i' } },
                  then: 'Facebook'
                },
                {
                  case: { $regexMatch: { input: { $ifNull: ['$user.referrer', ''] }, regex: '(instagram|utm_source=instagram)', options: 'i' } },
                  then: 'Instagram'
                }
              ],
              default: 'Diğer'
            }
          }
        }
      },
      {
        $group: {
          _id: '$referrerCategory',
          totalRevenue: { $sum: '$revenue' },
          purchaseCount: { $sum: 1 },
          subscriptionCount: {
            $sum: {
              $cond: [{ $eq: ['$type', 'subscription'] }, 1, 0]
            }
          },
          oneTimeCount: {
            $sum: {
              $cond: [{ $eq: ['$type', 'one_time'] }, 1, 0]
            }
          }
        }
      },
      { $sort: { totalRevenue: -1 } }
    ]);

    console.log('Referrer Analytics Data Count:', referrerData.length);

    res.status(200).json({
      success: true,
      data: {
        referrerData
      }
    });

  } catch (error) {
    console.error('Referrer analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Referans analitikleri alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/purchases/analytics/daily-overview
// @desc    Get daily analytics overview (users by referrer + purchases/revenue)
// @access  Private (Admin only)
router.get('/analytics/daily-overview', async (req, res) => {
  try {
    const { startDate, endDate, days = 30 } = req.query;

    // Build date filter
    let start, end;
    if (startDate && endDate) {
      start = new Date(startDate);
      end = new Date(endDate);
    } else {
      end = new Date();
      start = new Date();
      start.setDate(start.getDate() - parseInt(days));
    }

    // Set to start of day
    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);

    // Aggregate daily user registrations by referrer
    const userStats = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: start, $lte: end }
        }
      },
      {
        $addFields: {
          date: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
          },
          referrerCategory: {
            $switch: {
              branches: [
                {
                  case: { $regexMatch: { input: { $ifNull: ['$referrer', ''] }, regex: '(utm_medium=(organic|direct)|organic|direct)', options: 'i' } },
                  then: 'Organic'
                },
                {
                  case: { $regexMatch: { input: { $ifNull: ['$referrer', ''] }, regex: '(google|play\\.google|gclid|utm_source=google)', options: 'i' } },
                  then: 'Google'
                },
                {
                  case: { $regexMatch: { input: { $ifNull: ['$referrer', ''] }, regex: '(facebook|apps\\.facebook\\.com|fbclid|utm_source=facebook)', options: 'i' } },
                  then: 'Facebook'
                },
                {
                  case: { $regexMatch: { input: { $ifNull: ['$referrer', ''] }, regex: '(instagram|utm_source=instagram)', options: 'i' } },
                  then: 'Instagram'
                }
              ],
              default: 'Other'
            }
          }
        }
      },
      {
        $group: {
          _id: {
            date: '$date',
            referrer: '$referrerCategory'
          },
          count: { $sum: 1 }
        }
      },
      { $sort: { '_id.date': 1 } }
    ]);

    // Aggregate daily total users
    const totalUserStats = await User.aggregate([
      {
        $match: {
          createdAt: { $gte: start, $lte: end }
        }
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
          },
          totalUsers: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // Aggregate daily purchases and revenue
    const purchaseStats = await Purchase.aggregate([
      {
        $match: {
          createdAt: { $gte: start, $lte: end }
        }
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
          },
          purchases: { $sum: 1 },
          revenue: { $sum: '$revenue' }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // Combine all data by date
    const dateMap = new Map();

    // Add total users
    totalUserStats.forEach(item => {
      if (!dateMap.has(item._id)) {
        dateMap.set(item._id, {
          date: item._id,
          totalUsers: 0,
          organicUsers: 0,
          googleUsers: 0,
          facebookUsers: 0,
          instagramUsers: 0,
          otherUsers: 0,
          purchases: 0,
          revenue: 0
        });
      }
      dateMap.get(item._id).totalUsers = item.totalUsers;
    });

    // Add referrer breakdown
    userStats.forEach(item => {
      const date = item._id.date;
      if (!dateMap.has(date)) {
        dateMap.set(date, {
          date,
          totalUsers: 0,
          organicUsers: 0,
          googleUsers: 0,
          facebookUsers: 0,
          instagramUsers: 0,
          otherUsers: 0,
          purchases: 0,
          revenue: 0
        });
      }

      const data = dateMap.get(date);
      switch (item._id.referrer) {
        case 'Organic':
          data.organicUsers = item.count;
          break;
        case 'Google':
          data.googleUsers = item.count;
          break;
        case 'Facebook':
          data.facebookUsers = item.count;
          break;
        case 'Instagram':
          data.instagramUsers = item.count;
          break;
        case 'Other':
          data.otherUsers = item.count;
          break;
      }
    });

    // Add purchase stats
    purchaseStats.forEach(item => {
      if (!dateMap.has(item._id)) {
        dateMap.set(item._id, {
          date: item._id,
          totalUsers: 0,
          organicUsers: 0,
          googleUsers: 0,
          facebookUsers: 0,
          instagramUsers: 0,
          otherUsers: 0,
          purchases: 0,
          revenue: 0
        });
      }
      dateMap.get(item._id).purchases = item.purchases;
      dateMap.get(item._id).revenue = item.revenue;
    });

    // Convert map to array and sort by date
    const dailyData = Array.from(dateMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );

    res.status(200).json({
      success: true,
      data: {
        dailyData,
        dateRange: {
          start: start.toISOString(),
          end: end.toISOString()
        }
      }
    });

  } catch (error) {
    console.error('Daily overview analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Günlük analitikler alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/admin/purchases/analytics/coin-products
// @desc    Get coin product analytics (most/least sold) for periods
// @access  Private (Admin only)
router.get('/analytics/coin-products', async (req, res) => {
  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfYesterday = new Date(startOfToday);
    startOfYesterday.setDate(startOfYesterday.getDate() - 1);
    
    const dow = startOfToday.getDay();
    const diffToMonday = (dow + 6) % 7;
    const startOfWeek = new Date(startOfToday);
    startOfWeek.setDate(startOfWeek.getDate() - diffToMonday);
    
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const getProductStats = async (startDate, endDate) => {
      const match = {
        type: 'one_time',
        createdAt: { $gte: startDate }
      };
      if (endDate) {
        match.createdAt.$lt = endDate;
      }

      const stats = await Purchase.aggregate([
        { $match: match },
        {
          $project: {
            productId: 1,
            revenue: 1,
            netRevenue: {
              $multiply: [
                '$revenue',
                {
                  $switch: {
                    branches: [
                      { case: { $eq: ['$subscriberCountryCode', 'GE'] }, then: 0.72 },
                      { case: { $eq: ['$subscriberCountryCode', 'TR'] }, then: 0.708 }
                    ],
                    default: 0.70
                  }
                }
              ]
            }
          }
        },
        { 
          $group: {
            _id: '$productId',
            count: { $sum: 1 },
            revenue: { $sum: '$revenue' },
            netRevenue: { $sum: '$netRevenue' }
          }
        },
        { $sort: { count: -1 } }
      ]);
      
      // If no stats, return empty
      if (stats.length === 0) return { mostSold: [], leastSold: [], totalCount: 0, totalRevenue: 0, totalNetRevenue: 0 };

      // Calculate totals
      const totalCount = stats.reduce((acc, curr) => acc + curr.count, 0);
      const totalRevenue = stats.reduce((acc, curr) => acc + curr.revenue, 0);
      const totalNetRevenue = stats.reduce((acc, curr) => acc + curr.netRevenue, 0);

      // Top 5 Most Sold
      const mostSold = stats.slice(0, 5);
      
      // Top 5 Least Sold
      const leastSold = [...stats].sort((a, b) => a.count - b.count).slice(0, 5);

      return { mostSold, leastSold, totalCount, totalRevenue, totalNetRevenue };
    };

    // General Table Data (Respects filters or defaults to all time)
    const { startDate, endDate } = req.query;
    let tableMatch = { type: 'one_time' };
    if (startDate || endDate) {
      tableMatch.purchaseDate = {};
      if (startDate) tableMatch.purchaseDate.$gte = new Date(startDate);
      if (endDate) tableMatch.purchaseDate.$lte = new Date(endDate);
    }

    const tableStats = await Purchase.aggregate([
      { $match: tableMatch },
      {
        $project: {
          productId: 1,
          revenue: 1,
          netRevenue: {
            $multiply: [
              '$revenue',
              {
                $switch: {
                  branches: [
                    { case: { $eq: ['$subscriberCountryCode', 'GE'] }, then: 0.72 },
                    { case: { $eq: ['$subscriberCountryCode', 'TR'] }, then: 0.708 }
                  ],
                  default: 0.70
                }
              }
            ]
          }
        }
      },
      { 
        $group: {
          _id: '$productId',
          count: { $sum: 1 },
          revenue: { $sum: '$revenue' },
          netRevenue: { $sum: '$netRevenue' }
        }
      },
      { $sort: { count: -1 } }
    ]);

    const [today, yesterday, week, month] = await Promise.all([
      getProductStats(startOfToday),
      getProductStats(startOfYesterday, startOfToday),
      getProductStats(startOfWeek),
      getProductStats(startOfMonth)
    ]);

    res.status(200).json({
      success: true,
      data: {
        today,
        yesterday,
        week,
        month,
        tableData: tableStats
      }
    });

  } catch (error) {
    console.error('Coin product analytics error:', error);
    res.status(500).json({
      success: false,
      message: 'Coin analizleri alınırken bir hata oluştu',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

module.exports = router;
