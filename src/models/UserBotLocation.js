const mongoose = require('mongoose');
const turf = require('@turf/turf');
const turkeyGeoJSON = require('../utils/turkey.json'); // GeoJSON polygon
const globalLand = require('../utils/globalLand'); // Natural Earth land (GeoJSON Feature)

const userBotLocationSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  // Anchor location where bot points were generated around the user
  anchorLocation: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number], // [longitude, latitude]
      required: false
    }
  },
  botLocations: [{
    botId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point'
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        required: true
      }
    },
    distance: {
      type: Number, // Distance in km
      required: true
    },
    generatedAt: {
      type: Date,
      default: Date.now
    }
  }],
  lastUpdated: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

// Create geospatial index for bot locations
userBotLocationSchema.index({ 'botLocations.location': '2dsphere' });

// Compound index for efficient queries
userBotLocationSchema.index({ userId: 1, 'botLocations.botId': 1 });



// Generate safe random location near user
// - If the user is in Turkey: keep the sea/land control using Turkey GeoJSON (don't place points in the sea)
// - If the user is outside Turkey: place the bot near the user's location globally without the Turkey constraint
userBotLocationSchema.statics.generateRandomLocationNearUser = function(userLat, userLng, maxDistanceKm = 10) {
  const userPt = turf.point([userLng, userLat]);
  const userInTurkey = turf.booleanPointInPolygon(userPt, turkeyGeoJSON);

  let attempts = 0;
  const maxAttempts = 100;

  // Helper: robust point-in-land check that supports Feature, FeatureCollection, Polygon, or MultiPolygon.
  const isPointOnGlobalLand = (pt) => {
    try {
      if (!globalLand) return true; // If land data is unavailable, don't block
      if (globalLand.type === 'FeatureCollection' && Array.isArray(globalLand.features)) {
        for (const feat of globalLand.features) {
          if (!feat || !feat.geometry) continue;
          const geomType = feat.geometry.type;
          if (geomType === 'Polygon' || geomType === 'MultiPolygon') {
            if (turf.booleanPointInPolygon(pt, feat)) return true;
          }
        }
        return false;
      }
      // Handle Feature or raw geometry object
      const target = globalLand.type === 'Feature' ? globalLand : { type: 'Feature', geometry: globalLand };
      if (!target.geometry || !target.geometry.type) return true;
      const geomType = target.geometry.type;
      if (geomType !== 'Polygon' && geomType !== 'MultiPolygon') return true; // Not a polygon type, don't block
      return turf.booleanPointInPolygon(pt, target);
    } catch (err) {
      // In case of any unexpected error from turf, allow the point (fail-open)
      return true;
    }
  };

  // Helper to generate a random nearby point around the user
  const generateNearbyPoint = () => {
    const randomAngle = Math.random() * 2 * Math.PI; // 0 .. 2π
    const randomDistance = Math.random() * maxDistanceKm; // km

    const latOffset = (randomDistance / 111.32) * Math.cos(randomAngle);
    const cosLat = Math.cos(userLat * Math.PI / 180);
    // Avoid division by zero near the poles
    const safeCosLat = Math.abs(cosLat) < 1e-6 ? 1e-6 : cosLat;
    const lngOffset = (randomDistance / (111.32 * safeCosLat)) * Math.sin(randomAngle);

    const botLat = userLat + latOffset;
    const botLng = userLng + lngOffset;
    return { botLat, botLng, randomDistance };
  };

  if (userInTurkey) {
    // Keep Turkey land control (don't put bots into the sea or outside borders)
    while (attempts < maxAttempts) {
      const { botLat, botLng, randomDistance } = generateNearbyPoint();
      const pt = turf.point([botLng, botLat]);
      if (!turf.booleanPointInPolygon(pt, turkeyGeoJSON)) {
        attempts++;
        continue; // Retry until we get a point inside Turkey
      }
      return {
        coordinates: [botLng, botLat],
        distance: randomDistance
      };
    }

    // If we couldn't find a valid point in Turkey, return user's location
    return {
      coordinates: [userLng, userLat],
      distance: 0
    };
  }

  // User is outside Turkey: scatter near the user's location, but ensure the point is on land (global land polygon)
  while (attempts < maxAttempts) {
    const { botLat, botLng, randomDistance } = generateNearbyPoint();
    const pt = turf.point([botLng, botLat]);
    if (!isPointOnGlobalLand(pt)) {
      attempts++;
      continue; // Retry until we get a point on land
    }
    return {
      coordinates: [botLng, botLat],
      distance: randomDistance
    };
  }

  // If we couldn't find a valid land point, return user's location
  return {
    coordinates: [userLng, userLat],
    distance: 0
  };
};

// Instance method to add or update bot location
userBotLocationSchema.methods.addOrUpdateBotLocation = function(botId, userLat, userLng, maxDistanceKm = 10) {
  const existingBotIndex = this.botLocations.findIndex(bot => bot.botId.toString() === botId.toString());
  
  const locationData = this.constructor.generateRandomLocationNearUser(userLat, userLng, maxDistanceKm);
  
  const botLocationData = {
    botId,
    location: {
      type: 'Point',
      coordinates: locationData.coordinates
    },
    distance: locationData.distance,
    generatedAt: new Date()
  };
  
  if (existingBotIndex >= 0) {
    // Update existing bot location
    this.botLocations[existingBotIndex] = botLocationData;
  } else {
    // Add new bot location
    this.botLocations.push(botLocationData);
  }
  
  this.lastUpdated = new Date();
  return botLocationData;
};

// Instance method to get bot location
userBotLocationSchema.methods.getBotLocation = function(botId) {
  return this.botLocations.find(bot => bot.botId.toString() === botId.toString());
};

module.exports = mongoose.model('UserBotLocation', userBotLocationSchema);