const express = require('express');
const FacebookCampaign = require('../../models/FacebookCampaign');
const User = require('../../models/User');
const Purchase = require('../../models/Purchase');
const { protectAdminRoute } = require('../../middleware/adminAuth');
const { asyncHandler } = require('../../utils/asyncHandler');
const facebookService = require('../../services/facebookService');

const router = express.Router();

// Apply admin protection to all routes
router.use(protectAdminRoute);

// @route   GET /api/admin/facebook-campaigns
// @desc    Get all Facebook campaigns with attribution metrics
// @access  Private (Admin only)
router.get(
    '/',
    asyncHandler(async (req, res) => {
        const {
            page = 1,
            limit = 20,
            status,
            sortBy = 'lastSyncedAt',
            sortOrder = 'desc',
            search,
            excludedIds,
        } = req.query;
        const debug = process.env.FACEBOOK_DEBUG === 'true';
        if (debug) console.log('[admin/facebook-campaigns] GET / query', {
            page: parseInt(page),
            limit: parseInt(limit),
            status,
            sortBy,
            sortOrder,
            search,
            excludedIds,
        });

        const query = {};

        if (excludedIds) {
            const ids = excludedIds.split(',').filter(id => id && id.trim().length > 0);
            if (ids.length > 0) {
                query.campaignId = { $nin: ids };
            }
        }

        if (status) {
            query.status = status;
        }

        if (search) {
            const searchStr = search.trim();
            query.$or = [
                { campaignName: { $regex: searchStr, $options: 'i' } },
                { campaignId: { $regex: searchStr, $options: 'i' } }
            ];
        }

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const sortOptions = {};
        sortOptions[sortBy] = sortOrder === 'asc' ? 1 : -1;
        if (debug) console.log('[admin/facebook-campaigns] pagination', { skip, sortOptions });
        if (debug) console.log('[admin/facebook-campaigns] built query', query);

        const [campaigns, total] = await Promise.all([
            FacebookCampaign.find(query)
                .sort(sortOptions)
                .skip(skip)
                .limit(parseInt(limit)),
            FacebookCampaign.countDocuments(query),
        ]);
        if (debug) console.log('[admin/facebook-campaigns] found campaigns', {
            total,
            count: campaigns.length,
            ids: campaigns.map((c) => c.campaignId),
        });

        let campaignsWithMetrics = [];

        const { startDate, endDate } = req.query;
        if (debug) console.log('[admin/facebook-campaigns] date range', { startDate, endDate });

        if (startDate && endDate) {
            campaignsWithMetrics = await Promise.all(campaigns.map(async (campaign) => {
                if (debug) console.log('[admin/facebook-campaigns] insights fetch', { campaignId: campaign.campaignId, startDate, endDate });
                const fbResult = await facebookService.getCampaignInsightsForPeriod(
                    campaign.campaignId,
                    startDate,
                    endDate
                );

                const insights = fbResult.success ? fbResult.insights : {
                    spend: 0, impressions: 0, clicks: 0, reach: 0, ctr: 0, fb_purchases: 0, fb_installs: 0
                };
                if (debug) console.log('[admin/facebook-campaigns] insights result', { campaignId: campaign.campaignId, success: fbResult.success, insights });

                // 2. Calculate Sales Count (Users with this campaignId and subscribeStatus != 'None')
                // We count users who REGISTERED in this period (createdAt) and are currently SUBSCRIBERS
                // Or should we count users who BECAME subscribers in this period?
                // The requirement says: "match campaign id and get user count where subscribeStatus != None"
                // Usually, for "Daily Sales", we want to know how many users attributed to this campaign made a purchase.
                // However, matching purchase dates to attribution is complex without Purchase model join.
                // Simplified approach: Count Users attributed to this campaign who were CREATED in this range and are SUBSCRIBERS.
                
                const idStr = campaign.campaignId.toString();
                
                // TR Timezone Adjustment (UTC+3)
                // startDate (YYYY-MM-DD) at 00:00 TRT -> Previous Day 21:00 UTC
                // endDate (YYYY-MM-DD) at 23:59:59 TRT -> Same Day 20:59:59 UTC
                const trOffset = 3 * 60 * 60 * 1000;
                
                const start = new Date(startDate);
                const trStart = new Date(start.getTime() - trOffset);
                
                const end = new Date(endDate);
                end.setHours(23, 59, 59, 999);
                const trEnd = new Date(end.getTime() - trOffset);

                const dateRange = {
                    $gte: trStart,
                    $lte: trEnd
                };

                const baseMatch = [
                    {
                        $set: {
                            cmpIds: [
                                { $convert: { input: '$campaignId', to: 'string', onError: '', onNull: '' } },
                                { $convert: { input: '$campaignGroupId', to: 'string', onError: '', onNull: '' } },
                                { $convert: { input: '$facebookAttribution.campaign_group_id', to: 'string', onError: '', onNull: '' } },
                                { $convert: { input: '$facebookAttribution.campaign_id', to: 'string', onError: '', onNull: '' } },
                            ],
                            attrStr: { $convert: { input: '$facebookAttribution', to: 'string', onError: '', onNull: '' } },
                        },
                    },
                    {
                        $match: {
                            $expr: {
                                $or: [
                                    { $in: [idStr, '$cmpIds'] },
                                    { $regexMatch: { input: '$attrStr', regex: idStr } },
                                ],
                            },
                        },
                    },
                ];

                const salesAgg = await User.aggregate([
                    ...baseMatch,
                    { $match: { createdAt: dateRange, subscribeStatus: { $ne: 'None' } } },
                    { $count: 'total' },
                ]);
                const salesCount = salesAgg[0]?.total || 0;

                const installsAgg = await User.aggregate([
                    ...baseMatch,
                    { $match: { createdAt: dateRange } },
                    { $count: 'total' },
                ]);
                const installsCount = installsAgg[0]?.total || 0;
                if (debug) console.log('[admin/facebook-campaigns] counts', { campaignId: campaign.campaignId, salesCount, installsCount });

                const periodCpa = salesCount > 0 ? (insights.spend / salesCount).toFixed(2) : 0;
                const periodCpi = installsCount > 0 ? (insights.spend / installsCount).toFixed(2) : 0;
                if (debug) console.log('[admin/facebook-campaigns] metrics', { campaignId: campaign.campaignId, spend: insights.spend, periodCpa, periodCpi });

                return {
                    ...campaign.toJSON(),
                    spend: insights.spend,
                    impressions: insights.impressions,
                    clicks: insights.clicks,
                    ctr: insights.ctr,
                    fbPurchases: insights.fb_purchases,
                    fbInstalls: insights.fb_installs,
                    
                    periodSales: salesCount,
                    periodInstalls: installsCount,
                    periodCpa: periodCpa,
                    periodCpi: periodCpi,
                    
                    isPeriodData: true,
                    periodStart: startDate,
                    periodEnd: endDate
                };
            }));
        } else {
            if (debug) console.log('[admin/facebook-campaigns] using stored metrics', { count: campaigns.length });
            campaignsWithMetrics = campaigns.map((campaign) => ({
                ...campaign.toJSON(),
                roas: campaign.roas,
                cpi: campaign.cpi,
                ctr: campaign.ctr,
                periodSales: campaign.totalPurchases, // Approximate
                periodInstalls: campaign.totalInstalls,
                periodCpa: 0,
                periodCpi: campaign.cpi,
                isPeriodData: false
            }));
        }

        const summary = startDate && endDate ? {
            totalSpend: campaignsWithMetrics.reduce((sum, c) => sum + (c.spend || 0), 0),
            totalSales: campaignsWithMetrics.reduce((sum, c) => sum + (c.periodSales || 0), 0),
            totalInstalls: campaignsWithMetrics.reduce((sum, c) => sum + (c.periodInstalls || 0), 0),
        } : null;
        if (debug) console.log('[admin/facebook-campaigns] response summary', summary);

        res.status(200).json({
            status: 'success',
            data: {
                campaigns: campaignsWithMetrics,
                pagination: {
                    page: parseInt(page),
                    limit: parseInt(limit),
                    total,
                    pages: Math.ceil(total / parseInt(limit)),
                },
                summary,
            },
        });
    })
);

// @route   GET /api/admin/facebook-campaigns/summary
// @desc    Get summary statistics for all campaigns
// @access  Private (Admin only)
router.get(
    '/summary',
    asyncHandler(async (req, res) => {
        const summary = await FacebookCampaign.aggregate([
            {
                $group: {
                    _id: null,
                    totalCampaigns: { $sum: 1 },
                    activeCampaigns: {
                        $sum: { $cond: [{ $eq: ['$status', 'ACTIVE'] }, 1, 0] },
                    },
                    totalSpend: { $sum: '$spend' },
                    totalInstalls: { $sum: '$totalInstalls' },
                    totalPurchases: { $sum: '$totalPurchases' },
                    totalRevenue: { $sum: '$totalRevenue' },
                    totalImpressions: { $sum: '$impressions' },
                    totalClicks: { $sum: '$clicks' },
                    totalInlineLinkClicks: { $sum: '$inlineLinkClicks' },
                    totalUniqueClicks: { $sum: '$uniqueClicks' },
                    totalOutboundClicks: { $sum: '$outboundClicks' },
                    totalUniqueOutboundClicks: { $sum: '$uniqueOutboundClicks' },
                    totalFbPurchases: { $sum: '$fbPurchases' },
                    totalFbPurchaseValue: { $sum: '$fbPurchaseValue' },
                    totalFbInstalls: { $sum: '$fbInstalls' },
                },
            },
        ]);

        const stats = summary[0] || {
            totalCampaigns: 0,
            activeCampaigns: 0,
            totalSpend: 0,
            totalInstalls: 0,
            totalPurchases: 0,
            totalRevenue: 0,
            totalImpressions: 0,
            totalClicks: 0,
            totalInlineLinkClicks: 0,
            totalUniqueClicks: 0,
            totalOutboundClicks: 0,
            totalUniqueOutboundClicks: 0,
            totalFbPurchases: 0,
            totalFbPurchaseValue: 0,
            totalFbInstalls: 0,
        };

        // Calculate overall metrics
        stats.overallROAS =
            stats.totalSpend > 0
                ? ((stats.totalRevenue / stats.totalSpend) * 100).toFixed(2)
                : 0;
        stats.overallCPI =
            stats.totalInstalls > 0
                ? (stats.totalSpend / stats.totalInstalls).toFixed(2)
                : 0;
        stats.overallCTR =
            stats.totalImpressions > 0
                ? ((stats.totalClicks / stats.totalImpressions) * 100).toFixed(2)
                : 0;
        stats.conversionRate =
            stats.totalInstalls > 0
                ? ((stats.totalPurchases / stats.totalInstalls) * 100).toFixed(2)
                : 0;

        res.status(200).json({
            status: 'success',
            data: stats,
        });
    })
);

// @route   GET /api/admin/facebook-campaigns/:campaignId
// @desc    Get detailed campaign data
// @access  Private (Admin only)
router.get(
    '/:campaignId',
    asyncHandler(async (req, res) => {
        const { campaignId } = req.params;

        const campaign = await FacebookCampaign.findOne({ campaignId });

        const idStr = campaignId.toString();

        // Build expanded ID list for matching
        const validIds = new Set();
        const addId = (id) => {
            if (!id) return;
            const strId = id.toString();
            validIds.add(strId);
            if (/^\d+$/.test(strId) && strId.length > 15) {
                const corruptedId = String(Number(strId));
                if (corruptedId !== strId) {
                    validIds.add(corruptedId);
                }
            }
        };

        if (campaign) {
            addId(campaign.campaignId);
            if (campaign.adSets) campaign.adSets.forEach(as => addId(as.id));
            if (campaign.ads) campaign.ads.forEach(ad => addId(ad.id));
        } else {
            addId(campaignId);
        }

        const idList = Array.from(validIds);

        const buildMatchPipeline = () => ([
            {
                $set: {
                    cmpIds: [
                        { $convert: { input: '$campaignId', to: 'string', onError: '', onNull: '' } },
                        { $convert: { input: '$campaignGroupId', to: 'string', onError: '', onNull: '' } },
                        { $convert: { input: '$facebookAttribution.campaign_group_id', to: 'string', onError: '', onNull: '' } },
                        { $convert: { input: '$facebookAttribution.campaign_id', to: 'string', onError: '', onNull: '' } },
                        { $convert: { input: '$facebookAttribution.adgroup_id', to: 'string', onError: '', onNull: '' } },
                        { $convert: { input: '$facebookAttribution.ad_id', to: 'string', onError: '', onNull: '' } },
                    ],
                },
            },
            {
                $match: {
                    cmpIds: { $in: idList },
                },
            },
        ]);

        // Get attributed users count by date
        const usersByDate = await User.aggregate([
            ...buildMatchPipeline(),
            {
                $group: {
                    _id: {
                        $dateToString: { format: '%Y-%m-%d', date: '$createdAt' },
                    },
                    count: { $sum: 1 },
                },
            },
            { $sort: { _id: 1 } },
        ]);

        // Get purchase data by date
        const userIdDocs = await User.aggregate([
            ...buildMatchPipeline(),
            { $project: { _id: 1 } },
        ]);
        const userIds = userIdDocs.map((d) => d._id);
        const purchasesByDate = await Purchase.aggregate([
            {
                $match: {
                    subscriberId: { $in: userIds.map((id) => id.toString()) },
                    wasRefunded: { $ne: true },
                },
            },
            {
                $group: {
                    _id: {
                        $dateToString: { format: '%Y-%m-%d', date: '$purchaseDate' },
                    },
                    count: { $sum: 1 },
                    revenue: { $sum: '$revenue' },
                },
            },
            { $sort: { _id: 1 } },
        ]);

        // If not found in synced campaigns, build a fallback from attribution
        if (!campaign) {
            const totalInstallsAgg = await User.aggregate([
                ...buildMatchPipeline(),
                { $count: 'total' },
            ]);
            const totalInstalls = (totalInstallsAgg[0]?.total) || 0;
            const totalPurchases = purchasesByDate.reduce(
                (sum, r) => sum + (r.count || 0),
                0
            );
            const totalRevenue = purchasesByDate.reduce(
                (sum, r) => sum + (r.revenue || 0),
                0
            );

            const sampleUser = await User.aggregate([
                ...buildMatchPipeline(),
                { $limit: 1 },
                { $project: { facebookAttribution: 1 } },
            ]);
            const sampleAttr = sampleUser[0]?.facebookAttribution;
            const inferredName =
                (sampleAttr && sampleAttr.campaign_group_name) ||
                (sampleAttr && sampleAttr.campaign_name) ||
                `Campaign ${campaignId}`;

            const fallbackCampaign = {
                campaignId,
                campaignName: inferredName,
                adAccountId: '',
                status: 'UNKNOWN',
                objective: null,
                spend: 0,
                impressions: 0,
                clicks: 0,
                reach: 0,
                inlineLinkClicks: 0,
                uniqueClicks: 0,
                outboundClicks: 0,
                uniqueOutboundClicks: 0,
                fbPurchases: 0,
                fbPurchaseValue: 0,
                fbInstalls: 0,
                insightsDateStart: null,
                insightsDateStop: null,
                totalInstalls,
                totalPurchases,
                totalRevenue,
                lastSyncedAt: new Date(),
                lastMetricsUpdate: new Date(),
                syncError: 'Fallback campaign (not synced)',
                roas: 0,
                cpi: 0,
                ctr: 0,
            };

            return res.status(200).json({
                status: 'success',
                data: {
                    campaign: fallbackCampaign,
                    charts: {
                        installsByDate: usersByDate,
                        purchasesByDate,
                    },
                },
            });
        }

        res.status(200).json({
            status: 'success',
            data: {
                campaign: {
                    ...campaign.toJSON(),
                    roas: campaign.roas,
                    cpi: campaign.cpi,
                    ctr: campaign.ctr,
                },
                charts: {
                    installsByDate: usersByDate,
                    purchasesByDate,
                },
            },
        });
    })
);

// @route   GET /api/admin/facebook-campaigns/:campaignId/users
// @desc    Get users attributed to a campaign
// @access  Private (Admin only)
router.get(
    '/:campaignId/users',
    asyncHandler(async (req, res) => {
        const { campaignId } = req.params;
        const {
            page = 1,
            limit = 20,
            sortBy = 'createdAt',
            sortOrder = 'desc',
            type,
            startDate,
            endDate
        } = req.query;

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const sortOptions = {};
        sortOptions[sortBy] = sortOrder === 'asc' ? 1 : -1;

        // Get users attributed to a campaign
        const campaign = await FacebookCampaign.findOne({ campaignId });
        
        const validIds = new Set();
        const addId = (id) => {
            if (!id) return;
            const strId = id.toString();
            validIds.add(strId);
            if (/^\d+$/.test(strId) && strId.length > 15) {
                const corruptedId = String(Number(strId));
                if (corruptedId !== strId) {
                    validIds.add(corruptedId);
                }
            }
        };

        if (campaign) {
            addId(campaign.campaignId);
            if (campaign.adSets) campaign.adSets.forEach(as => addId(as.id));
            if (campaign.ads) campaign.ads.forEach(ad => addId(ad.id));
        } else {
            addId(campaignId);
        }

        const idList = Array.from(validIds);

        const matchStage = {};
        if (type === 'sales') {
            matchStage.subscribeStatus = { $ne: 'None' };
        }

        // Date Filtering with TR Timezone
        if (startDate && endDate) {
            const trOffset = 3 * 60 * 60 * 1000;
            
            const start = new Date(startDate);
            const trStart = new Date(start.getTime() - trOffset);
            
            const end = new Date(endDate);
            end.setHours(23, 59, 59, 999);
            const trEnd = new Date(end.getTime() - trOffset);

            matchStage.createdAt = {
                $gte: trStart,
                $lte: trEnd
            };
        }

        const matchPipeline = [
            {
                $set: {
                    cmpIds: [
                        { $convert: { input: '$campaignId', to: 'string', onError: '', onNull: '' } },
                        { $convert: { input: '$campaignGroupId', to: 'string', onError: '', onNull: '' } },
                        { $convert: { input: '$facebookAttribution.campaign_group_id', to: 'string', onError: '', onNull: '' } },
                        { $convert: { input: '$facebookAttribution.campaign_id', to: 'string', onError: '', onNull: '' } },
                        { $convert: { input: '$facebookAttribution.adgroup_id', to: 'string', onError: '', onNull: '' } },
                        { $convert: { input: '$facebookAttribution.ad_id', to: 'string', onError: '', onNull: '' } },
                    ],
                },
            },
            {
                $match: {
                    cmpIds: { $in: idList },
                    ...matchStage
                },
            },
        ];

        const users = await User.aggregate([
            ...matchPipeline,
            { $sort: sortOptions },
            { $skip: skip },
            { $limit: parseInt(limit) },
            { $project: { name: 1, email: 1, createdAt: 1, profileImages: 1, subscribeStatus: 1 } },
        ]);
        const totalAgg = await User.aggregate([
            ...matchPipeline,
            { $count: 'total' },
        ]);
        const total = totalAgg[0]?.total || 0;

        // Get purchase data for these users
        const usersWithPurchases = await Promise.all(
            users.map(async (user) => {
                const purchases = await Purchase.find({
                    subscriberId: user._id.toString(),
                    wasRefunded: { $ne: true },
                });

                const totalRevenue = purchases.reduce((sum, p) => sum + p.revenue, 0);

                return {
                    ...user,
                    purchaseCount: purchases.length,
                    totalRevenue,
                };
            })
        );

        res.status(200).json({
            status: 'success',
            data: {
                users: usersWithPurchases,
                pagination: {
                    page: parseInt(page),
                    limit: parseInt(limit),
                    total,
                    pages: Math.ceil(total / parseInt(limit)),
                },
            },
        });
    })
);

// @route   POST /api/admin/facebook-campaigns/sync
// @desc    Sync campaigns from Facebook Marketing API
// @access  Private (Admin only)
router.post(
    '/sync',
    asyncHandler(async (req, res) => {
        const result = await facebookService.syncCampaigns();

        if (!result.success) {
            return res.status(500).json({
                status: 'error',
                message: result.error,
            });
        }

        res.status(200).json({
            status: 'success',
            data: result,
            message: `Successfully synced ${result.syncedCount} campaigns`,
        });
    })
);

// @route   POST /api/admin/facebook-campaigns/:campaignId/update-metrics
// @desc    Update attribution metrics for a specific campaign
// @access  Private (Admin only)
router.post(
    '/:campaignId/update-metrics',
    asyncHandler(async (req, res) => {
        const { campaignId } = req.params;

        const campaign = await FacebookCampaign.findOne({ campaignId });

        if (!campaign) {
            return res.status(404).json({
                status: 'error',
                message: 'Campaign not found',
            });
        }

        const metrics = await FacebookCampaign.updateCampaignMetrics(campaignId);

        res.status(200).json({
            status: 'success',
            data: metrics,
            message: 'Campaign metrics updated successfully',
        });
    })
);

// @route   POST /api/admin/facebook-campaigns/test-decrypt
// @desc    Test endpoint to decrypt install referrer
// @access  Private (Admin only)
router.post(
    '/test-decrypt',
    asyncHandler(async (req, res) => {
        const { referrer } = req.body;

        if (!referrer) {
            return res.status(400).json({
                status: 'error',
                message: 'Referrer string is required',
            });
        }

        const result = await facebookService.processInstallReferrer(referrer);

        res.status(200).json({
            status: result.success ? 'success' : 'error',
            data: result,
        });
    })
);

// @route   POST /api/admin/facebook-campaigns/process-user-referrer
// @desc    Process install referrer for a user and update attribution
// @access  Private (Admin only)
router.post(
    '/process-user-referrer',
    asyncHandler(async (req, res) => {
        const { userId, referrer } = req.body;

        if (!userId || !referrer) {
            return res.status(400).json({
                status: 'error',
                message: 'User ID and referrer string are required',
            });
        }

        const user = await User.findById(userId);

        if (!user) {
            return res.status(404).json({
                status: 'error',
                message: 'User not found',
            });
        }

        // Process the referrer
        const result = await facebookService.processInstallReferrer(referrer);

        if (!result.success) {
            return res.status(400).json({
                status: 'error',
                message: result.error,
            });
        }

        // Update user with attribution data
        user.installReferrer = result.parsed;
        user.facebookAttribution = result.decrypted;

        // Extract IDs (prefer campaign_id to align with Marketing API)
        if (result.decrypted) {
            const campaignId = result.decrypted.campaign_id || result.decrypted.campaign_group_id;
            const campaignGroupId = result.decrypted.campaign_group_id || null;
            if (campaignId) {
                user.campaignId = campaignId;
            }
            if (campaignGroupId) {
                user.campaignGroupId = campaignGroupId;
            }
        }

        await user.save({ validateBeforeSave: false });

        // Update campaign metrics
        if (user.campaignId) {
            await FacebookCampaign.updateCampaignMetrics(user.campaignId);
        }

        res.status(200).json({
            status: 'success',
            data: {
                userId: user._id,
                campaignId: user.campaignId,
                attribution: result,
            },
            message: 'User attribution updated successfully',
        });
    })
);

module.exports = router;
