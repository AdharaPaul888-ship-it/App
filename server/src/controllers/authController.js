const bcrypt = require('bcryptjs');
const { User } = require('../models');
const { signAuthToken } = require('../middleware/authMiddleware');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

/**
 * F1: Register a new user with name, unique email, and password (min 8 chars, hashed).
 * New users always start with balance = 0.
 */
async function register(req, res, next) {
  try {
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = req.body?.password;

    if (!rawName) {
      return res.status(400).json({ error: 'Name is required.' });
    }

    if (!rawEmail || !EMAIL_REGEX.test(rawEmail)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }

    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
      });
    }

    const existingUser = await User.findOne({ email: rawEmail });
    if (existingUser) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await User.create({
      name: rawName,
      email: rawEmail,
      password_hash: passwordHash,
      balance: 0, // F1 requirement: new users start with balance 0
    });

    const { token, expiresAt } = signAuthToken(user);

    return res.status(201).json({
      message: 'Registration successful.',
      token,
      expiresAt,
      user: user.toSafeObject(),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    return next(err);
  }
}

/**
 * F1: Log in with email and password, returning a JWT expiring after 10 minutes.
 */
async function login(req, res, next) {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = req.body?.password;

    if (!rawEmail || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = await User.findOne({ email: rawEmail });
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const { token, expiresAt } = signAuthToken(user);

    return res.status(200).json({
      message: 'Login successful.',
      token,
      expiresAt,
      user: user.toSafeObject(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * F1: Get currently authenticated user and session info.
 */
async function getMe(req, res) {
  return res.status(200).json({
    user: req.user.toSafeObject(),
    authMode: req.authMode,
    expiresAt: req.tokenPayload?.exp ? req.tokenPayload.exp * 1000 : null,
  });
}

module.exports = {
  register,
  login,
  getMe,
  MIN_PASSWORD_LENGTH,
};
