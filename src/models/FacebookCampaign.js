const mongoose = require('mongoose');

const facebookCampaignSchema = new mongoose.Schema(
    {
        campaignId: {
            type: String,
            required: true,
            unique: true,
        },
        campaignName: {
            type: String,
            required: true,
        },
        adAccountId: {
            type: String,
            required: true,
            index: true,
        },
        status: {
            type: String,
            enum: ['ACTIVE', 'PAUSED', 'DELETED', 'ARCHIVED'],
            default: 'ACTIVE',
        },
        objective: {
            type: String,
        },
        // Campaign metrics from Facebook API
        spend: {
            type: Number,
            default: 0,
        },
        impressions: {
            type: Number,
            default: 0,
        },
        clicks: {
            type: Number,
            default: 0,
        },
        reach: {
            type: Number,
            default: 0,
        },
        // Extended click and conversion metrics from Facebook API
        inlineLinkClicks: {
            type: Number,
            default: 0,
        },
        uniqueClicks: {
            type: Number,
            default: 0,
        },
        outboundClicks: {
            type: Number,
            default: 0,
        },
        uniqueOutboundClicks: {
            type: Number,
            default: 0,
        },
        fbPurchases: {
            type: Number,
            default: 0,
        },
        fbPurchaseValue: {
            type: Number,
            default: 0,
        },
        fbInstalls: {
            type: Number,
            default: 0,
        },
        insightsDateStart: {
            type: Date,
            default: null,
        },
        insightsDateStop: {
            type: Date,
            default: null,
        },
        // Attribution metrics (calculated from our database)
        totalInstalls: {
            type: Number,
            default: 0,
        },
        totalPurchases: {
            type: Number,
            default: 0,
        },
        totalRevenue: {
            type: Number,
            default: 0,
        },
        // Nested data (Ad Sets and Ads)
        adSets: [{
            id: String,
            name: String,
            status: String,
            startTime: Date,
            endTime: Date,
            updatedTime: Date,
        }],
        ads: [{
            id: String,
            name: String,
            adSetId: String,
            status: String,
            createdTime: Date,
            updatedTime: Date,
        }],
        // Sync metadata
        lastSyncedAt: {
            type: Date,
            default: Date.now,
        },
        lastMetricsUpdate: {
            type: Date,
            default: Date.now,
        },
        syncError: {
            type: String,
            default: null,
        },
    },
    {
        timestamps: true,
        collection: 'facebook_campaigns',
    }
);

// Indexes for efficient querying
facebookCampaignSchema.index({ adAccountId: 1, status: 1 });
facebookCampaignSchema.index({ lastSyncedAt: 1 });

// Virtual for ROAS (Return on Ad Spend)
facebookCampaignSchema.virtual('roas').get(function () {
    if (this.spend === 0) return 0;
    return ((this.totalRevenue / this.spend) * 100).toFixed(2);
});

// Virtual for CPI (Cost Per Install)
facebookCampaignSchema.virtual('cpi').get(function () {
    if (this.totalInstalls === 0) return 0;
    return (this.spend / this.totalInstalls).toFixed(2);
});

// Virtual for CTR (Click Through Rate)
facebookCampaignSchema.virtual('ctr').get(function () {
    if (this.impressions === 0) return 0;
    return ((this.clicks / this.impressions) * 100).toFixed(2);
});

// Static method to update campaign metrics from our database
facebookCampaignSchema.statics.updateCampaignMetrics = async function (campaignId) {
    const User = mongoose.model('User');
    const Purchase = mongoose.model('Purchase');
    const campaign = await this.findOne({ campaignId });

    if (!campaign) return null;

    // Collect all valid IDs for this campaign:
    // 1. Campaign ID itself
    // 2. All Ad Set IDs
    // 3. All Ad IDs
    // 4. "Corrupted" (Number-cast) versions of these IDs to handle past data precision loss
    const validIds = new Set();
    const addId = (id) => {
        if (!id) return;
        const strId = id.toString();
        validIds.add(strId);
        // Simulate JS precision loss for large numbers
        // If the ID is numeric and large, converting to Number might round it
        if (/^\d+$/.test(strId) && strId.length > 15) {
            const corruptedId = String(Number(strId));
            if (corruptedId !== strId) {
                validIds.add(corruptedId);
            }
        }
    };

    addId(campaign.campaignId);
    if (campaign.adSets) campaign.adSets.forEach(as => addId(as.id));
    if (campaign.ads) campaign.ads.forEach(ad => addId(ad.id));

    const idList = Array.from(validIds);

    // Build matching pipeline
    // We match against User.campaignId, User.campaignGroupId, OR internal attribution fields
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
            },
        },
    ];

    const installsAgg = await User.aggregate([
        ...matchPipeline,
        { $count: 'total' },
    ]);
    const totalInstalls = installsAgg[0]?.total || 0;

    const userIdDocs = await User.aggregate([
        ...matchPipeline,
        { $project: { _id: 1 } },
    ]);
    const userIds = userIdDocs.map((d) => d._id);

    const purchaseData = await Purchase.aggregate([
        {
            $match: {
                subscriberId: { $in: userIds.map((id) => id.toString()) },
                wasRefunded: { $ne: true },
            },
        },
        {
            $group: {
                _id: null,
                totalPurchases: { $sum: 1 },
                totalRevenue: { $sum: '$revenue' },
            },
        },
    ]);

    const metrics = purchaseData[0] || { totalPurchases: 0, totalRevenue: 0 };

    await this.updateOne(
        { campaignId },
        {
            $set: {
                totalInstalls,
                totalPurchases: metrics.totalPurchases,
                totalRevenue: metrics.totalRevenue,
                lastMetricsUpdate: new Date(),
            },
        }
    );

    return {
        totalInstalls,
        totalPurchases: metrics.totalPurchases,
        totalRevenue: metrics.totalRevenue,
    };
};

// Static method to process unattributed users
facebookCampaignSchema.statics.processUnattributedUsers = async function () {
    const User = mongoose.model('User');
    // Lazy load service to avoid circular dependency issues if any
    const FacebookService = require('../services/facebookService');

    // Find users with referrer but no campaignId
    // We look for referrers that look like Facebook referrers
    const users = await User.find({
        $and: [
            { referrer: { $exists: true, $ne: '' } },
            {
                $or: [
                    { campaignId: { $exists: false } },
                    { campaignId: { $in: [null, ''] } },
                ],
            },
            {
                $or: [
                    { referrer: { $regex: 'facebook', $options: 'i' } },
                    { referrer: { $regex: 'apps\\.facebook\\.com', $options: 'i' } },
                    { referrer: { $regex: 'utm_source=facebook', $options: 'i' } },
                    { referrer: { $regex: 'fbclid', $options: 'i' } },
                ],
            },
        ],
    }).sort({ createdAt: -1 }).limit(500);

    let processedCount = 0;
    let errorCount = 0;

    console.log(`Found ${users.length} unattributed users with Facebook referrer.`);

    for (const user of users) {
        try {
            const result = await FacebookService.processInstallReferrer(user.referrer);
            
            if (result.success && result.decrypted) {
                const data = result.decrypted;
                
                // Map Facebook attribution data to our schema
                // Prefer campaign_id to align with Marketing API campaign.id; fallback to group id
                const campaignId = data.campaign_id || data.campaign_group_id;
                const campaignGroupId = data.campaign_group_id || null;
                
                if (campaignId) {
                    user.campaignId = campaignId;
                    if (campaignGroupId) user.campaignGroupId = campaignGroupId;
                    user.facebookAttribution = data;
                    user.installReferrer = result.parsed;
                    await user.save({ validateBeforeSave: false });
                    
                    // Update metrics for this campaign
                    await this.updateCampaignMetrics(campaignId);
                    processedCount++;
                } else {
                    // If we decrypted but found no campaign ID, mark as processed to avoid loop
                    // We can set a flag or just ignore. 
                    // Let's set facebookAttribution even if no campaignId found, 
                    // so we don't process again if we change query to check facebookAttribution
                    user.facebookAttribution = data;
                    user.installReferrer = result.parsed;
                    if (campaignGroupId) user.campaignGroupId = campaignGroupId;
                    await user.save({ validateBeforeSave: false });
                }
            } else {
                 // If decryption failed or no data, we might want to mark it 
                 // so we don't retry forever. For now, we leave it.
                 console.log(`Could not decrypt referrer for user ${user._id}: ${result.error || 'No data'}`);
            }
        } catch (error) {
            console.error(`Error processing attribution for user ${user._id}:`, error);
            errorCount++;
        }
    }

    return { processedCount, errorCount };
};

// Static method to create or update campaign from Facebook API data
facebookCampaignSchema.statics.createOrUpdateFromFacebook = async function (
    campaignData
) {
    const existing = await this.findOne({ campaignId: campaignData.id });

    const updateData = {
        campaignId: campaignData.id,
        campaignName: campaignData.name,
        adAccountId: campaignData.account_id,
        status: campaignData.status,
        objective: campaignData.objective,
        spend: campaignData.spend || 0,
        impressions: campaignData.impressions || 0,
        clicks: campaignData.clicks || 0,
        reach: campaignData.reach || 0,
        inlineLinkClicks: campaignData.inline_link_clicks || 0,
        uniqueClicks: campaignData.unique_clicks || 0,
        outboundClicks: campaignData.outbound_clicks || 0,
        uniqueOutboundClicks: campaignData.unique_outbound_clicks || 0,
        fbPurchases: campaignData.fb_purchases || 0,
        fbPurchaseValue: campaignData.fb_purchase_value || 0,
        fbInstalls: campaignData.fb_installs || 0,
        insightsDateStart: campaignData.date_start ? new Date(campaignData.date_start) : null,
        insightsDateStop: campaignData.date_stop ? new Date(campaignData.date_stop) : null,
        lastSyncedAt: new Date(),
        syncError: null,
    };

    if (existing) {
        // Preserve metrics if not provided in update
        if (!campaignData.adSets) updateData.adSets = existing.adSets;
        if (!campaignData.ads) updateData.ads = existing.ads;
        
        if (campaignData.adSets) updateData.adSets = campaignData.adSets;
        if (campaignData.ads) updateData.ads = campaignData.ads;

        await existing.updateOne(updateData);
        return existing;
    } else {
        return await this.create(updateData);
    }
};

module.exports = mongoose.model('FacebookCampaign', facebookCampaignSchema);
