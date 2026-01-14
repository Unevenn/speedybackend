const axios = require('axios');

class LocationService {
    constructor() {
        this.apiKey = process.env.LOCATIONIQ_API_KEY;
        this.baseUrl = 'https://us1.locationiq.com/v1/reverse';
    }

    /**
     * Get location details from coordinates using LocationIQ reverse geocoding
     * @param {number} lat - Latitude
     * @param {number} lon - Longitude
     * @returns {Promise<Object|null>} Location data or null if failed
     */
    async reverseGeocode(lat, lon) {
        try {
            if (!this.apiKey) {
                console.warn('LocationIQ API key not found in environment variables');
                return null;
            }

            if (!lat || !lon || isNaN(lat) || isNaN(lon)) {
                console.warn('Invalid coordinates provided for reverse geocoding');
                return null;
            }

            const response = await axios.get(this.baseUrl, {
                params: {
                    key: this.apiKey,
                    lat: lat,
                    lon: lon,
                    format: 'json'
                },
                timeout: 5000 // 5 second timeout
            });

            return response.data;
        } catch (error) {
            console.error('LocationIQ reverse geocoding error:', error.message);
            return null;
        }
    }

    /**
     * Extract city name from coordinates
     * @param {number} lat - Latitude
     * @param {number} lon - Longitude
     * @returns {Promise<string|null>} City name or null if not found
     */
    async getCityFromCoordinates(lat, lon) {
        try {
            const locationData = await this.reverseGeocode(lat, lon);
            
            if (!locationData) {
                return null;
            }

            // Try to get city from different possible fields in order of preference
            const city = locationData.city || 
                        locationData.town || 
                        locationData.village || 
                        locationData.suburb || 
                        locationData.state_district ||
                        null;

            return city;
        } catch (error) {
            console.error('Error extracting city from coordinates:', error.message);
            return null;
        }
    }

    /**
     * Extract city name from user location object
     * @param {Object} location - User location object with coordinates
     * @returns {Promise<string|null>} City name or null if not found
     */
    async getCityFromUserLocation(location) {
        try {
            if (!location || !location.coordinates || location.coordinates.length < 2) {
                return null;
            }

            // GeoJSON format: [longitude, latitude]
            const [lon, lat] = location.coordinates;
            return await this.getCityFromCoordinates(lat, lon);
        } catch (error) {
            console.error('Error extracting city from user location:', error.message);
            return null;
        }
    }
}

module.exports = new LocationService();