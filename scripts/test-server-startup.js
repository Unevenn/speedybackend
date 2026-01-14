#!/usr/bin/env node

/**
 * Test Server Startup
 * This script tests if the server can start without errors
 */

const mongoose = require('mongoose');

console.log('🧪 Testing server startup...\n');

// Test MongoDB connection with new options
async function testMongoConnection() {
  try {
    console.log('📡 Testing MongoDB connection...');
    
    // Use the same connection options as in app.js
    const mongoOptions = {
      maxIdleTimeMS: 30000,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    };
    
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/speedy', mongoOptions);
    console.log('✅ MongoDB connection successful');
    
    // Test User model
    const User = require('../src/models/User');
    console.log('✅ User model loaded successfully');
    
    await mongoose.disconnect();
    console.log('✅ MongoDB disconnected cleanly');
    
  } catch (error) {
    console.error('❌ MongoDB connection failed:', error.message);
    throw error;
  }
}

// Test app initialization
async function testAppInitialization() {
  try {
    console.log('\n🚀 Testing app initialization...');
    
    // Temporarily override console.log to suppress startup messages
    const originalLog = console.log;
    console.log = () => {};
    
    const app = require('../src/app');
    
    // Restore console.log
    console.log = originalLog;
    
    console.log('✅ App initialized successfully');
    
    // Test if app has the expected properties
    if (typeof app.listen === 'function') {
      console.log('✅ App is a valid Express application');
    } else {
      throw new Error('App is not a valid Express application');
    }
    
  } catch (error) {
    console.error('❌ App initialization failed:', error.message);
    throw error;
  }
}

// Main test function
async function runTests() {
  try {
    await testMongoConnection();
    await testAppInitialization();
    
    console.log('\n🎉 All tests passed! Server is ready to start.');
    console.log('💡 You can now run: npm start or npm run dev');
    
  } catch (error) {
    console.error('\n💥 Tests failed:', error.message);
    process.exit(1);
  }
}

// Run tests
runTests();