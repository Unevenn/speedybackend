const admin = require('firebase-admin');

class RemoteConfigService {
  constructor() {
    this.cache = new Map();
    this.cacheExpiry = new Map();
    this.cacheDuration = 30 * 60 * 1000; // 30 minutes cache (increased from 5 minutes)
  }

  /**
   * Get remote config value with caching
   * @param {string} key - The config key to fetch
   * @param {any} defaultValue - Default value if config is not available
   * @returns {Promise<any>} The config value
   */
  async getValue(key, defaultValue = null) {
    try {
      // Check cache first
      if (this.cache.has(key) && this.cacheExpiry.get(key) > Date.now()) {
        return this.cache.get(key);
      }

      // Fetch from Firebase Remote Config
      const remoteConfig = admin.remoteConfig();
      const template = await remoteConfig.getTemplate();
      
      if (template.parameters && template.parameters[key]) {
        const value = template.parameters[key].defaultValue?.value;
        
        // Parse numeric values
        let parsedValue = value;
        if (value && !isNaN(value)) {
          parsedValue = Number(value);
        }
        
        // Cache the value
        this.cache.set(key, parsedValue);
        this.cacheExpiry.set(key, Date.now() + this.cacheDuration);
        
        return parsedValue;
      }
      
      return defaultValue;
    } catch (error) {
      console.error(`Error fetching remote config for key "${key}":`, error.message);
      return defaultValue;
    }
  }

  /**
   * Get multiple config values at once
   * @param {Object} configs - Object with key-defaultValue pairs
   * @returns {Promise<Object>} Object with config values
   */
  async getValues(configs) {
    const results = {};
    
    try {
      // Check if we can get all from cache
      const allCached = Object.keys(configs).every(key => 
        this.cache.has(key) && this.cacheExpiry.get(key) > Date.now()
      );

      if (allCached) {
        Object.keys(configs).forEach(key => {
          results[key] = this.cache.get(key);
        });
        return results;
      }

      // Fetch from Firebase Remote Config
      const remoteConfig = admin.remoteConfig();
      const template = await remoteConfig.getTemplate();
      
      Object.keys(configs).forEach(key => {
        const defaultValue = configs[key];
        
        if (template.parameters && template.parameters[key]) {
          const value = template.parameters[key].defaultValue?.value;
          
          // Parse numeric values
          let parsedValue = value;
          if (value && !isNaN(value)) {
            parsedValue = Number(value);
          }
          
          // Cache the value
          this.cache.set(key, parsedValue);
          this.cacheExpiry.set(key, Date.now() + this.cacheDuration);
          
          results[key] = parsedValue;
        } else {
          results[key] = defaultValue;
        }
      });
      
      return results;
    } catch (error) {
      console.error('Error fetching multiple remote config values:', error.message);
      
      // Return default values on error
      Object.keys(configs).forEach(key => {
        results[key] = configs[key];
      });
      
      return results;
    }
  }

  /**
   * Clear cache for a specific key or all keys
   * @param {string} key - Optional key to clear, if not provided clears all
   */
  clearCache(key = null) {
    if (key) {
      this.cache.delete(key);
      this.cacheExpiry.delete(key);
    } else {
      this.cache.clear();
      this.cacheExpiry.clear();
    }
  }

  /**
   * Get user default values from remote config
   * @returns {Promise<Object>} Object with user default values
   */
  async getUserDefaults() {
    return await this.getValues({
      'user_default_credit': 100,
      'user_default_boosts': 1
    });
  }
}

// Create singleton instance
const remoteConfigService = new RemoteConfigService();

module.exports = remoteConfigService;