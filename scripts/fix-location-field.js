const mongoose = require('mongoose');
require('dotenv').config({ path: '../.env' });

// Connect to MongoDB
mongoose.connect(process.env.MONGODB_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
});

const User = require('../src/models/User');

async function fixLocationFields() {
  try {
    console.log('Starting location field fix...');
    
    // Find users with invalid location data (empty coordinates or missing coordinates)
    const usersWithInvalidLocation = await User.find({
      $or: [
        { 'location.coordinates': { $exists: true, $size: 0 } }, // Empty coordinates array
        { 'location.coordinates': { $exists: false } }, // Missing coordinates
        { 'location.type': { $exists: true }, 'location.coordinates': { $exists: false } }, // Has type but no coordinates
      ]
    });
    
    console.log(`Found ${usersWithInvalidLocation.length} users with invalid location data`);
    
    // Remove location field from users with invalid data
    const result = await User.updateMany(
      {
        $or: [
          { 'location.coordinates': { $exists: true, $size: 0 } },
          { 'location.coordinates': { $exists: false } },
          { 'location.type': { $exists: true }, 'location.coordinates': { $exists: false } },
        ]
      },
      {
        $unset: { location: 1 }
      }
    );
    
    console.log(`Updated ${result.modifiedCount} users - removed invalid location fields`);
    
    // Verify the fix
    const remainingInvalidUsers = await User.find({
      $or: [
        { 'location.coordinates': { $exists: true, $size: 0 } },
        { 'location.coordinates': { $exists: false }, 'location.type': { $exists: true } },
      ]
    });
    
    console.log(`Remaining users with invalid location: ${remainingInvalidUsers.length}`);
    
    if (remainingInvalidUsers.length === 0) {
      console.log('✅ Location field fix completed successfully!');
    } else {
      console.log('⚠️  Some users still have invalid location data');
    }
    
  } catch (error) {
    console.error('Error fixing location fields:', error);
  } finally {
    await mongoose.connection.close();
    console.log('Database connection closed');
  }
}

// Run the fix
fixLocationFields();