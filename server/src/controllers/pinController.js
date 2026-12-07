const bcrypt = require('bcryptjs');
const { isValidPinFormat, verifyUserPin } = require('../middleware/pinMiddleware');

/**
 * F2: Get current user's Transaction PIN setup & lockout status.
 */
async function getPinStatus(req, res) {
  return res.status(200).json({
    pinStatus: req.user.getPinStatus(),
  });
}

/**
 * F2: Set initial 4-digit Transaction PIN (stored hashed).
 */
async function setPin(req, res, next) {
  try {
    const { pin } = req.body || {};

    if (req.user.pin_hash) {
      return res.status(400).json({
        error: 'Transaction PIN is already set. Use Change PIN instead.',
        code: 'PIN_ALREADY_SET',
      });
    }

    if (!isValidPinFormat(pin)) {
      return res.status(400).json({
        error: 'Transaction PIN must be exactly 4 numeric digits.',
        code: 'INVALID_PIN_FORMAT',
      });
    }

    req.user.pin_hash = await bcrypt.hash(pin, 10);
    req.user.pin_failed_attempts = 0;
    req.user.pin_blocked_until = null;
    await req.user.save();

    return res.status(201).json({
      message: 'Transaction PIN set successfully.',
      pinStatus: req.user.getPinStatus(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * F2: Change 4-digit Transaction PIN (requires old PIN; stored hashed).
 */
async function changePin(req, res, next) {
  try {
    const { oldPin, newPin } = req.body || {};

    if (!req.user.pin_hash) {
      return res.status(400).json({
        error: 'Transaction PIN is not set yet. Set a PIN first.',
        code: 'PIN_NOT_SET',
      });
    }

    if (!isValidPinFormat(newPin)) {
      return res.status(400).json({
        error: 'New PIN must be exactly 4 numeric digits.',
        code: 'INVALID_PIN_FORMAT',
      });
    }

    const oldPinCheck = await verifyUserPin(req.user, oldPin);
    if (!oldPinCheck.ok) {
      const errorMessage =
        oldPinCheck.code === 'WRONG_PIN'
          ? oldPinCheck.error.replace('Incorrect PIN.', 'Incorrect old PIN.')
          : oldPinCheck.error;

      return res.status(oldPinCheck.status).json({
        error: errorMessage,
        code: oldPinCheck.code,
        pinStatus: oldPinCheck.pinStatus,
      });
    }

    req.user.pin_hash = await bcrypt.hash(newPin, 10);
    req.user.pin_failed_attempts = 0;
    req.user.pin_blocked_until = null;
    await req.user.save();

    return res.status(200).json({
      message: 'Transaction PIN changed successfully.',
      pinStatus: req.user.getPinStatus(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * F2: Verify Transaction PIN & track 3-wrong-attempts -> 30-second send-money block.
 */
async function verifyPin(req, res, next) {
  try {
    const { pin } = req.body || {};
    const result = await verifyUserPin(req.user, pin);

    if (!result.ok) {
      return res.status(result.status).json({
        verified: false,
        error: result.error,
        code: result.code,
        pinStatus: result.pinStatus,
      });
    }

    return res.status(200).json({
      verified: true,
      message: 'PIN verified successfully. Failed-attempt counter reset.',
      code: result.code,
      pinStatus: result.pinStatus,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getPinStatus,
  setPin,
  changePin,
  verifyPin,
};
