const bcrypt = require('bcryptjs');

const PIN_REGEX = /^\d{4}$/;
const MAX_PIN_ATTEMPTS = 3;
const PIN_BLOCK_DURATION_MS = 30 * 1000;

function isValidPinFormat(pin) {
  return typeof pin === 'string' && PIN_REGEX.test(pin);
}

/**
 * Verify a user's 4-digit Transaction PIN with 3-strike 30-second lockout (F2).
 * Reusable by both Member 1's PIN endpoints and Member 3's Send Money endpoint (F5).
 *
 * @param {import('mongoose').Document} user Mongoose User document
 * @param {string} rawPin 4-digit PIN string
 * @param {Date} [now] Optional timestamp for deterministic testing
 */
async function verifyUserPin(user, rawPin, now = new Date()) {
  if (!user) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      error: 'Authentication required.',
      pinStatus: null,
    };
  }

  if (!user.pin_hash) {
    return {
      ok: false,
      status: 400,
      code: 'PIN_NOT_SET',
      error: 'Transaction PIN is not set. Please set a 4-digit PIN first.',
      pinStatus: user.getPinStatus(now),
    };
  }

  const currentStatus = user.getPinStatus(now);
  if (currentStatus.isBlocked) {
    return {
      ok: false,
      status: 429,
      code: 'PIN_BLOCKED',
      error: `Sending money is blocked for ${currentStatus.retryAfterSeconds} second(s) due to 3 wrong PIN entries.`,
      pinStatus: currentStatus,
    };
  }

  if (!isValidPinFormat(rawPin)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PIN_FORMAT',
      error: 'PIN must be exactly 4 numeric digits.',
      pinStatus: currentStatus,
    };
  }

  const isMatch = await bcrypt.compare(rawPin, user.pin_hash);
  if (isMatch) {
    user.pin_failed_attempts = 0;
    user.pin_blocked_until = null;
    await user.save();

    return {
      ok: true,
      status: 200,
      code: 'PIN_VERIFIED',
      pinStatus: user.getPinStatus(now),
    };
  }

  user.pin_failed_attempts = (user.pin_failed_attempts || 0) + 1;
  if (user.pin_failed_attempts >= MAX_PIN_ATTEMPTS) {
    user.pin_blocked_until = new Date(now.getTime() + PIN_BLOCK_DURATION_MS);
    await user.save();

    return {
      ok: false,
      status: 429,
      code: 'PIN_BLOCKED',
      error: 'Too many wrong PIN entries. Sending money is blocked for 30 seconds.',
      pinStatus: user.getPinStatus(now),
    };
  }

  user.pin_blocked_until = null;
  await user.save();

  const remaining = MAX_PIN_ATTEMPTS - user.pin_failed_attempts;
  return {
    ok: false,
    status: 401,
    code: 'WRONG_PIN',
    error: `Incorrect PIN. ${remaining} attempt(s) remaining before sending money is blocked for 30 seconds.`,
    pinStatus: user.getPinStatus(now),
  };
}

/**
 * Express middleware that enforces PIN verification on money-sending endpoints (F5).
 * Expects `req.user` (from `requireAuth`) and `req.body.pin`.
 */
async function requireTransactionPin(req, res, next) {
  try {
    const result = await verifyUserPin(req.user, req.body?.pin);
    if (!result.ok) {
      return res.status(result.status).json({
        error: result.error,
        code: result.code,
        pinStatus: result.pinStatus,
      });
    }
    req.pinStatus = result.pinStatus;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  PIN_REGEX,
  MAX_PIN_ATTEMPTS,
  PIN_BLOCK_DURATION_MS,
  isValidPinFormat,
  verifyUserPin,
  requireTransactionPin,
};
