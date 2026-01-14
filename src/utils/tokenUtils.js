const jwt = require('jsonwebtoken');

/**
 * Generate access and refresh tokens for a user
 * @param {string} userId - User ID
 * @returns {Object} Object containing accessToken and refreshToken
 */
const generateTokens = (userId) => {
  const payload = {
    userId,
    type: 'access',
  };

  const accessToken = jwt.sign(
    payload,
    process.env.JWT_SECRET,
    { 
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
      issuer: 'speedy-api',
      audience: 'speedy-app'
    }
  );

  const refreshToken = jwt.sign(
    { 
      userId, 
      type: 'refresh',
      tokenVersion: Date.now() // Add version for token invalidation
    },
    process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET,
    { 
      expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
      issuer: 'speedy-api',
      audience: 'speedy-app'
    }
  );

  return {
    accessToken,
    refreshToken,
  };
};

/**
 * Verify and decode a JWT token
 * @param {string} token - JWT token to verify
 * @param {string} type - Token type ('access' or 'refresh')
 * @returns {Object} Decoded token payload
 */
const verifyToken = (token, type = 'access') => {
  const secret = type === 'refresh' 
    ? (process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET)
    : process.env.JWT_SECRET;

  try {
    const decoded = jwt.verify(token, secret, {
      issuer: 'speedy-api',
      audience: 'speedy-app'
    });

    // Verify token type matches expected type
    if (decoded.type !== type) {
      throw new Error(`Invalid token type. Expected ${type}, got ${decoded.type}`);
    }

    return decoded;
  } catch (error) {
    throw new Error(`Token verification failed: ${error.message}`);
  }
};

/**
 * Verify refresh token specifically
 * @param {string} refreshToken - Refresh token to verify
 * @returns {Object} Decoded refresh token payload
 */
const verifyRefreshToken = (refreshToken) => {
  return verifyToken(refreshToken, 'refresh');
};

/**
 * Extract token from Authorization header
 * @param {string} authHeader - Authorization header value
 * @returns {string|null} Extracted token or null
 */
const extractTokenFromHeader = (authHeader) => {
  if (!authHeader) {
    return null;
  }

  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') {
    return null;
  }

  return parts[1];
};

/**
 * Generate a verification token for email/phone verification
 * @param {string} userId - User ID
 * @param {string} type - Verification type ('email' or 'phone')
 * @param {string} value - Email or phone number to verify
 * @returns {string} Verification token
 */
const generateVerificationToken = (userId, type, value) => {
  const payload = {
    userId,
    type: 'verification',
    verificationType: type,
    value,
  };

  return jwt.sign(
    payload,
    process.env.JWT_SECRET,
    { 
      expiresIn: '24h',
      issuer: 'speedy-api',
      audience: 'speedy-app'
    }
  );
};

/**
 * Verify a verification token
 * @param {string} token - Verification token
 * @returns {Object} Decoded verification token payload
 */
const verifyVerificationToken = (token) => {
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      issuer: 'speedy-api',
      audience: 'speedy-app'
    });

    if (decoded.type !== 'verification') {
      throw new Error('Invalid verification token type');
    }

    return decoded;
  } catch (error) {
    throw new Error(`Verification token verification failed: ${error.message}`);
  }
};

/**
 * Generate a password reset token
 * @param {string} userId - User ID
 * @returns {string} Password reset token
 */
const generatePasswordResetToken = (userId) => {
  const payload = {
    userId,
    type: 'password_reset',
    timestamp: Date.now(),
  };

  return jwt.sign(
    payload,
    process.env.JWT_SECRET,
    { 
      expiresIn: '1h',
      issuer: 'speedy-api',
      audience: 'speedy-app'
    }
  );
};

/**
 * Verify a password reset token
 * @param {string} token - Password reset token
 * @returns {Object} Decoded password reset token payload
 */
const verifyPasswordResetToken = (token) => {
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      issuer: 'speedy-api',
      audience: 'speedy-app'
    });

    if (decoded.type !== 'password_reset') {
      throw new Error('Invalid password reset token type');
    }

    return decoded;
  } catch (error) {
    throw new Error(`Password reset token verification failed: ${error.message}`);
  }
};

/**
 * Check if a token is expired
 * @param {string} token - JWT token
 * @returns {boolean} True if token is expired
 */
const isTokenExpired = (token) => {
  try {
    const decoded = jwt.decode(token);
    if (!decoded || !decoded.exp) {
      return true;
    }

    const currentTime = Math.floor(Date.now() / 1000);
    return decoded.exp < currentTime;
  } catch (error) {
    return true;
  }
};

/**
 * Get token expiration time
 * @param {string} token - JWT token
 * @returns {Date|null} Expiration date or null if invalid
 */
const getTokenExpiration = (token) => {
  try {
    const decoded = jwt.decode(token);
    if (!decoded || !decoded.exp) {
      return null;
    }

    return new Date(decoded.exp * 1000);
  } catch (error) {
    return null;
  }
};

module.exports = {
  generateTokens,
  verifyToken,
  verifyRefreshToken,
  extractTokenFromHeader,
  generateVerificationToken,
  verifyVerificationToken,
  generatePasswordResetToken,
  verifyPasswordResetToken,
  isTokenExpired,
  getTokenExpiration,
};