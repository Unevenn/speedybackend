const mongoose = require('mongoose');
const { processCoinSpend } = require('../utils/levelSystem');

const creditLogSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  action: {
    type: String,
    required: true
  },
  amount: {
    type: Number,
    required: true,
    min: 1
  },
  balanceBefore: {
    type: Number
  },
  balanceAfter: {
    type: Number
  },
  context: {
    type: mongoose.Schema.Types.Mixed
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

creditLogSchema.index({ userId: 1, createdAt: -1 });
creditLogSchema.index({ action: 1 });

// Post-save hook to process coin spending for level system
creditLogSchema.post('save', async function(doc) {
  const spendActions = [
    'message_text', 
    'credit_subtract', 
    'call_voice', 
    'call_video', 
    'boost_purchase', 
    'boost_convert',
    'admin_credit_subtract'
  ];

  if (spendActions.includes(doc.action)) {
    // Process coin spend asynchronously
    // We don't await here to not block the response
    processCoinSpend(doc.userId, doc.amount).catch(err => {
      console.error('Error in CreditLog post-save hook (processCoinSpend):', err);
    });
  }
});

module.exports = mongoose.model('CreditLog', creditLogSchema);
