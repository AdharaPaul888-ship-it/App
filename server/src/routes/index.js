const express = require('express');
const authRoutes = require('./authRoutes');
const pinRoutes = require('./pinRoutes');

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

// Member 2 (F3: Add money, F4: Statement & filters) and Member 3 (F5: Send money, F6: Daily limit & fee)
// can mount their routers here using `requireAuth` and `requireTransactionPin`:
// router.use('/wallet', walletRoutes);

module.exports = router;
