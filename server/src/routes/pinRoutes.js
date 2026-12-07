const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const { getPinStatus, setPin, changePin, verifyPin } = require('../controllers/pinController');

const router = express.Router();

// F2: Transaction PIN (all endpoints require authenticated user via requireAuth)
router.use(requireAuth);

router.get('/status', getPinStatus);
router.post('/set', setPin);
router.put('/change', changePin);
router.post('/verify', verifyPin);

module.exports = router;
