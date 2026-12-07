const mongoose = require('mongoose');
const { User } = require('../models');

/**
 * Shared Skeleton Stub Login Middleware.
 *
 * Used by teammates when USE_STUB_AUTH=true so Member 2 and Member 3 can develop
 * and test without waiting for login. Reads `x-user-id` or `x-user-email` header,
 * or falls back to the hard-coded default seeded user (`STUB_USER_EMAIL` or `alice@wallet.test`).
 */
async function stubAuth(req, res, next) {
  try {
    const headerUserId = req.headers['x-user-id'];
    const headerEmail = req.headers['x-user-email'];
    let user = null;

    if (headerUserId) {
      if (!mongoose.Types.ObjectId.isValid(headerUserId)) {
        return res.status(400).json({
          error: 'Invalid x-user-id header for stub auth.',
          code: 'INVALID_STUB_USER_ID',
        });
      }
      user = await User.findById(headerUserId);
    } else if (headerEmail) {
      user = await User.findOne({ email: String(headerEmail).trim().toLowerCase() });
    } else {
      const defaultEmail = (process.env.STUB_USER_EMAIL || 'alice@wallet.test').trim().toLowerCase();
      user = (await User.findOne({ email: defaultEmail })) || (await User.findOne().sort({ created_at: 1 }));
    }

    if (!user) {
      return res.status(401).json({
        error: 'Stub auth user not found. Run `npm run seed` or provide a valid x-user-id.',
        code: 'STUB_USER_NOT_FOUND',
      });
    }

    req.user = user;
    req.currentUser = user;
    req.authMode = 'stub';
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = stubAuth;
