/**
 * Retry utility for handling MongoDB parallel save errors
 */

/**
 * Retry a function with exponential backoff
 * @param {Function} fn - Function to retry
 * @param {number} maxRetries - Maximum number of retries
 * @param {number} baseDelay - Base delay in milliseconds
 * @returns {Promise} - Result of the function
 */
async function retryWithBackoff(fn, maxRetries = 3, baseDelay = 100) {
  let lastError;
  
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      
      // Don't retry if it's not a parallel save error or version error
      if (!isRetryableError(error)) {
        throw error;
      }
      
      // Don't retry on the last attempt
      if (attempt === maxRetries) {
        break;
      }
      
      // Calculate delay with exponential backoff and jitter
      const delay = baseDelay * Math.pow(2, attempt) + Math.random() * 100;
      console.log(`Retry attempt ${attempt + 1}/${maxRetries} after ${delay}ms for error: ${error.message}`);
      
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  
  throw lastError;
}

/**
 * Check if an error is retryable
 * @param {Error} error - The error to check
 * @returns {boolean} - Whether the error is retryable
 */
function isRetryableError(error) {
  const retryableErrors = [
    'ParallelSaveError',
    'VersionError',
    'WriteConflict',
    'E11000', // Duplicate key error
  ];
  
  return retryableErrors.some(errorType => 
    error.message.includes(errorType) || 
    error.name.includes(errorType) ||
    error.code === 11000
  );
}

/**
 * Retry MongoDB save operation
 * @param {Function} saveOperation - The save operation to retry
 * @param {number} maxRetries - Maximum number of retries
 * @returns {Promise} - Result of the save operation
 */
async function retrySave(saveOperation, maxRetries = 3) {
  return retryWithBackoff(saveOperation, maxRetries, 50);
}

/**
 * Retry MongoDB update operation
 * @param {Function} updateOperation - The update operation to retry
 * @param {number} maxRetries - Maximum number of retries
 * @returns {Promise} - Result of the update operation
 */
async function retryUpdate(updateOperation, maxRetries = 3) {
  return retryWithBackoff(updateOperation, maxRetries, 50);
}

module.exports = {
  retryWithBackoff,
  retrySave,
  retryUpdate,
  isRetryableError,
};