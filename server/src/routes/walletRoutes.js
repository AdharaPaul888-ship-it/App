const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const { getWalletSummary, addMoney, getStatement } = require('../controllers/walletController');

const router = express.Router();

// All Member 2 wallet routes use Member 1's requireAuth middleware (JWT or stub mode)
router.use(requireAuth);

router.get('/summary', getWalletSummary);
router.post('/add-money', addMoney);
router.get('/statement', getStatement);

module.exports = router;
