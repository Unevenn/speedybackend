const mongoose = require("mongoose");
const { v4: uuidv4 } = require("uuid");


const purchaseSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      default: () => uuidv4().replace(/\-/g, ""),
    },
    deviceId: {
      type: String
    },
    productId: {
      type: String,
    },
    transactionId: {
      type: String,
      unique: true,
    },
    isRenewable: {
      type: Boolean,
    },
    purchaseDate: {
      type: Date
    },
    endDate: {
      type: Date
    },
    type: {
      type: String,
      enum: ['subscription', 'one_time']
    },
    // Added new fields for RevenueCat integration
    revenue: {
      type: Number,
      default: 0
    },
    revenueCurrency: {
      type: String
    },
    revenueInCurrency: {
      type: Number
    },
    subscriberId: {
      type: String
    },
    store: {
      type: String
    },
    subscriberCountryCode: {
      type: String
    },
    isRenewal: {
      type: Boolean,
      default: false
    },
    isSandbox: {
      type: Boolean,
      default: false
    },
    isTrialPeriod: {
      type: Boolean,
      default: false
    },
    isTrialConversion: {
      type: Boolean,
      default: false
    },
    wasRefunded: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true,
    collection: "purchases",
  }
);

purchaseSchema.statics.createPurchase = async function (data) {
  try {
    const purchase = await this.create(data);
    return purchase;
  } catch (error) {
    console.log(error)
    throw error;
  }
}

// Add a method to create or update purchases from RevenueCat transactions
purchaseSchema.statics.createFromRevenueCatTransaction = async function (transaction) {
  try {
    if (!transaction.store_transaction_identifier) {
      console.warn('Skipping transaction without identifier:', transaction);
      return null;
    }

    if (!transaction.purchase_date) {
      console.warn('Transaction missing purchase_date:', transaction.store_transaction_identifier);
    }

    const purchaseData = {
      transactionId: transaction.store_transaction_identifier,
      productId: transaction.product_identifier,
      purchaseDate: transaction.purchase_date ? new Date(transaction.purchase_date) : new Date(), // Fallback to now if missing, but log warning
      endDate: transaction.expires_date ? new Date(transaction.expires_date) : null,
      type: transaction.expires_date ? 'subscription' : 'one_time',
      isRenewable: !!transaction.expires_date,
      revenue: transaction.revenue,
      revenueCurrency: transaction.revenue_currency,
      revenueInCurrency: transaction.revenue_in_currency,
      subscriberId: transaction.subscriber_id,
      store: transaction.store,
      subscriberCountryCode: transaction.subscriber_country_code,
      isRenewal: transaction.is_renewal,
      isSandbox: transaction.is_sandbox,
      isTrialPeriod: transaction.is_trial_period,
      isTrialConversion: transaction.is_trial_conversion,
      wasRefunded: transaction.was_refunded,
    };

    // Use findOneAndUpdate with upsert to prevent duplicates atomically
    const result = await this.findOneAndUpdate(
      { transactionId: purchaseData.transactionId },
      { $set: purchaseData },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    
    return result;
  } catch (error) {
    // If it's a duplicate key error, we can ignore it or log it (though upsert handles most cases)
    if (error.code === 11000) {
      console.warn(`Duplicate transaction detected and handled: ${transaction.store_transaction_identifier}`);
      return await this.findOne({ transactionId: transaction.store_transaction_identifier });
    }
    console.error('Error creating purchase from RevenueCat transaction:', error);
    throw error;
  }
};

module.exports = mongoose.model("Purchase", purchaseSchema);
