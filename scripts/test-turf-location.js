const mongoose = require('mongoose');
const UserBotLocation = require('../src/models/UserBotLocation');
require('dotenv').config();

async function testTurfLocationGeneration() {
  try {
    console.log('🧪 Testing Turf.js location generation...');
    
    // Test coordinates in different Turkish cities
    const testLocations = [
      { name: 'Istanbul', lat: 41.0082, lng: 28.9784 },
      { name: 'Ankara', lat: 39.9334, lng: 32.8597 },
      { name: 'Izmir', lat: 38.4192, lng: 27.1287 },
      { name: 'Antalya', lat: 36.8969, lng: 30.7133 },
      { name: 'Bursa', lat: 40.1826, lng: 29.0665 }
    ];
    
    for (const location of testLocations) {
      console.log(`\n📍 Testing near ${location.name} (${location.lat}, ${location.lng})`);
      
      // Generate 5 random locations near each city
      for (let i = 0; i < 5; i++) {
        const result = UserBotLocation.generateRandomLocationNearUser(
          location.lat, 
          location.lng, 
          10 // 10km radius
        );
        
        console.log(`  ${i + 1}. Generated: [${result.coordinates[0].toFixed(4)}, ${result.coordinates[1].toFixed(4)}] - Distance: ${result.distance.toFixed(2)}km`);
      }
    }
    
    // Test edge case: coordinates outside Turkey (should fallback to Ankara)
    console.log('\n🌍 Testing fallback for coordinates outside Turkey...');
    const outsideResult = UserBotLocation.generateRandomLocationNearUser(
      48.8566, // Paris latitude
      2.3522,  // Paris longitude
      10
    );
    console.log(`Fallback result: [${outsideResult.coordinates[0]}, ${outsideResult.coordinates[1]}] - Distance: ${outsideResult.distance}km`);
    
    console.log('\n✅ All tests completed successfully!');
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
  }
}

// Run the test
testTurfLocationGeneration();