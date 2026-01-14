const locationService = require('../services/locationService');

/**
 * Extract city name from coordinates using LocationIQ
 * @param {number} lat - Latitude
 * @param {number} lon - Longitude
 * @returns {Promise<string>} City name or empty string if not found
 */
async function getCityFromCoordinates(lat, lon) {
    try {
        const city = await locationService.getCityFromCoordinates(lat, lon);
        return city || '';
    } catch (error) {
        console.error('Error in getCityFromCoordinates utility:', error.message);
        return '';
    }
}

/**
 * Extract city name from user location object
 * @param {Object} location - User location object with coordinates
 * @returns {Promise<string>} City name or empty string if not found
 */
async function getCityFromUserLocation(location) {
    try {
        const city = await locationService.getCityFromUserLocation(location);
        return city || '';
    } catch (error) {
        console.error('Error in getCityFromUserLocation utility:', error.message);
        return '';
    }
}

/**
 * Validate coordinates
 * @param {number} lat - Latitude
 * @param {number} lon - Longitude
 * @returns {boolean} True if coordinates are valid
 */
function validateCoordinates(lat, lon) {
    return !isNaN(lat) && !isNaN(lon) && 
           lat >= -90 && lat <= 90 && 
           lon >= -180 && lon <= 180;
}

module.exports = {
    getCityFromCoordinates,
    getCityFromUserLocation,
    validateCoordinates
};