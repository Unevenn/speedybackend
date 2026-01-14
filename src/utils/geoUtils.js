const geolib = require('geolib');

/**
 * Calculate distance between two coordinates in kilometers
 * @param {Object} coord1 - First coordinate {latitude, longitude}
 * @param {Object} coord2 - Second coordinate {latitude, longitude}
 * @returns {number} Distance in kilometers
 */
const calculateDistance = (coord1, coord2) => {
  try {
    if (!coord1 || !coord2) {
      throw new Error('Both coordinates are required');
    }

    if (!coord1.latitude || !coord1.longitude || !coord2.latitude || !coord2.longitude) {
      throw new Error('Coordinates must have latitude and longitude properties');
    }

    // Validate coordinate ranges
    if (Math.abs(coord1.latitude) > 90 || Math.abs(coord2.latitude) > 90) {
      throw new Error('Latitude must be between -90 and 90 degrees');
    }

    if (Math.abs(coord1.longitude) > 180 || Math.abs(coord2.longitude) > 180) {
      throw new Error('Longitude must be between -180 and 180 degrees');
    }

    const distance = geolib.getDistance(
      { latitude: coord1.latitude, longitude: coord1.longitude },
      { latitude: coord2.latitude, longitude: coord2.longitude }
    );

    // Convert meters to kilometers and round to 2 decimal places
    return Math.round((distance / 1000) * 100) / 100;
  } catch (error) {
    console.error('Error calculating distance:', error);
    throw error;
  }
};

/**
 * Calculate distance between two coordinates in miles
 * @param {Object} coord1 - First coordinate {latitude, longitude}
 * @param {Object} coord2 - Second coordinate {latitude, longitude}
 * @returns {number} Distance in miles
 */
const calculateDistanceInMiles = (coord1, coord2) => {
  const distanceInKm = calculateDistance(coord1, coord2);
  // Convert kilometers to miles (1 km = 0.621371 miles)
  return Math.round(distanceInKm * 0.621371 * 100) / 100;
};

/**
 * Check if a coordinate is within a certain radius of another coordinate
 * @param {Object} center - Center coordinate {latitude, longitude}
 * @param {Object} point - Point to check {latitude, longitude}
 * @param {number} radiusKm - Radius in kilometers
 * @returns {boolean} True if point is within radius
 */
const isWithinRadius = (center, point, radiusKm) => {
  try {
    const distance = calculateDistance(center, point);
    return distance <= radiusKm;
  } catch (error) {
    console.error('Error checking radius:', error);
    return false;
  }
};

/**
 * Get the center point (centroid) of multiple coordinates
 * @param {Array} coordinates - Array of coordinates [{latitude, longitude}, ...]
 * @returns {Object} Center coordinate {latitude, longitude}
 */
const getCenterPoint = (coordinates) => {
  try {
    if (!coordinates || coordinates.length === 0) {
      throw new Error('Coordinates array is required and cannot be empty');
    }

    if (coordinates.length === 1) {
      return coordinates[0];
    }

    const center = geolib.getCenterOfBounds(coordinates);
    return {
      latitude: center.latitude,
      longitude: center.longitude,
    };
  } catch (error) {
    console.error('Error calculating center point:', error);
    throw error;
  }
};

/**
 * Get bounding box for a set of coordinates
 * @param {Array} coordinates - Array of coordinates
 * @returns {Object} Bounding box {minLat, maxLat, minLng, maxLng}
 */
const getBoundingBox = (coordinates) => {
  try {
    if (!coordinates || coordinates.length === 0) {
      throw new Error('Coordinates array is required and cannot be empty');
    }

    const bounds = geolib.getBounds(coordinates);
    return {
      minLat: bounds.minLat,
      maxLat: bounds.maxLat,
      minLng: bounds.minLng,
      maxLng: bounds.maxLng,
    };
  } catch (error) {
    console.error('Error calculating bounding box:', error);
    throw error;
  }
};

/**
 * Generate a random coordinate within a radius of a center point
 * @param {Object} center - Center coordinate {latitude, longitude}
 * @param {number} radiusKm - Radius in kilometers
 * @returns {Object} Random coordinate {latitude, longitude}
 */
const getRandomCoordinateInRadius = (center, radiusKm) => {
  try {
    if (!center || !center.latitude || !center.longitude) {
      throw new Error('Valid center coordinate is required');
    }

    if (!radiusKm || radiusKm <= 0) {
      throw new Error('Valid radius in kilometers is required');
    }

    // Convert radius to meters
    const radiusMeters = radiusKm * 1000;

    // Generate random angle and distance
    const angle = Math.random() * 2 * Math.PI;
    const distance = Math.random() * radiusMeters;

    // Calculate new coordinate
    const newCoord = geolib.computeDestinationPoint(
      center,
      distance,
      angle * (180 / Math.PI) // Convert radians to degrees
    );

    return {
      latitude: newCoord.latitude,
      longitude: newCoord.longitude,
    };
  } catch (error) {
    console.error('Error generating random coordinate:', error);
    throw error;
  }
};

/**
 * Validate coordinate format
 * @param {Object} coordinate - Coordinate to validate {latitude, longitude}
 * @returns {boolean} True if coordinate is valid
 */
const isValidCoordinate = (coordinate) => {
  try {
    if (!coordinate || typeof coordinate !== 'object') {
      return false;
    }

    const { latitude, longitude } = coordinate;

    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      return false;
    }

    if (isNaN(latitude) || isNaN(longitude)) {
      return false;
    }

    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      return false;
    }

    return true;
  } catch (error) {
    return false;
  }
};

/**
 * Convert degrees to radians
 * @param {number} degrees - Degrees to convert
 * @returns {number} Radians
 */
const degreesToRadians = (degrees) => {
  return degrees * (Math.PI / 180);
};

/**
 * Convert radians to degrees
 * @param {number} radians - Radians to convert
 * @returns {number} Degrees
 */
const radiansToDegrees = (radians) => {
  return radians * (180 / Math.PI);
};

/**
 * Get compass bearing between two coordinates
 * @param {Object} start - Start coordinate {latitude, longitude}
 * @param {Object} end - End coordinate {latitude, longitude}
 * @returns {number} Bearing in degrees (0-360)
 */
const getCompassBearing = (start, end) => {
  try {
    if (!isValidCoordinate(start) || !isValidCoordinate(end)) {
      throw new Error('Valid start and end coordinates are required');
    }

    const bearing = geolib.getRhumbLineBearing(start, end);
    return bearing;
  } catch (error) {
    console.error('Error calculating compass bearing:', error);
    throw error;
  }
};

/**
 * Find the closest coordinate from an array of coordinates
 * @param {Object} target - Target coordinate {latitude, longitude}
 * @param {Array} coordinates - Array of coordinates to search
 * @returns {Object} Closest coordinate with distance
 */
const findClosestCoordinate = (target, coordinates) => {
  try {
    if (!isValidCoordinate(target)) {
      throw new Error('Valid target coordinate is required');
    }

    if (!coordinates || coordinates.length === 0) {
      throw new Error('Coordinates array is required and cannot be empty');
    }

    let closest = null;
    let minDistance = Infinity;

    coordinates.forEach((coord, index) => {
      if (isValidCoordinate(coord)) {
        const distance = calculateDistance(target, coord);
        if (distance < minDistance) {
          minDistance = distance;
          closest = {
            coordinate: coord,
            distance,
            index,
          };
        }
      }
    });

    return closest;
  } catch (error) {
    console.error('Error finding closest coordinate:', error);
    throw error;
  }
};

module.exports = {
  calculateDistance,
  calculateDistanceInMiles,
  isWithinRadius,
  getCenterPoint,
  getBoundingBox,
  getRandomCoordinateInRadius,
  isValidCoordinate,
  degreesToRadians,
  radiansToDegrees,
  getCompassBearing,
  findClosestCoordinate,
};