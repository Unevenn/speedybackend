require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../src/models/User');
const CreditLog = require('../src/models/CreditLog');
const { processCoinSpend, assignPremiumRosette } = require('../src/utils/levelSystem');

const SPEND_ACTIONS = [
  'message_text', 
  'credit_subtract', 
  'call_voice', 
  'call_video', 
  'boost_purchase', 
  'boost_convert',
  'admin_credit_subtract'
];

async function backfill() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to MongoDB');

    const users = await User.find({});
    console.log(`Found ${users.length} users`);

    for (const user of users) {
      console.log(`Processing user ${user._id} (${user.name})`);

      // Calculate total spent
      const logs = await CreditLog.aggregate([
        { $match: { userId: user._id, action: { $in: SPEND_ACTIONS } } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]);

      const totalSpent = logs.length > 0 ? logs[0].total : 0;
      console.log(`Total spent: ${totalSpent}`);

      // Reset fields to ensure correct calculation
      user.totalSpentCoin = 0;
      user.highestLevel = 0;
      await user.save({ validateBeforeSave: false });

      if (totalSpent > 0) {
        // processCoinSpend adds amount to totalSpentCoin and recalculates level
        await processCoinSpend(user._id, totalSpent);
      }

      // Check premium status
      if (user.subscribeStatus && user.subscribeStatus !== 'None') {
        console.log('User is premium, assigning rosette');
        await assignPremiumRosette(user._id);
      }
    }

    console.log('Backfill completed');
    process.exit(0);
  } catch (error) {
    console.error('Backfill failed:', error);
    process.exit(1);
  }
}

backfill();
