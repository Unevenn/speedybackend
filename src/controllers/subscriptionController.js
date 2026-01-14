const SubscriptionVerificationService = require('../services/subscriptionVerificationService');
const RevenueCatService = require('../services/revenueCatService');
const User = require('../models/User');


class SubscriptionController {
  /**
   * Verify all user subscriptions with RevenueCat
   * @param {Object} req - Express request object
   * @param {Object} res - Express response object
   */
  static async verifyAllSubscriptions(req, res) {
    try {
      const results = await SubscriptionVerificationService.verifyAllSubscriptions();

      return res.status(200).json({
        success: true,
        message: 'Subscription verification completed',
        data: results
      });
    } catch (error) {
      console.error('Error in subscription verification controller:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to verify subscriptions',
        error: error.message
      });
    }
  }

  static async verifyAllSubscriptionsByDate(req, res) {
    try {
      const date = req.body.date;
      const results = await SubscriptionVerificationService.verifyAllSubscriptionsByDate(date);
      return res.status(200).json({
        success: true,
        message: 'Subscription verification completed',
        data: results
      });
    } catch (error) {
      console.error('Error in subscription verification controller:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to verify subscriptions',
        error: error.message
      });
    }
  }
  /**
   * Get a user's subscriptions from RevenueCat
   * @param {Object} req - Express request object
   * @param {Object} res - Express response object
   */
  static async getUserSubscriptions(req, res) {
    try {
      const { deviceId } = req.params;

      if (!deviceId) {
        return res.status(400).json({
          success: false,
          message: 'Device ID is required'
        });
      }

      // Get user from database
      const user = await User.findOne({ deviceId });

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      if (!user.revenuecatId) {
        return res.status(404).json({
          success: false,
          message: 'User has no RevenueCat ID'
        });
      }

      // Get subscriptions from RevenueCat
      const subscriptionsData = await RevenueCatService.getCustomerSubscriptions(user.revenuecatId);

      return res.status(200).json({
        success: true,
        data: {
          deviceId: user.deviceId,
          revenuecatId: user.revenuecatId,
          subscribeStatus: user.subscribeStatus,
          subscriptions: subscriptionsData
        }
      });
    } catch (error) {
      console.error('Error fetching user subscriptions:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to fetch user subscriptions',
        error: error.message
      });
    }
  }

  /**
   * Get a user's purchases from RevenueCat
   * @param {Object} req - Express request object
   * @param {Object} res - Express response object
   */
  static async getUserPurchases(req, res) {
    try {
      const { deviceId } = req.params;
      const { limit, starting_after } = req.query;

      if (!deviceId) {
        return res.status(400).json({
          success: false,
          message: 'Device ID is required'
        });
      }

      // Get user from database
      const user = await User.findOne({ deviceId });

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      if (!user.revenuecatId) {
        return res.status(404).json({
          success: false,
          message: 'User has no RevenueCat ID'
        });
      }

      // Prepare options for the API call
      const options = {};

      if (limit) {
        options.limit = parseInt(limit, 10);
      }

      if (starting_after) {
        options.startingAfter = starting_after;
      }

      // Get purchases from RevenueCat
      const purchasesData = await RevenueCatService.getCustomerPurchases(user.revenuecatId, options);

      return res.status(200).json({
        success: true,
        data: {
          deviceId: user.deviceId,
          revenuecatId: user.revenuecatId,
          subscribeStatus: user.subscribeStatus,
          purchases: purchasesData
        }
      });
    } catch (error) {
      console.error('Error fetching user purchases:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to fetch user purchases',
        error: error.message
      });
    }
  }

  /**
   * Get a list of active entitlements for a user from RevenueCat
   * @param {Object} req - Express request object
   * @param {Object} res - Express response object
   */
  static async getUserEntitlements(req, res) {
    try {
      const { deviceId } = req.params;
      const { limit, starting_after } = req.query;

      if (!deviceId) {
        return res.status(400).json({
          success: false,
          message: 'Device ID is required'
        });
      }

      // Get user from database
      const user = await User.findOne({ deviceId });

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      if (!user.revenuecatId) {
        return res.status(404).json({
          success: false,
          message: 'User does not have a RevenueCat ID'
        });
      }

      // Set up options for the RevenueCat API call
      const options = {};

      if (limit) {
        options.limit = parseInt(limit, 10);
      }

      if (starting_after) {
        options.startingAfter = starting_after;
      }

      // Get customer entitlements from RevenueCat
      const entitlements = await RevenueCatService.getCustomerEntitlements(user.revenuecatId, options);

      return res.status(200).json({
        success: true,
        data: {
          deviceId,
          revenuecatId: user.revenuecatId,
          entitlements
        }
      });
    } catch (error) {
      console.error('Error fetching user entitlements:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to fetch user entitlements',
        error: error.message
      });
    }
  }

  /**
   * Get a list of customers from RevenueCat
   * @param {Object} req - Express request object
   * @param {Object} res - Express response object
   */
  static async getCustomers(req, res) {
    try {
      const { limit, starting_after } = req.query;

      const options = {};

      if (limit) {
        options.limit = parseInt(limit, 10);
      }

      if (starting_after) {
        options.startingAfter = starting_after;
      }

      const customers = await RevenueCatService.getCustomers(options);

      return res.status(200).json({
        success: true,
        data: customers
      });
    } catch (error) {
      console.error('Error fetching customers:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to fetch customers',
        error: error.message
      });
    }
  }

  /**
   * Get a list of products from RevenueCat
   * @param {Object} req - Express request object
   * @param {Object} res - Express response object
   */
  static async getProducts(req, res) {
    try {
      const { limit, starting_after } = req.query;

      const options = {};

      if (limit) {
        options.limit = parseInt(limit, 10);
      }

      if (starting_after) {
        options.startingAfter = starting_after;
      }

      // Get products from RevenueCat
      const productsData = await RevenueCatService.getProducts(options);

      return res.status(200).json({
        success: true,
        data: productsData
      });
    } catch (error) {
      console.error('Error fetching products:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to fetch products',
        error: error.message
      });
    }
  }

  /**
   * Get a list of offerings from RevenueCat
   * @param {Object} req - Express request object
   * @param {Object} res - Express response object
   */
  static async getOfferings(req, res) {
    try {
      const { limit, starting_after } = req.query;

      const options = {};

      if (limit) {
        options.limit = parseInt(limit, 10);
      }

      if (starting_after) {
        options.startingAfter = starting_after;
      }

      // Get offerings from RevenueCat
      const offeringsData = await RevenueCatService.getOfferings(options);

      return res.status(200).json({
        success: true,
        data: offeringsData
      });
    } catch (error) {
      console.error('Error fetching offerings:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to fetch offerings',
        error: error.message
      });
    }
  }

  /**
   * Get a specific offering from RevenueCat
   * @param {Object} req - Express request object
   * @param {Object} res - Express response object
   */
  static async getOffering(req, res) {
    try {
      const { offeringId } = req.params;

      if (!offeringId) {
        return res.status(400).json({
          success: false,
          message: 'Offering ID is required'
        });
      }

      // Get offering from RevenueCat
      const offeringData = await RevenueCatService.getOffering(offeringId);

      return res.status(200).json({
        success: true,
        data: offeringData
      });
    } catch (error) {
      console.error('Error fetching offering:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to fetch offering',
        error: error.message
      });
    }
  }

  /**
   * Get packages for an offering from RevenueCat
   * @param {Object} req - Express request object
   * @param {Object} res - Express response object
   */
  static async getOfferingPackages(req, res) {
    try {
      const { offeringId } = req.params;
      const { limit, starting_after } = req.query;

      if (!offeringId) {
        return res.status(400).json({
          success: false,
          message: 'Offering ID is required'
        });
      }

      const options = {};

      if (limit) {
        options.limit = parseInt(limit, 10);
      }

      if (starting_after) {
        options.startingAfter = starting_after;
      }

      // Get packages from RevenueCat
      const packagesData = await RevenueCatService.getOfferingPackages(offeringId, options);

      return res.status(200).json({
        success: true,
        data: packagesData
      });
    } catch (error) {
      console.error('Error fetching offering packages:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to fetch offering packages',
        error: error.message
      });
    }
  }

  /**
   * Get products for a package in an offering from RevenueCat
   * @param {Object} req - Express request object
   * @param {Object} res - Express response object
   */
  static async getPackageProducts(req, res) {
    try {
      const { offeringId, packageId } = req.params;
      const { limit, starting_after } = req.query;

      if (!offeringId) {
        return res.status(400).json({
          success: false,
          message: 'Offering ID is required'
        });
      }

      if (!packageId) {
        return res.status(400).json({
          success: false,
          message: 'Package ID is required'
        });
      }

      const options = {};

      if (limit) {
        options.limit = parseInt(limit, 10);
      }

      if (starting_after) {
        options.startingAfter = starting_after;
      }

      // Get products from RevenueCat
      const productsData = await RevenueCatService.getPackageProducts(offeringId, packageId, options);

      return res.status(200).json({
        success: true,
        data: productsData
      });
    } catch (error) {
      console.error('Error fetching package products:', error);

      return res.status(500).json({
        success: false,
        message: 'Failed to fetch package products',
        error: error.message
      });
    }
  }

  /**
   * Run subscription verification as a scheduled job (no response)
   */
  static async runScheduledVerification() {
    try {
      console.log('Starting scheduled subscription verification...');

      const results = await SubscriptionVerificationService.verifyAllSubscriptions();

      console.log('Scheduled subscription verification completed:', {
        total: results.total,
        verified: results.verified,
        cancelled: results.cancelled,
        errors: results.errors
      });

      return results;
    } catch (error) {
      console.error('Error in scheduled subscription verification:', error);
      throw error;
    }
  }
}

module.exports = SubscriptionController; 