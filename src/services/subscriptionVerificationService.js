const RevenueCatService = require('./revenueCatService');
const User = require('../models/User');
const { assignPremiumRosette } = require('../utils/levelSystem');

/**
 * Service for verifying user subscriptions with RevenueCat
 */
class SubscriptionVerificationService {
  // Store products cache to avoid multiple API calls
  static productsCache = null;

  /**
   * Verify and update subscription status for all users with non-None subscription status
   * @returns {Promise<Object>} - Results of the verification process
   */
  static async verifyAllSubscriptions() {
    try {
      // Get all users with non-None subscription status
      const users = await User.find({
        subscribeStatus: {
          $nin: ["None", "none"]
        }
      });



      const results = {
        total: users.length,
        verified: 0,
        cancelled: 0,
        errors: 0,
        details: []
      };

      // Fetch all products from RevenueCat to have the store_identifier mapping
      await this.loadProductsCache();

      // Process each user
      for (const user of users) {
        await this.processUserSubscription(user, results);
      }

      return results;
    } catch (error) {
      console.error('Error in subscription verification service:', error);
      throw error;
    }
  }

  static async verifyAllSubscriptionsByDate(date) {
    try {
      // Get all users with non-None subscription status and created after the specified date
      const users = await User.find({
        createdAt: { $gt: date }
      });

      console.log(`Found ${users.length} users with active subscriptions to verify`);

      const results = {
        total: users.length,
        verified: 0,
        cancelled: 0,
        errors: 0,
        details: []
      };

      // Fetch all products from RevenueCat to have the store_identifier mapping
      await this.loadProductsCache();

      // Process each user
      for (const user of users) {
        await this.processUserSubscription(user, results);
      }

      return results;
    } catch (error) {
      console.error('Error in subscription verification service:', error);
      throw error;
    }
  }
  /**
   * Process subscription verification for a single user
   * @param {Object} user - User model object
   * @param {Object} results - Results object to update with verification outcomes
   * @returns {Promise<void>}
   */
  static async processUserSubscription(user, results) {
    try {
      // Skip users without a RevenueCat ID
      if (!user.revenuecatId) {
        results.details.push({
          userId: user._id,
          deviceId: user.deviceId,
          status: 'skipped',
          reason: 'No RevenueCat ID'
        });
        return;
      }

      // Get customer subscriptions from RevenueCat
      const subscriptionsData = await RevenueCatService.getCustomerSubscriptions(user.revenuecatId);

      // Check if user has active subscriptions
      const hasActiveSubscription = this.hasActiveSubscriptionFromList(subscriptionsData);

      if (subscriptionsData.items && subscriptionsData.items.length > 0) {
        const productId = subscriptionsData.items[0].product_id;
        const store_subscription_identifier = subscriptionsData.items[0].store_subscription_identifier || '';
        // Get the store_identifier from the products cache
        const storeIdentifier = await this.getStoreIdentifierForProduct(productId);
        // Convert timestamp to Date object
        const startsAt = new Date(parseInt(subscriptionsData.items[0].current_period_starts_at));
        const endAt = new Date(parseInt(subscriptionsData.items[0].current_period_ends_at));
        if (hasActiveSubscription) {
          await User.updateSubscriptionStatus(user.deviceId, storeIdentifier || productId, startsAt);

          await User.updateUserWithRevenueCatData(user.deviceId, subscriptionsData);

          results.verified++;
          results.details.push({
            userId: user._id,
            deviceId: user.deviceId,
            status: 'verified',
          });
        } else {
          // Set subscription status to None
          await User.updateSubscriptionStatus(user.deviceId, 'None', null);

          results.cancelled++;
          results.details.push({
            userId: user._id,
            deviceId: user.deviceId,
            status: 'cancelled',
            reason: 'No active subscription found'
          });
        }
      }
    } catch (error) {
      console.error(`Error verifying subscription for user ${user._id}:`, error.message);

      results.errors++;
      results.details.push({
        userId: user._id,
        deviceId: user.deviceId,
        status: 'error',
        error: error.message
      });
    }
  }

  /**
   * Load products from RevenueCat and cache them
   * @returns {Promise<void>}
   */
  static async loadProductsCache() {
    try {
      if (!this.productsCache) {
        console.log('Loading products from RevenueCat...');
        const productsData = await RevenueCatService.getProducts();

        // Create a map of product ID to store_identifier
        this.productsCache = {};
        if (productsData && productsData.items && Array.isArray(productsData.items)) {
          productsData.items.forEach(product => {
            this.productsCache[product.id] = {
              storeIdentifier: product.store_identifier,
              type: product.type,
              duration: product.subscription ? product.subscription.duration : null
            };
          });
        }

        console.log(`Cached ${Object.keys(this.productsCache).length} products from RevenueCat`);
      }
    } catch (error) {
      console.error('Error loading products cache:', error);
      // Initialize an empty cache in case of error
      this.productsCache = {};
    }
  }

  /**
   * Get the store_identifier for a product ID
   * @param {string} productId - The product ID from RevenueCat
   * @returns {Promise<string>} - The store_identifier for the product
   */
  static async getStoreIdentifierForProduct(productId) {
    // Make sure the products cache is loaded
    await this.loadProductsCache();

    // Check if the product ID exists in the cache
    if (this.productsCache && this.productsCache[productId]) {
      return this.productsCache[productId].storeIdentifier;
    }

    // If the product is not found in the cache, try to fetch it directly
    try {
      console.log(`Product ID ${productId} not found in cache, fetching products again...`);
      // Clear the cache and reload
      this.productsCache = null;
      await this.loadProductsCache();

      // Check again after reloading
      if (this.productsCache && this.productsCache[productId]) {
        return this.productsCache[productId].storeIdentifier;
      }
    } catch (error) {
      console.error(`Error fetching store_identifier for product ${productId}:`, error);
    }

    // If still not found, fall back to extracting from product ID
    console.log(`Could not find store_identifier for product ${productId}, using fallback method`);
    return this.extractStoreIdentifierFallback(productId);
  }

  /**
   * Fallback method to extract store identifier from product ID
   * @param {string} productId - The product ID from RevenueCat
   * @returns {string} - The extracted store identifier (e.g., monthly, yearly, weekly)
   */
  static extractStoreIdentifierFallback(productId) {
    if (!productId) {
      return 'unknown';
    }

    // Convert to lowercase for consistent matching
    const id = productId.toLowerCase();

    // Check for common subscription patterns
    if (id.includes('monthly') || id.includes('month') || id.includes('1m') || id.includes('_m_')) {
      return 'monthly';
    } else if (id.includes('yearly') || id.includes('year') || id.includes('1y') || id.includes('_y_')) {
      return 'yearly';
    } else if (id.includes('weekly') || id.includes('week') || id.includes('1w') || id.includes('_w_')) {
      return 'weekly';
    } else if (id.includes('quarterly') || id.includes('quarter') || id.includes('3m') || id.includes('_q_')) {
      return 'quarterly';
    } else if (id.includes('lifetime') || id.includes('forever') || id.includes('permanent')) {
      return 'lifetime';
    } else if (id.includes('trial')) {
      return 'trial';
    }

    // If no pattern is matched, return the product ID as is
    return productId;
  }

  /**
   * Check if a customer has any active subscriptions from the subscriptions list endpoint
   * @param {Object} subscriptionsData - Subscriptions data from RevenueCat
   * @returns {boolean} - Whether the customer has active subscriptions
   */
  static hasActiveSubscriptionFromList(subscriptionsData) {
    if (!subscriptionsData || !subscriptionsData.items || !Array.isArray(subscriptionsData.items)) {
      return false;
    }

    // Check if any subscription is active
    return subscriptionsData.items.some(subscription =>
      subscription.status === 'active' || subscription.status === 'trial'
    );
  }

  /**
   * Check if a customer has any active subscriptions from customer details
   * @param {Object} customerDetails - Customer details from RevenueCat
   * @returns {boolean} - Whether the customer has active subscriptions
   */
  static hasActiveSubscription(customerDetails) {
    if (!customerDetails || !customerDetails.subscriptions) {
      return false;
    }

    // Check if any subscription is active
    for (const [productId, subscription] of Object.entries(customerDetails.subscriptions)) {
      if (subscription.status === 'active' || subscription.status === 'trial') {
        return true;
      }
    }

    return false;
  }
}

module.exports = SubscriptionVerificationService; 