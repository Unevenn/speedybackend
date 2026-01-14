/**
 * Create geospatial index for location field in MongoDB
 * This script creates the necessary 2dsphere index for $geoNear queries
 */

const mongoose = require('mongoose');
require('dotenv').config();

async function createGeospatialIndex() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });

    console.log('Connected to MongoDB');

    // Get the users collection
    const db = mongoose.connection.db;
    const usersCollection = db.collection('users');

    // Check existing indexes
    console.log('Checking existing indexes...');
    const existingIndexes = await usersCollection.indexes();
    console.log('Existing indexes:', existingIndexes.map(idx => idx.name));

    // Check if location index already exists
    const locationIndexExists = existingIndexes.some(idx => 
      idx.key && idx.key.location
    );

    if (locationIndexExists) {
      console.log('✅ Location index already exists');
    } else {
      console.log('Creating 2dsphere index for location field...');
      
      // Create 2dsphere index for location field
      const result = await usersCollection.createIndex(
        { location: '2dsphere' },
        { 
          name: 'location_2dsphere',
          background: true,
          sparse: true // Only index documents that have location field
        }
      );

      console.log('✅ Geospatial index created successfully:', result);
    }

    // Also create compound indexes for better performance
    console.log('Creating compound indexes for better query performance...');

    // Index for nearby users query
    try {
      await usersCollection.createIndex(
        { 
          location: '2dsphere',
          isActive: 1,
          profileCompletion: 1
        },
        { 
          name: 'location_active_profile',
          background: true,
          sparse: true
        }
      );
      console.log('✅ Compound index (location + isActive + profileCompletion) created');
    } catch (error) {
      if (error.code === 85) {
        console.log('ℹ️ Compound index already exists');
      } else {
        console.log('⚠️ Error creating compound index:', error.message);
      }
    }

    // Index for discovery queries
    try {
      await usersCollection.createIndex(
        { 
          isActive: 1,
          gender: 1,
          profileCompletion: 1
        },
        { 
          name: 'discovery_query_index',
          background: true
        }
      );
      console.log('✅ Discovery query index created');
    } catch (error) {
      if (error.code === 85) {
        console.log('ℹ️ Discovery query index already exists');
      } else {
        console.log('⚠️ Error creating discovery index:', error.message);
      }
    }

    // Verify the indexes
    console.log('\nVerifying indexes...');
    const finalIndexes = await usersCollection.indexes();
    console.log('Final indexes:');
    finalIndexes.forEach(idx => {
      console.log(`- ${idx.name}: ${JSON.stringify(idx.key)}`);
    });

    console.log('\n🎉 Geospatial index setup completed successfully!');
    console.log('You can now use $geoNear queries for nearby users.');

  } catch (error) {
    console.error('❌ Error creating geospatial index:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
    console.log('Disconnected from MongoDB');
    process.exit(0);
  }
}

// Run the script
createGeospatialIndex();