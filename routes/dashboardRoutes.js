const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const auth = require('../middleware/auth');
const {
    getDashboardData,
    activatePackage,
    completeTask,
    withdrawProfit,
    withdrawCapital,
    getProfile,
    updateBankDetails,
    getWithdrawalHistory
} = require('../controllers/dashboardController');

const User = require('../models/User');

// ── RATE LIMITERS ──
// Login: 10 attempts per 15 minutes (brute force protection)
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { message: 'Too many login attempts. Please try again in 15 minutes.' },
    standardHeaders: true,
    legacyHeaders: false
});

// Package activation: 5 attempts per hour (coupon brute force protection)
const activateLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    message: { message: 'Too many activation attempts. Please wait an hour before trying again.' },
    standardHeaders: true,
    legacyHeaders: false
});

// Withdrawals: 10 per hour per IP (prevent spam)
const withdrawLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: { message: 'Too many withdrawal requests. Please slow down.' },
    standardHeaders: true,
    legacyHeaders: false
});

// Task completion: 20 per hour per IP (extra buffer for multiple packages)
const taskLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 20,
    message: { message: 'Too many task completion attempts. Please slow down.' },
    standardHeaders: true,
    legacyHeaders: false
});

// ── DASHBOARD DATA ──
router.get('/', auth, getDashboardData);

// ── PACKAGE ACTIVATION ──
router.post('/activate', auth, activateLimiter, activatePackage);

// ── TASK COMPLETION ──
router.post('/complete-task', auth, taskLimiter, completeTask);

// ── WITHDRAWALS ──
router.post('/withdraw-profit', auth, withdrawLimiter, withdrawProfit);
router.post('/withdraw-capital', auth, withdrawLimiter, withdrawCapital);
router.get('/withdrawals', auth, getWithdrawalHistory);

// ── PROFILE ──
router.get('/profile', auth, getProfile);
router.post('/update-bank', auth, updateBankDetails);

// ── VENDORS ──
router.get('/vendors', auth, async (req, res) => {
    try {
        const vendors = await User.find({ role: 'vendor' })
            .select('username whatsappNumber vendorDetails')
            .sort({ createdAt: -1 });
        res.json(vendors);
    } catch (err) {
        console.error('Load Vendors Error:', err);
        res.status(500).json({ message: 'Error loading vendors' });
    }
});

// NOTE: Test-unlock route permanently removed for production security.

module.exports = router;