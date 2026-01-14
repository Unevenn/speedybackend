const axios = require('axios');
require('dotenv').config();

// RevenueCat API configuration
const REVENUECAT_API_BASE_URL = 'https://api.revenuecat.com/v2';
const REVENUECAT_PROJECT_ID = process.env.REVENUECAT_PROJECT_ID;
const REVENUECAT_API_KEY = process.env.REVENUECAT_API_KEY;

/**
 * Service for interacting with RevenueCat API
 */
class RevenueCatService {
  /**
   * Get customer details from RevenueCat
   * @param {string} customerId - The RevenueCat customer ID
   * @returns {Promise<Object>} - Customer data from RevenueCat
   */
  static async getCustomerDetails(customerId) {
    try {
      if (!customerId) {
        throw new Error('Customer ID is required');
      }

      const url = `${REVENUECAT_API_BASE_URL}/projects/${REVENUECAT_PROJECT_ID}/customers/${customerId}`;
      
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${REVENUECAT_API_KEY}`,
          'Content-Type': 'application/json'
        }
      });

      return response.data;
    } catch (error) {
      console.error('Error fetching customer details from RevenueCat:', error.message);
      if (error.response) {
        console.error('RevenueCat API response:', error.response.data);
      }
      throw error;
    }
  }

  /**
   * Get a list of customers from RevenueCat
   * @param {Object} options - Optional parameters for the request
   * @param {number} options.limit - Limit the number of customers returned (default: 20)
   * @param {string} options.startingAfter - Cursor for pagination
   * @param {string} options.projectId - Optional project ID (defaults to REVENUECAT_PROJECT_ID from env)
   * @returns {Promise<Object>} - List of customers from RevenueCat
   */
  static async getCustomers(options = {}) {
    try {
      const { 
        limit = 20, 
        startingAfter,
        projectId = REVENUECAT_PROJECT_ID 
      } = options;

      if (!projectId) {
        throw new Error('Project ID is required. Please set REVENUECAT_PROJECT_ID in your environment variables or provide it in the options.');
      }

      let url = `${REVENUECAT_API_BASE_URL}/projects/${projectId}/customers`;
      
      // Add query parameters
      const queryParams = new URLSearchParams();
      queryParams.append('limit', limit);
      
      if (startingAfter) {
        queryParams.append('starting_after', startingAfter);
      }
      
      // Append query parameters to URL if any exist
      const queryString = queryParams.toString();
      if (queryString) {
        url = `${url}?${queryString}`;
      }
      
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${REVENUECAT_API_KEY}`,
          'Content-Type': 'application/json'
        }
      });

      return response.data;
    } catch (error) {
      console.error('Error fetching customers from RevenueCat:', error.message);
      if (error.response) {
        console.error('RevenueCat API response:', error.response.data);
      }
      throw error;
    }
  }

  /**
   * Get a list of subscriptions associated with a customer
   * @param {string} customerId - The RevenueCat customer ID
   * @param {Object} options - Optional parameters for the request
   * @param {number} options.limit - Limit the number of subscriptions returned (default: 20)
   * @param {string} options.startingAfter - Cursor for pagination
   * @returns {Promise<Object>} - List of subscriptions from RevenueCat
   */
  static async getCustomerSubscriptions(customerId, options = {}) {
    try {
      if (!customerId) {
        throw new Error('Customer ID is required');
      }

      const { limit = 20, startingAfter } = options;
      
      let url = `${REVENUECAT_API_BASE_URL}/projects/${REVENUECAT_PROJECT_ID}/customers/${customerId}/subscriptions`;
      
      // Add query parameters
      const queryParams = new URLSearchParams();
      queryParams.append('limit', limit);
      
      if (startingAfter) {
        queryParams.append('starting_after', startingAfter);
      }
      
      // Append query parameters to URL if any exist
      const queryString = queryParams.toString();
      if (queryString) {
        url = `${url}?${queryString}`;
      }
      
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${REVENUECAT_API_KEY}`,
          'Content-Type': 'application/json'
        }
      });

      return response.data;
    } catch (error) {
      console.error('Error fetching customer subscriptions from RevenueCat:', error.message);
      if (error.response) {
        console.error('RevenueCat API response:', error.response.data);
      }
      throw error;
    }
  }

  /**
   * Get a list of purchases associated with a customer
   * @param {string} customerId - The RevenueCat customer ID
   * @param {Object} options - Optional parameters for the request
   * @param {number} options.limit - Limit the number of purchases returned (default: 20)
   * @param {string} options.startingAfter - Cursor for pagination
   * @param {string} options.projectId - Optional project ID (defaults to REVENUECAT_PROJECT_ID from env)
   * @returns {Promise<Object>} - List of purchases from RevenueCat
   */
  static async getCustomerPurchases(customerId, options = {}) {
    try {
      if (!customerId) {
        throw new Error('Customer ID is required');
      }

      const { 
        limit = 20, 
        startingAfter,
        projectId = REVENUECAT_PROJECT_ID 
      } = options;

      if (!projectId) {
        throw new Error('Project ID is required. Please set REVENUECAT_PROJECT_ID in your environment variables or provide it in the options.');
      }

      let url = `${REVENUECAT_API_BASE_URL}/projects/${projectId}/customers/${customerId}/purchases`;
      
      // Add query parameters
      const queryParams = new URLSearchParams();
      queryParams.append('limit', limit);
      
      if (startingAfter) {
        queryParams.append('starting_after', startingAfter);
      }
      
      // Append query parameters to URL if any exist
      const queryString = queryParams.toString();
      if (queryString) {
        url = `${url}?${queryString}`;
      }
      
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${REVENUECAT_API_KEY}`,
          'Content-Type': 'application/json'
        }
      });

      return response.data;
    } catch (error) {
      console.error(`Error fetching purchases for customer ${customerId} from RevenueCat:`, error.message);
      if (error.response) {
        console.error('RevenueCat API response:', error.response.data);
      }
      throw error;
    }
  }

  /**
   * Get a list of active entitlements associated with a customer
   * @param {string} customerId - The RevenueCat customer ID
   * @param {Object} options - Optional parameters for the request
   * @param {number} options.limit - Limit the number of entitlements returned (default: 20)
   * @param {string} options.startingAfter - Cursor for pagination
   * @param {string} options.projectId - Optional project ID (defaults to REVENUECAT_PROJECT_ID from env)
   * @returns {Promise<Object>} - List of active entitlements from RevenueCat
   */
  static async getCustomerEntitlements(customerId, options = {}) {
    try {
      if (!customerId) {
        throw new Error('Customer ID is required');
      }

      const { 
        limit = 20, 
        startingAfter,
        projectId = REVENUECAT_PROJECT_ID 
      } = options;

      if (!projectId) {
        throw new Error('Project ID is required. Please set REVENUECAT_PROJECT_ID in your environment variables or provide it in the options.');
      }

      let url = `${REVENUECAT_API_BASE_URL}/projects/${projectId}/customers/${customerId}/active_entitlements`;
      
      // Add query parameters
      const queryParams = new URLSearchParams();
      queryParams.append('limit', limit);
      
      if (startingAfter) {
        queryParams.append('starting_after', startingAfter);
      }
      
      // Append query parameters to URL if any exist
      const queryString = queryParams.toString();
      if (queryString) {
        url = `${url}?${queryString}`;
      }
      
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${REVENUECAT_API_KEY}`,
          'Content-Type': 'application/json'
        }
      });

      return response.data;
    } catch (error) {
      console.error('Error fetching customer entitlements from RevenueCat:', error.message);
      if (error.response) {
        console.error('RevenueCat API response:', error.response.data);
      }
      throw error;
    }
  }

  /**
   * Get a list of products from RevenueCat
   * @param {Object} options - Optional parameters for the request
   * @param {number} options.limit - Limit the number of products returned (default: 20)
   * @param {string} options.startingAfter - Cursor for pagination
   * @param {string} options.projectId - Optional project ID (defaults to REVENUECAT_PROJECT_ID from env)
   * @returns {Promise<Object>} - List of products from RevenueCat
   */ 
  static async getProducts(options = {}) {
    try {
      const { 
        limit = 20, 
        startingAfter,
        projectId = REVENUECAT_PROJECT_ID 
      } = options;

      if (!projectId) {
        throw new Error('Project ID is required. Please set REVENUECAT_PROJECT_ID in your environment variables or provide it in the options.');
      }

      let url = `${REVENUECAT_API_BASE_URL}/projects/${projectId}/products`;
      
      // Add query parameters
      const queryParams = new URLSearchParams();
      queryParams.append('limit', limit);
      
      if (startingAfter) {
        queryParams.append('starting_after', startingAfter);
      }
      
      // Append query parameters to URL if any exist
      const queryString = queryParams.toString();
      if (queryString) {
        url = `${url}?${queryString}`;
      }
      
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${REVENUECAT_API_KEY}`,
          'Content-Type': 'application/json'
        }
      });

      return response.data;
    } catch (error) {
      console.error('Error fetching products from RevenueCat:', error.message);
      if (error.response) {
        console.error('RevenueCat API response:', error.response.data);
      }
      throw error;
    }
  }

  /**
   * Get a list of offerings from RevenueCat
   * @param {Object} options - Optional parameters for the request
   * @param {number} options.limit - Limit the number of offerings returned (default: 20)
   * @param {string} options.startingAfter - Cursor for pagination
   * @param {string} options.projectId - Optional project ID (defaults to REVENUECAT_PROJECT_ID from env)
   * @returns {Promise<Object>} - List of offerings from RevenueCat
   */
  static async getOfferings(options = {}) {
    try {
      const { 
        limit = 20, 
        startingAfter,
        projectId = REVENUECAT_PROJECT_ID 
      } = options;

      if (!projectId) {
        throw new Error('Project ID is required. Please set REVENUECAT_PROJECT_ID in your environment variables or provide it in the options.');
      }

      let url = `${REVENUECAT_API_BASE_URL}/projects/${projectId}/offerings`;
      
      // Add query parameters
      const queryParams = new URLSearchParams();
      queryParams.append('limit', limit);
      
      if (startingAfter) {
        queryParams.append('starting_after', startingAfter);
      }
      
      // Append query parameters to URL if any exist
      const queryString = queryParams.toString();
      if (queryString) {
        url = `${url}?${queryString}`;
      }
      
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${REVENUECAT_API_KEY}`,
          'Content-Type': 'application/json'
        }
      });

      return response.data;
    } catch (error) {
      console.error('Error fetching offerings from RevenueCat:', error.message);
      if (error.response) {
        console.error('RevenueCat API response:', error.response.data);
      }
      throw error;
    }
  }

  /**
   * Get a specific offering from RevenueCat
   * @param {string} offeringId - The offering ID
   * @param {Object} options - Optional parameters for the request
   * @param {string} options.projectId - Optional project ID (defaults to REVENUECAT_PROJECT_ID from env)
   * @returns {Promise<Object>} - Offering data from RevenueCat
   */
  static async getOffering(offeringId, options = {}) {
    try {
      if (!offeringId) {
        throw new Error('Offering ID is required');
      }

      const { projectId = REVENUECAT_PROJECT_ID } = options;

      if (!projectId) {
        throw new Error('Project ID is required. Please set REVENUECAT_PROJECT_ID in your environment variables or provide it in the options.');
      }

      const url = `${REVENUECAT_API_BASE_URL}/projects/${projectId}/offerings/${offeringId}`;
      
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${REVENUECAT_API_KEY}`,
          'Content-Type': 'application/json'
        }
      });

      return response.data;
    } catch (error) {
      console.error(`Error fetching offering ${offeringId} from RevenueCat:`, error.message);
      if (error.response) {
        console.error('RevenueCat API response:', error.response.data);
      }
      throw error;
    }
  }

  /**
   * Get a list of packages in an offering
   * @param {string} offeringId - The offering ID
   * @param {Object} options - Optional parameters for the request
   * @param {number} options.limit - Limit the number of packages returned (default: 20)
   * @param {string} options.startingAfter - Cursor for pagination
   * @param {string} options.projectId - Optional project ID (defaults to REVENUECAT_PROJECT_ID from env)
   * @returns {Promise<Object>} - List of packages from RevenueCat
   */
  static async getOfferingPackages(offeringId, options = {}) {
    try {
      if (!offeringId) {
        throw new Error('Offering ID is required');
      }

      const { 
        limit = 20, 
        startingAfter,
        projectId = REVENUECAT_PROJECT_ID 
      } = options;

      if (!projectId) {
        throw new Error('Project ID is required. Please set REVENUECAT_PROJECT_ID in your environment variables or provide it in the options.');
      }

      let url = `${REVENUECAT_API_BASE_URL}/projects/${projectId}/offerings/${offeringId}/packages`;
      
      // Add query parameters
      const queryParams = new URLSearchParams();
      queryParams.append('limit', limit);
      
      if (startingAfter) {
        queryParams.append('starting_after', startingAfter);
      }
      
      // Append query parameters to URL if any exist
      const queryString = queryParams.toString();
      if (queryString) {
        url = `${url}?${queryString}`;
      }
      
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${REVENUECAT_API_KEY}`,
          'Content-Type': 'application/json'
        }
      });

      return response.data;
    } catch (error) {
      console.error(`Error fetching packages for offering ${offeringId} from RevenueCat:`, error.message);
      if (error.response) {
        console.error('RevenueCat API response:', error.response.data);
      }
      throw error;
    }
  }

  /**
   * Get a list of products attached to a package in an offering
   * @param {string} offeringId - The offering ID
   * @param {string} packageId - The package ID
   * @param {Object} options - Optional parameters for the request
   * @param {number} options.limit - Limit the number of products returned (default: 20)
   * @param {string} options.startingAfter - Cursor for pagination
   * @param {string} options.projectId - Optional project ID (defaults to REVENUECAT_PROJECT_ID from env)
   * @returns {Promise<Object>} - List of products from RevenueCat
   */
  static async getPackageProducts(offeringId, packageId, options = {}) {
    try {
      if (!offeringId) {
        throw new Error('Offering ID is required');
      }

      if (!packageId) {
        throw new Error('Package ID is required');
      }

      const { 
        limit = 20, 
        startingAfter,
        projectId = REVENUECAT_PROJECT_ID 
      } = options;

      if (!projectId) {
        throw new Error('Project ID is required. Please set REVENUECAT_PROJECT_ID in your environment variables or provide it in the options.');
      }

      let url = `${REVENUECAT_API_BASE_URL}/projects/${projectId}/offerings/${offeringId}/packages/${packageId}/products`;
      
      // Add query parameters
      const queryParams = new URLSearchParams();
      queryParams.append('limit', limit);
      
      if (startingAfter) {
        queryParams.append('starting_after', startingAfter);
      }
      
      // Append query parameters to URL if any exist
      const queryString = queryParams.toString();
      if (queryString) {
        url = `${url}?${queryString}`;
      }
      
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${REVENUECAT_API_KEY}`,
          'Content-Type': 'application/json'
        }
      });

      return response.data;
    } catch (error) {
      console.error(`Error fetching products for package ${packageId} in offering ${offeringId} from RevenueCat:`, error.message);
      if (error.response) {
        console.error('RevenueCat API response:', error.response.data);
      }
      throw error;
    }
  }

  /**
   * Get overview metrics for a project from RevenueCat
   * @param {Object} options - Optional parameters for the request
   * @param {string} options.period - The period for which to fetch metrics (e.g., 'day', 'week', 'month', 'year')
   * @param {string} options.startDate - The start date for the metrics (ISO 8601 format)
   * @param {string} options.endDate - The end date for the metrics (ISO 8601 format)
   * @param {string} options.projectId - Optional project ID (defaults to REVENUECAT_PROJECT_ID from env)
   * @returns {Promise<Object>} - Project overview metrics from RevenueCat
   */
  static async getProjectOverviewMetrics(options = {}) {
    try {
      const { 
        period = 'month', 
        startDate, 
        endDate,
        projectId = REVENUECAT_PROJECT_ID 
      } = options;

      if (!projectId) {
        throw new Error('Project ID is required. Please set REVENUECAT_PROJECT_ID in your environment variables or provide it in the options.');
      }

      let url = `${REVENUECAT_API_BASE_URL}/projects/${projectId}/metrics/overview`;
      
      // Add query parameters
      const queryParams = new URLSearchParams();
      queryParams.append('period', period);
      
      if (startDate) {
        queryParams.append('start_date', startDate);
      }
      
      if (endDate) {
        queryParams.append('end_date', endDate);
      }
      
      // Append query parameters to URL
      const queryString = queryParams.toString();
      url = `${url}?${queryString}`;
      

      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${REVENUECAT_API_KEY}`,
          'Content-Type': 'application/json'
        }
      });
      console.log(response.data)
      return response.data;
    } catch (error) {
      console.error('Error fetching project overview metrics from RevenueCat:', error.message);
      if (error.response) {
        console.error('RevenueCat API response:', error.response.data);
      }
      throw error;
    }
  }

}

module.exports = RevenueCatService; 