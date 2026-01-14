const express = require('express');
const router = express.Router();
const User = require('../../models/User');
const Match = require('../../models/Match');
const Interaction = require('../../models/Interaction');
const { protectAdminRoute } = require('../../middleware/adminAuth');

function getDateRangeWindow(dateRange) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  switch (dateRange) {
    case 'today': {
      return { start: todayStart, end: now };
    }
    case 'yesterday': {
      const start = new Date(todayStart);
      start.setDate(start.getDate() - 1);
      return { start, end: todayStart };
    }
    case 'this_week': {
      const start = new Date(todayStart);
      const day = todayStart.getDay() || 7;
      if (day !== 1) start.setHours(-24 * (day - 1));
      return { start, end: now };
    }
    case 'this_month': {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { start, end: now };
    }
    case 'all_time':
    default:
      return { start: null, end: null };
  }
}

// @desc    Get premium users statistics
// @route   GET /api/admin/premium-users/stats
// @access  Private/Admin
router.get('/stats', protectAdminRoute, async (req, res) => {
  try {
    const { dateRange } = req.query;
    
    let dateFilter = {};
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    
    switch (dateRange) {
      case 'today':
        dateFilter = { lastPurchaseDate: { $gte: today } };
        break;
      case 'yesterday':
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);
        dateFilter = { 
          lastPurchaseDate: { 
            $gte: yesterday,
            $lt: today 
          } 
        };
        break;
      case 'this_week':
        const firstDayOfWeek = new Date(today);
        const day = today.getDay() || 7; // Get current day number, converting Sun. 0 to 7
        if (day !== 1) firstDayOfWeek.setHours(-24 * (day - 1));
        dateFilter = { lastPurchaseDate: { $gte: firstDayOfWeek } };
        break;
      case 'this_month':
        const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        dateFilter = { lastPurchaseDate: { $gte: firstDayOfMonth } };
        break;
      case 'all_time':
      default:
        dateFilter = {};
        break;
    }

    // Base match query (Premium users + Date filter)
    const matchQuery = {
      $and: [
        {
          $or: [
            { subscribeStatus: { $ne: 'None' } },
            { lastPurchaseDate: { $ne: null } }
          ]
        },
        dateFilter
      ]
    };

    const [statsAgg, matchInvolvementAgg] = await Promise.all([
      User.aggregate([
        { $match: matchQuery },
        {
          $addFields: {
            timeToPremium: {
              $cond: {
                if: { $and: [{ $ne: ['$lastPurchaseDate', null] }, { $ne: ['$createdAt', null] }] },
                then: { $subtract: ['$lastPurchaseDate', '$createdAt'] },
                else: null,
              },
            },
          },
        },
        {
          $group: {
            _id: null,
            avgSpend: { $avg: '$totalSpentCoin' },
            avgTimeToPremium: { $avg: '$timeToPremium' },
            count: { $sum: 1 },
          },
        },
      ]).option({ allowDiskUse: true }),
      Match.aggregate([
        { $match: { isMatched: true } },
        {
          $lookup: {
            from: 'users',
            let: { userId: '$senderId' },
            pipeline: [
              { $match: { $expr: { $eq: ['$_id', '$$userId'] } } },
              {
                $match: {
                  $and: [
                    {
                      $or: [
                        { subscribeStatus: { $ne: 'None' } },
                        { lastPurchaseDate: { $ne: null } },
                      ],
                    },
                    dateFilter,
                  ],
                },
              },
              { $project: { _id: 1 } },
            ],
            as: 'senderPremium',
          },
        },
        {
          $lookup: {
            from: 'users',
            let: { userId: '$receiverId' },
            pipeline: [
              { $match: { $expr: { $eq: ['$_id', '$$userId'] } } },
              {
                $match: {
                  $and: [
                    {
                      $or: [
                        { subscribeStatus: { $ne: 'None' } },
                        { lastPurchaseDate: { $ne: null } },
                      ],
                    },
                    dateFilter,
                  ],
                },
              },
              { $project: { _id: 1 } },
            ],
            as: 'receiverPremium',
          },
        },
        {
          $project: {
            involvement: {
              $add: [
                {
                  $cond: [{ $gt: [{ $size: '$senderPremium' }, 0] }, 1, 0],
                },
                {
                  $cond: [{ $gt: [{ $size: '$receiverPremium' }, 0] }, 1, 0],
                },
              ],
            },
          },
        },
        {
          $group: {
            _id: null,
            totalInvolvements: { $sum: '$involvement' },
          },
        },
      ]).option({ allowDiskUse: true }),
    ]);

    const todayWindow = getDateRangeWindow('today');
    const thisWeekWindow = getDateRangeWindow('this_week');

    const [dailyActivePremiumAgg, weeklyActivePremiumAgg, activeChatAgg, staleAgg] = await Promise.all([
      Interaction.aggregate([
        {
          $match: {
            createdAt: {
              $gte: todayWindow.start,
              $lt: todayWindow.end,
            },
          },
        },
        { $group: { _id: '$userId' } },
        {
          $lookup: {
            from: 'users',
            localField: '_id',
            foreignField: '_id',
            as: 'user',
          },
        },
        { $unwind: '$user' },
        {
          $match: {
            $or: [
              { 'user.subscribeStatus': { $ne: 'None' } },
              { 'user.lastPurchaseDate': { $ne: null } },
            ],
          },
        },
        { $count: 'count' },
      ]),
      Interaction.aggregate([
        {
          $match: {
            createdAt: {
              $gte: thisWeekWindow.start,
              $lt: thisWeekWindow.end,
            },
          },
        },
        { $group: { _id: '$userId' } },
        {
          $lookup: {
            from: 'users',
            localField: '_id',
            foreignField: '_id',
            as: 'user',
          },
        },
        { $unwind: '$user' },
        {
          $match: {
            $or: [
              { 'user.subscribeStatus': { $ne: 'None' } },
              { 'user.lastPurchaseDate': { $ne: null } },
            ],
          },
        },
        { $count: 'count' },
      ]),
      Match.aggregate([
        {
          $match: {
            isMatched: true,
            isActive: true,
          },
        },
        {
          $lookup: {
            from: 'users',
            let: { senderId: '$senderId', receiverId: '$receiverId' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $or: [
                      { $eq: ['$_id', '$$senderId'] },
                      { $eq: ['$_id', '$$receiverId'] },
                    ],
                  },
                },
              },
              {
                $match: {
                  $or: [
                    { subscribeStatus: { $ne: 'None' } },
                    { lastPurchaseDate: { $ne: null } },
                  ],
                },
              },
              { $project: { _id: 1 } },
            ],
            as: 'premiumUsers',
          },
        },
        { $match: { premiumUsers: { $ne: [] } } },
        { $count: 'count' },
      ]),
      Match.aggregate([
        { $match: { isMatched: true } },
        {
          $lookup: {
            from: 'users',
            let: { senderId: '$senderId', receiverId: '$receiverId' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $or: [
                      { $eq: ['$_id', '$$senderId'] },
                      { $eq: ['$_id', '$$receiverId'] },
                    ],
                  },
                },
              },
              {
                $match: {
                  $or: [
                    { subscribeStatus: { $ne: 'None' } },
                    { lastPurchaseDate: { $ne: null } },
                  ],
                },
              },
              { $project: { _id: 1 } },
            ],
            as: 'premiumUsers',
          },
        },
        { $match: { premiumUsers: { $ne: [] } } },
        {
          $addFields: {
            lastActivityAt: { $ifNull: ['$lastMessageAt', '$matchedAt'] },
          },
        },
        {
          $addFields: {
            ageDays: {
              $cond: {
                if: { $ne: ['$lastActivityAt', null] },
                then: {
                  $divide: [{ $subtract: [now, '$lastActivityAt'] }, 1000 * 60 * 60 * 24],
                },
                else: null,
              },
            },
          },
        },
        {
          $addFields: {
            bucket: {
              $switch: {
                branches: [
                  { case: { $eq: ['$ageDays', null] }, then: 'unknown' },
                  { case: { $lt: ['$ageDays', 1] }, then: '0_1d' },
                  { case: { $lt: ['$ageDays', 3] }, then: '1_3d' },
                  { case: { $lt: ['$ageDays', 7] }, then: '3_7d' },
                  { case: { $lt: ['$ageDays', 14] }, then: '7_14d' },
                ],
                default: '14d_plus',
              },
            },
          },
        },
        { $group: { _id: '$bucket', count: { $sum: 1 } } },
      ]),
    ]);

    const dailyActivePremiumUsers = dailyActivePremiumAgg?.[0]?.count || 0;
    const weeklyActivePremiumUsers = weeklyActivePremiumAgg?.[0]?.count || 0;
    const activePremiumChatCount = activeChatAgg?.[0]?.count || 0;
    const staleChatDistribution = staleAgg.reduce((acc, item) => {
      acc[item._id] = item.count;
      return acc;
    }, {});

    const stats = statsAgg || [];
    const premiumCount = stats?.[0]?.count || 0;
    const avgMatch = premiumCount > 0 ? (matchInvolvementAgg?.[0]?.totalInvolvements || 0) / premiumCount : 0;

    if (premiumCount > 0) {
      const ms = stats[0].avgTimeToPremium || 0;
      const days = Math.floor(ms / (1000 * 60 * 60 * 24));
      const hours = Math.floor((ms % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const formattedTime = `${days} gün ${hours} saat`;

      res.json({
        avgSpend: stats[0].avgSpend || 0,
        avgMatch,
        avgTimeToPremium: formattedTime,
        count: premiumCount,
        dailyActivePremiumUsers,
        weeklyActivePremiumUsers,
        activePremiumChatCount,
        staleChatDistribution,
      });
    } else {
      res.json({
        avgSpend: 0,
        avgMatch: 0,
        avgTimeToPremium: '0 gün 0 saat',
        count: 0,
        dailyActivePremiumUsers,
        weeklyActivePremiumUsers,
        activePremiumChatCount,
        staleChatDistribution,
      });
    }

  } catch (error) {
    console.error('Error fetching premium stats:', error);
    res.status(500).json({ message: 'Server Error' });
  }
});

// @desc    Get premium users analysis
// @route   GET /api/admin/premium-users
// @access  Private/Admin
router.get('/', protectAdminRoute, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 30;
    const skip = (page - 1) * limit;
    const search = req.query.search || '';
    const { start: rangeStart, end: rangeEnd } = getDateRangeWindow(req.query.dateRange);

    // Base query for premium users
    // Assuming premium users have subscribeStatus other than 'None' or valid subscription
    // Also checking lastPurchaseDate as requested
    const matchQuery = {
      $or: [
        { subscribeStatus: { $ne: 'None' } },
        { lastPurchaseDate: { $ne: null } }
      ]
    };

    if (search) {
      matchQuery.$or = [
        ...matchQuery.$or,
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } }
      ];
      // Adjust query to ensure premium condition is still met if searching
      // This logic needs to be careful. Let's make it strict: Must be premium AND match search.
      matchQuery.$and = [
        {
          $or: [
            { subscribeStatus: { $ne: 'None' } },
            { lastPurchaseDate: { $ne: null } }
          ]
        },
        {
          $or: [
            { name: { $regex: search, $options: 'i' } },
            { email: { $regex: search, $options: 'i' } }
          ]
        }
      ];
      delete matchQuery.$or; // Remove the top-level $or
    }

    // Get total count
    const total = await User.countDocuments(matchQuery);

    // Aggregation pipeline
    const messageDateExpr = rangeStart
      ? [{ $gte: ['$createdAt', '$$rangeStart'] }, { $lt: ['$createdAt', '$$rangeEnd'] }]
      : [];

    const matchedAtDateExpr = rangeStart
      ? [{ $gte: ['$matchedAt', '$$rangeStart'] }, { $lt: ['$matchedAt', '$$rangeEnd'] }]
      : [];

    const pipeline = [
      { $match: matchQuery },
      { $sort: { lastPurchaseDate: -1 } },
      { $skip: skip },
      { $limit: limit },
      // Lookup matches count
      {
        $lookup: {
          from: 'matches',
          let: { userId: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$isMatched', true] },
                    {
                      $or: [
                        { $eq: ['$senderId', '$$userId'] },
                        { $eq: ['$receiverId', '$$userId'] }
                      ]
                    }
                  ]
                }
              }
            },
            { $count: 'count' }
          ],
          as: 'matchCountData'
        }
      },
      // Calculate fields
      {
        $addFields: {
          matchCount: { $ifNull: [{ $arrayElemAt: ['$matchCountData.count', 0] }, 0] },
          timeToPremium: {
            $cond: {
              if: { $and: [{ $ne: ['$lastPurchaseDate', null] }, { $ne: ['$createdAt', null] }] },
              then: { $subtract: ['$lastPurchaseDate', '$createdAt'] },
              else: 0
            }
          }
        }
      },
      // Lookup top talked bots
      {
        $lookup: {
          from: 'matches',
          let: { userId: '$_id', rangeStart, rangeEnd },
          pipeline: [
            {
              $match: {
                $expr: {
                  $or: [
                    { $eq: ['$senderId', '$$userId'] },
                    { $eq: ['$receiverId', '$$userId'] }
                  ]
                }
              }
            },
            // Determine other user ID
            {
              $addFields: {
                otherUserId: {
                  $cond: {
                    if: { $eq: ['$senderId', '$$userId'] },
                    then: '$receiverId',
                    else: '$senderId'
                  }
                }
              }
            },
            // Lookup other user to check if bot
            {
              $lookup: {
                from: 'users',
                localField: 'otherUserId',
                foreignField: '_id',
                as: 'otherUser'
              }
            },
            { $unwind: '$otherUser' },
            { $match: { 'otherUser.other': true } },
            // Lookup messages count for this match
            {
              $lookup: {
                from: 'messages',
                let: { matchId: '$_id', rangeStart: '$$rangeStart', rangeEnd: '$$rangeEnd' },
                pipeline: [
                  {
                    $match: {
                      $expr: {
                        $and: [
                          { $eq: ['$matchId', '$$matchId'] },
                          ...messageDateExpr,
                        ]
                      }
                    }
                  },
                  { $count: 'count' }
                ],
                as: 'messageCountData'
              }
            },
            {
              $addFields: {
                messageCount: { $ifNull: [{ $arrayElemAt: ['$messageCountData.count', 0] }, 0] }
              }
            },
            {
              $group: {
                _id: '$otherUser._id',
                botName: { $first: '$otherUser.name' },
                botId: { $first: '$otherUser._id' },
                botImage: { $first: { $arrayElemAt: ['$otherUser.profileImages', 0] } },
                messageCount: { $sum: '$messageCount' },
              }
            },
            { $sort: { messageCount: -1 } },
            { $limit: 3 },
            {
              $project: {
                botName: 1,
                botId: 1,
                botImage: 1,
                messageCount: 1
              }
            }
          ],
          as: 'topTalkedBotsData'
        }
      },
      {
        $addFields: {
          topTalkedBots: { $ifNull: ['$topTalkedBotsData', []] },
          mostTalkedBot: { $arrayElemAt: ['$topTalkedBotsData', 0] },
        }
      },
      {
        $lookup: {
          from: 'matches',
          let: { userId: '$_id', rangeStart, rangeEnd },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$isMatched', true] },
                    { $ne: ['$matchedAt', null] },
                    {
                      $or: [
                        { $eq: ['$senderId', '$$userId'] },
                        { $eq: ['$receiverId', '$$userId'] },
                      ],
                    },
                    ...matchedAtDateExpr,
                  ],
                },
              },
            },
            {
              $lookup: {
                from: 'messages',
                let: { matchId: '$_id', userId: '$$userId', matchedAt: '$matchedAt' },
                pipeline: [
                  {
                    $match: {
                      $expr: {
                        $and: [
                          { $eq: ['$matchId', '$$matchId'] },
                          { $eq: ['$senderId', '$$userId'] },
                          { $gte: ['$createdAt', '$$matchedAt'] },
                        ],
                      },
                    },
                  },
                  { $sort: { createdAt: 1 } },
                  { $limit: 1 },
                  { $project: { createdAt: 1 } },
                ],
                as: 'firstUserMessage',
              },
            },
            {
              $addFields: {
                firstUserMessageAt: { $arrayElemAt: ['$firstUserMessage.createdAt', 0] },
              },
            },
            {
              $addFields: {
                diffMs: {
                  $cond: {
                    if: {
                      $and: [
                        { $ne: ['$matchedAt', null] },
                        { $ne: ['$firstUserMessageAt', null] },
                      ],
                    },
                    then: { $subtract: ['$firstUserMessageAt', '$matchedAt'] },
                    else: null,
                  },
                },
              },
            },
            { $match: { diffMs: { $ne: null } } },
            {
              $group: {
                _id: null,
                avgDiffMs: { $avg: '$diffMs' },
                sampleCount: { $sum: 1 },
              },
            },
            { $project: { _id: 0, avgDiffMs: 1, sampleCount: 1 } },
          ],
          as: 'firstMessageStats',
        },
      },
      {
        $addFields: {
          avgFirstMessageAfterMatchMinutes: {
            $cond: {
              if: { $gt: [{ $size: '$firstMessageStats' }, 0] },
              then: {
                $divide: [{ $arrayElemAt: ['$firstMessageStats.avgDiffMs', 0] }, 1000 * 60],
              },
              else: null,
            },
          },
          firstMessageAfterMatchSampleCount: {
            $ifNull: [{ $arrayElemAt: ['$firstMessageStats.sampleCount', 0] }, 0],
          },
        },
      },
      {
        $lookup: {
          from: 'messages',
          let: { userId: '$_id', rangeStart, rangeEnd },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [{ $eq: ['$senderId', '$$userId'] }, ...messageDateExpr],
                },
              },
            },
            {
              $group: {
                _id: null,
                totalSent: { $sum: 1 },
                readSent: {
                  $sum: {
                    $cond: [{ $eq: ['$isRead', true] }, 1, 0],
                  },
                },
                days: {
                  $addToSet: {
                    $dateToString: { format: '%Y-%m-%d', date: '$createdAt' },
                  },
                },
              },
            },
            {
              $project: {
                _id: 0,
                totalSent: 1,
                readSent: 1,
                messageDays: { $size: '$days' },
              },
            },
          ],
          as: 'messageBehavior',
        },
      },
      {
        $addFields: {
          messagesSent: { $ifNull: [{ $arrayElemAt: ['$messageBehavior.totalSent', 0] }, 0] },
          messageDays: { $ifNull: [{ $arrayElemAt: ['$messageBehavior.messageDays', 0] }, 0] },
          messageReadRate: {
            $cond: {
              if: { $gt: [{ $arrayElemAt: ['$messageBehavior.totalSent', 0] }, 0] },
              then: {
                $divide: [
                  { $arrayElemAt: ['$messageBehavior.readSent', 0] },
                  { $arrayElemAt: ['$messageBehavior.totalSent', 0] },
                ],
              },
              else: null,
            },
          },
        },
      },
      {
        $lookup: {
          from: 'matches',
          let: { userId: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$isMatched', true] },
                    { $eq: ['$isActive', true] },
                    {
                      $or: [
                        { $eq: ['$senderId', '$$userId'] },
                        { $eq: ['$receiverId', '$$userId'] },
                      ],
                    },
                  ],
                },
              },
            },
            { $count: 'count' },
          ],
          as: 'activeChatCountData',
        },
      },
      {
        $addFields: {
          activeChatCount: { $ifNull: [{ $arrayElemAt: ['$activeChatCountData.count', 0] }, 0] },
        },
      },
      // Project required fields
      {
        $project: {
          _id: 1,
          name: 1,
          email: 1,
          profileImages: 1,
          createdAt: 1,
          lastPurchaseDate: 1,
          totalSpentCoin: { $ifNull: ['$totalSpentCoin', 0] },
          highestLevel: { $ifNull: ['$highestLevel', 0] },
          matchCount: 1,
          timeToPremium: 1,
          subscribeStatus: 1,
          mostTalkedBot: 1,
          topTalkedBots: 1,
          avgFirstMessageAfterMatchMinutes: 1,
          firstMessageAfterMatchSampleCount: 1,
          messagesSent: 1,
          messageDays: 1,
          messageReadRate: 1,
          activeChatCount: 1,
          lastSeen: 1,
          deviceCountry: 1,
          referrer: 1,
          campaignId: 1
        }
      }
    ];

    const users = await User.aggregate(pipeline);

    res.json({
      success: true,
      data: users,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    });

  } catch (error) {
    console.error('Error fetching premium users:', error);
    res.status(500).json({
      success: false,
      message: 'Server error fetching premium users'
    });
  }
});

module.exports = router;
