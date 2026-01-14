const noop = (req, res, next) => next();

const resetAllRateLimits = async () => ({ success: true, deletedCount: 0 });

const rateLimiter = () => noop;
const generalLimiter = noop;
const strictLimiter = noop;
const authLimiter = noop;
const loginLimiter = noop;
const passwordResetLimiter = noop;
const registrationLimiter = noop;
const uploadLimiter = noop;
const messageLimiter = noop;
const matchLimiter = noop;
const searchLimiter = noop;
const apiLimiter = noop;
const adminLimiter = noop;
const progressiveLimiter = () => noop;
const userActionLimiter = () => noop;
const ipLimiter = noop;

module.exports = {
  rateLimiter,
  generalLimiter,
  strictLimiter,
  authLimiter,
  loginLimiter,
  passwordResetLimiter,
  registrationLimiter,
  uploadLimiter,
  messageLimiter,
  matchLimiter,
  searchLimiter,
  apiLimiter,
  adminLimiter,
  progressiveLimiter,
  userActionLimiter,
  ipLimiter,
  resetAllRateLimits,
};