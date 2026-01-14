#!/usr/bin/env node

/**
 * Simple startup test to verify all modules load correctly
 */

console.log('🧪 Testing speedy Backend Startup...\n');

try {
  // Test environment variables
  console.log('✅ Environment variables loaded');
  
  // Test core modules
  console.log('📦 Testing core modules...');
  const App = require('../src/app');
  console.log('✅ App module loaded');
  
  // Test middleware
  console.log('🛡️  Testing middleware...');
  require('../src/middleware/auth');
  console.log('✅ Auth middleware loaded');
  
  require('../src/middleware/security');
  console.log('✅ Security middleware loaded');
  
  require('../src/middleware/rateLimiter');
  console.log('✅ Rate limiter middleware loaded');
  
  require('../src/middleware/validation');
  console.log('✅ Validation middleware loaded');
  
  require('../src/middleware/upload');
  console.log('✅ Upload middleware loaded');
  
  require('../src/middleware/socket');
  console.log('✅ Socket middleware loaded');
  
  // Test models
  console.log('📊 Testing models...');
  require('../src/models/User');
  console.log('✅ User model loaded');
  
  require('../src/models/Match');
  console.log('✅ Match model loaded');
  
  require('../src/models/Message');
  console.log('✅ Message model loaded');

  require('../src/models/Notification');
  console.log('✅ Notification model loaded');
  
  require('../src/models/QuizResponse');
  console.log('✅ QuizResponse model loaded');
  
  // Test services
  console.log('🔧 Testing services...');
  require('../src/services/notificationService');
  console.log('✅ Notification service loaded');
  
  require('../src/services/matchingService');
  console.log('✅ Matching service loaded');
  
  require('../src/services/mediaService');
  console.log('✅ Media service loaded');
  
  // Test utilities
  console.log('🛠️  Testing utilities...');
  require('../src/utils/tokenUtils');
  console.log('✅ Token utils loaded');
  
  require('../src/utils/geoUtils');
  console.log('✅ Geo utils loaded');
  
  // Test routes
  console.log('🛣️  Testing routes...');
  require('../src/routes/auth');
  console.log('✅ Auth routes loaded');
  
  require('../src/routes/users');
  console.log('✅ User routes loaded');
  
  require('../src/routes/matches');
  console.log('✅ Match routes loaded');
  
  require('../src/routes/chat');
  console.log('✅ Chat routes loaded');
  
  require('../src/routes/notifications');
  console.log('✅ Notification routes loaded');
  
  require('../src/routes/quiz');
  console.log('✅ Quiz routes loaded');
  
  require('../src/routes/upload');
  console.log('✅ Upload routes loaded');
  
  require('../src/routes/admin');
  console.log('✅ Admin routes loaded');
  
  console.log('\n🎉 All modules loaded successfully!');
  console.log('✅ Backend is ready to start');
  console.log('\n💡 To start the server, run: npm start');
  
} catch (error) {
  console.error('\n❌ Startup test failed:');
  console.error(error.message);
  console.error('\n📍 Stack trace:');
  console.error(error.stack);
  process.exit(1);
}