const express = require('express');
const authRoutes = require('./authRoutes');
const pinRoutes = require('./pinRoutes');
const walletRoutes = require('./walletRoutes');

const router = express.Router();

router.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'mini-digital-wallet-api',
    authMode: process.env.USE_STUB_AUTH === 'true' ? 'stub' : 'jwt',
  });
});

// Member 1 routes (F1 & F2)
router.use('/auth', authRoutes);
router.use('/pin', pinRoutes);

// Member 2 routes (F3: Add money, F4: Statement & filters)
router.use('/wallet', walletRoutes);

module.exports = router;
