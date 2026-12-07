const jwt = require('jsonwebtoken');
const { User } = require('../models');
const stubAuth = require('./stubAuth');

const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '10m';

function getJwtSecret() {
  return process.env.JWT_SECRET || 'mini-digital-wallet-dev-secret-change-me';
}

/**
 * Issue a signed JWT expiring in 10 minutes (F1 requirement).
 */
function signAuthToken(user) {
  const expiresIn = process.env.JWT_EXPIRES_IN || JWT_EXPIRES_IN;
  const token = jwt.sign(
    {
      userId: user._id.toString(),
      email: user.email,
    },
    getJwtSecret(),
    { expiresIn }
  );
  const decoded = jwt.decode(token);
  const expiresAt = decoded?.exp ? decoded.exp * 1000 : Date.now() + 10 * 60 * 1000;
  return { token, expiresAt };
}

/**
 * Single-place authentication middleware for the entire project.
 *
 * - Default (`USE_STUB_AUTH !== 'true'`): enforces real Member 1 JWT auth (10m expiry).
 * - Teammate stub mode (`USE_STUB_AUTH === 'true'`): delegates to `stubAuth`.
 */
async function requireAuth(req, res, next) {
  if (process.env.USE_STUB_AUTH === 'true') {
    return stubAuth(req, res, next);
  }

  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Authentication required. Please log in.',
        code: 'AUTH_REQUIRED',
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({
        error: 'Authentication token is missing.',
        code: 'AUTH_REQUIRED',
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, getJwtSecret());
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({
          error: 'Session expired after 10 minutes. Please log in again.',
          code: 'SESSION_EXPIRED',
        });
      }
      return res.status(401).json({
        error: 'Invalid session token. Please log in again.',
        code: 'INVALID_TOKEN',
      });
    }

    const user = await User.findById(decoded.userId);
    if (!user) {
      return res.status(401).json({
        error: 'User account no longer exists. Please log in again.',
        code: 'USER_NOT_FOUND',
      });
    }

    req.user = user;
    req.currentUser = user;
    req.tokenPayload = decoded;
    req.authMode = 'jwt';
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  requireAuth,
  signAuthToken,
  JWT_EXPIRES_IN,
};
