#!/usr/bin/env node

require('dotenv').config();
const mongoose = require('mongoose');
const FacebookCampaign = require('../src/models/FacebookCampaign');
require('../src/models/User');
require('../src/models/Purchase');
const facebookService = require('../src/services/facebookService');

async function connect() {
  const mongoOptions = {
    maxIdleTimeMS: 30000,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000, useNewUrlParser: true,
    useUnifiedTopology: true,
    dbName: "speedy"
  };
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/speedy';
  console.log(`Connecting to MongoDB: ${uri}`);
  await mongoose.connect(uri, mongoOptions);
}

async function main() {
  const args = process.argv.slice(2);
  const maxArg = args.find((a) => a.startsWith('--max='));
  const delayArg = args.find((a) => a.startsWith('--delay='));
  const refArg = args.find((a) => a.startsWith('--referrer='));
  const userArg = args.find((a) => a.startsWith('--userId='));
  const reprocessArg = args.find((a) => a.startsWith('--reprocess'));
  const limitArg = args.find((a) => a.startsWith('--limit='));
  const skipArg = args.find((a) => a.startsWith('--skip='));
  
  const max = maxArg ? parseInt(maxArg.split('=')[1], 10) || 0 : 0;
  const delay = delayArg ? parseInt(delayArg.split('=')[1], 10) || 0 : 0;
  const referrer = refArg ? refArg.substring('--referrer='.length) : null;
  const userId = userArg ? userArg.substring('--userId='.length) : null;
  const isReprocess = !!reprocessArg;
  const limit = limitArg ? parseInt(limitArg.split('=')[1], 10) || 100 : 100;
  const skip = skipArg ? parseInt(skipArg.split('=')[1], 10) || 0 : 0;

  await connect();

  // If referrer is provided, process single referrer (optionally update a specific user)
  if (referrer) {
    // ... existing single referrer logic ...
    const result = await facebookService.processInstallReferrer(referrer);
    if (userId) {
      const User = mongoose.model('User');
      const user = await User.findById(userId);
      if (!user) {
        console.error(JSON.stringify({ success: false, error: 'User not found', userId }));
        await mongoose.disconnect();
        process.exit(1);
      }
      if (result.success) {
        user.installReferrer = result.parsed || null;
        user.facebookAttribution = result.decrypted || null;
        const campaignId = result.decrypted && (result.decrypted.campaign_id || result.decrypted.campaign_group_id);
        const campaignGroupId = result.decrypted && result.decrypted.campaign_group_id;
        if (campaignId) {
          user.campaignId = campaignId;
        }
        if (campaignGroupId) {
          user.campaignGroupId = campaignGroupId;
        }
        await user.save();
        if (campaignId) {
          await FacebookCampaign.updateCampaignMetrics(campaignId);
        }
        console.log(JSON.stringify({ success: true, userId, campaignId: user.campaignId || null }));
      } else {
        console.log(JSON.stringify({ success: false, error: result.error || 'Decrypt failed' }));
      }
    } else {
      console.log(JSON.stringify(result));
    }
    await mongoose.disconnect(); 
    return;
  }

  // REPROCESS MODE: Iterate over all users with Facebook referrer
  if (isReprocess) {
    console.log(`Starting reprocess mode (limit: ${limit}, skip: ${skip})...`);
    const User = mongoose.model('User');
    const query = {
      referrer: { $exists: true, $ne: '' },
      // Optional: Filter for users who might have corrupted data if needed, 
      // but for now we reprocess all Facebook users
      $or: [
        { referrer: { $regex: 'facebook', $options: 'i' } },
        { referrer: { $regex: 'apps\\.facebook\\.com', $options: 'i' } },
        { referrer: { $regex: 'utm_source=facebook', $options: 'i' } },
        { referrer: { $regex: 'fbclid', $options: 'i' } },
      ],
    };

    const totalMatching = await User.countDocuments(query);
    console.log(`Total users matching Facebook referrer criteria: ${totalMatching}`);

    const users = await User.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit);
    console.log(`Processing batch of ${users.length} users...`);

    let processedCount = 0;
    let updatedCount = 0;
    let errorCount = 0;

    for (const user of users) {
      try {
        process.stdout.write(`Processing user ${user._id}... `);
        // We MUST use the raw referrer string to re-parse correctly
        // user.referrer holds the raw install referrer string
        const result = await facebookService.processInstallReferrer(user.referrer);

        if (result.success && result.decrypted) {
          const data = result.decrypted;
          // Prefer campaign_id, fallback to group id
          // Note: IDs should now be strings thanks to safeJSONParse
          const campaignId = data.campaign_id || data.campaign_group_id;
          const campaignGroupId = data.campaign_group_id || null;
          
          let hasChanges = false;

          // Check if we need to update campaignId
          // String comparison is now safe and correct
          if (campaignId && String(user.campaignId) !== String(campaignId)) {
            user.campaignId = campaignId;
            hasChanges = true;
          }
          if (campaignGroupId && String(user.campaignGroupId) !== String(campaignGroupId)) {
            user.campaignGroupId = campaignGroupId;
            hasChanges = true;
          }

          // Check if we need to update attribution data (e.g. it was encrypted before or had precision loss)
          // We always update if we successfully decrypted, to ensure stored JSON has string IDs
          if (JSON.stringify(user.facebookAttribution) !== JSON.stringify(data)) {
             user.facebookAttribution = data;
             hasChanges = true;
          }

          if (JSON.stringify(user.installReferrer) !== JSON.stringify(result.parsed)) {
             user.installReferrer = result.parsed;
             hasChanges = true;
          }

          if (hasChanges) {
            await user.save({ validateBeforeSave: false });
            if (campaignId) {
              await FacebookCampaign.updateCampaignMetrics(campaignId);
            }
            updatedCount++;
            console.log(`UPDATED (CID: ${campaignId})`);
          } else {
            console.log('NO CHANGE');
          }
        } else {
           console.log(`SKIPPED (No decryption: ${result.error || 'unknown'})`);
        }
        processedCount++;
      } catch (err) {
        console.log(`ERROR: ${err.message}`);
        errorCount++;
      }
      
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    }

    console.log(`\nReprocess complete.`);
    console.log(`Processed: ${processedCount}`);
    console.log(`Updated: ${updatedCount}`);
    console.log(`Errors: ${errorCount}`);
    
    await mongoose.disconnect();
    return;
  }

  // DEFAULT MODE: Process only unattributed users using model method
  let totalProcessed = 0;
  let totalErrors = 0;

  while (true) {
    const result = await FacebookCampaign.processUnattributedUsers();
    const processed = result && result.processedCount ? result.processedCount : 0;
    const errors = result && result.errorCount ? result.errorCount : 0;
    totalProcessed += processed;
    totalErrors += errors;

    if (max > 0 && totalProcessed >= max) break;
    if (processed === 0) break;
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
  }

  await mongoose.disconnect();
  console.log(JSON.stringify({ success: true, processed: totalProcessed, errors: totalErrors }));
}

main().catch(async (err) => {
  console.error(err && err.message ? err.message : err);
  try { await mongoose.disconnect(); } catch (_) { }
  process.exit(1);
});
