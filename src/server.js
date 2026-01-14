const App = require('./app');
const { resetAllRateLimits } = require('./middleware/rateLimiter');

// Create and initialize the application
const app = new App();

// Initialize and start the server
async function startServer() {
  try {
    await app.initialize();
    
    // // Reset all rate limits on server start
    // await resetAllRateLimits();
    
    app.start();
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Start the server
startServer();