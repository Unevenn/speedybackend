const axios = require('axios');
const RevenueCatToken = require('../models/RevenueCatToken');
require('dotenv').config();

/**
 * Service for fetching transaction data from RevenueCat
 */
class RevenueCatTransactionService {
  /**
   * Helper method to perform RevenueCat login and save token
   * @returns {Promise<Object>} - Token data from database
   */
  static async performLogin() {
    try {
      const email = process.env.REVENUECAT_EMAIL;
      const password = process.env.REVENUECAT_PASSWORD;
      
      if (!email || !password) {
        throw new Error('RevenueCat credentials not found in environment variables. Please set REVENUECAT_EMAIL and REVENUECAT_PASSWORD.');
      }
      
      const loginResponse = await axios.post('https://api.revenuecat.com/v1/developers/login', {
        email,
        password
      }, {
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Accept-Language': 'en-US,en;q=0.9',
          'Origin': 'https://app.revenuecat.com',
          'Referer': 'https://app.revenuecat.com/',
          'Sec-Fetch-Dest': 'empty',
          'Sec-Fetch-Mode': 'cors',
          'Sec-Fetch-Site': 'same-site',
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'X-Requested-With': 'XMLHttpRequest'
        }
      });
      

      
      // Save token to database
      await RevenueCatToken.saveToken({
        email: email,
        authentication_token: loginResponse.data.authentication_token,
        authentication_token_expiration: loginResponse.data.authentication_token_expiration,
        distinct_id: loginResponse.data.distinct_id,
        password_is_exposed: loginResponse.data.password_is_exposed,
        show_onboarding: loginResponse.data.show_onboarding
      });
      
      // Return the saved token data
      return await RevenueCatToken.getActiveToken();
    } catch (error) {
      console.error('Error during automatic RevenueCat login:', error.message);
      if (error.response) {
        console.error('RevenueCat login API response:', error.response.data);
      }
      throw error;
    }
  }

  /**
   * Fetch transactions from RevenueCat API
   * @param {Object} options - Optional parameters for the request
   * @param {number} options.limit - Limit the number of transactions returned (default: 50)
   * @param {string} options.startingAfter - Cursor for pagination
   * @returns {Promise<Object>} - Transaction data from RevenueCat
   */
  static async fetchTransactions(options = {}) {
    try {
      const { limit = 50,  start_from } = options;
      
      // Get active token from database
      let tokenData = await RevenueCatToken.getActiveToken();
      
      // If no active token found, try to login automatically using env credentials
      if (!tokenData) {

        try {
          tokenData = await this.performLogin();
          console.log('Automatic login successful. Token saved to database.');
        } catch (loginError) {
          console.error('Automatic login failed:', loginError.message);
          throw new Error('No active RevenueCat authentication token found and automatic login failed. Please login manually or check your environment variables.');
        }
      }
      
      // RevenueCat API configuration
      const REVENUECAT_API_BASE_URL = 'https://api.revenuecat.com/v1';
      
      let url = `${REVENUECAT_API_BASE_URL}/developers/me/transactions`;
      
      // Add query parameters
      const queryParams = new URLSearchParams();
      queryParams.append('limit', limit);
      
      if (start_from) {
        queryParams.append('start_from', start_from);
      }
      
      // Append query parameters to URL
      const queryString = queryParams.toString();
      if (queryString) {
        url = `${url}?${queryString}`;
      }
      
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${tokenData.authentication_token}`,
          'Content-Type': 'application/json',
          'Accept-Encoding': 'gzip',
          'Connection': 'Keep-Alive',
          'User-Agent': 'okhttp/4.8.1',
          'X-Requested-With': 'XMLHttpRequest'
        }
      });
      
      return response.data;
    } catch (error) {
      console.error('Error fetching transactions from RevenueCat:', error.message);
      
      // Check if error is due to expired token
      if (error.response && error.response.status === 401) {
        console.error('RevenueCat authentication token may be expired. Please login again.');
        throw new Error('RevenueCat authentication token expired. Please login again.');
      }
      
      if (error.response) {
        console.error('RevenueCat API response:', error.response.data);
      }
      throw error;
    }
  }
 
}

module.exports = RevenueCatTransactionService;