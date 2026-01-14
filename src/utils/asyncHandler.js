/**
 * Async error handler wrapper for Express middleware and routes
 * Prevents unhandled promise rejections that could cause header issues
 */

/**
 * Wraps async middleware/route handlers to catch errors
 * @param {Function} fn - Async function to wrap
 * @returns {Function} Express middleware function
 */
const asyncHandler = (fn) => {
  return (req, res, next) => {
    // Ensure the function returns a promise and catch any errors
    Promise.resolve(fn(req, res, next)).catch((error) => {
      // Log the error for debugging
      console.error('Async handler error:', error);
      
      // Only send error response if headers haven't been sent
      if (!res.headersSent) {
        return res.status(500).json({
          success: false,
          message: 'Internal server error',
          requestId: req.id,
          timestamp: new Date().toISOString(),
        });
      }
      
      // If headers were already sent, just log and continue
      console.error('Headers already sent, cannot send error response');
    });
  };
};

/**
 * Wraps async middleware specifically (doesn't send response, just calls next with error)
 * @param {Function} fn - Async middleware function to wrap
 * @returns {Function} Express middleware function
 */
const asyncMiddleware = (fn) => {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

module.exports = {
  asyncHandler,
  asyncMiddleware,
};