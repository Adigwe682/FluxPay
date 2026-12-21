const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const auth = require('../middleware/auth');
const adminAuth = require('../middleware/adminAuth');
const vendorAuth = require('../middleware/vendorAuth');
const {
    applyAsVendor,
    getApplications,
    approveApplication,
    rejectApplication,
    getVendorDashboard,
    getVendorPackages,
    requestCoupons,
    getMyCouponRequests,
    getCouponRequests,
    approveCouponRequest,
    rejectCouponRequest
} = require('../controllers/vendorController');

// Applications: 5 per hour per IP (spam/stuffing protection).
// Skipped only when NODE_ENV=test so the automated suite isn't throttled —
// production and Render never set NODE_ENV=test.
const applyLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    message: { message: 'Too many applications from this IP. Please try again later.' },
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test'
});

// Coupon requests: 10 per hour per IP (spam protection; skipped in test mode)
const couponReqLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: { message: 'Too many requests. Please try again later.' },
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test'
});

// ── PUBLIC ──
router.post('/apply', applyLimiter, applyAsVendor);

// ── ADMIN ──
router.get('/applications', auth, adminAuth, getApplications);
router.put('/applications/:id/approve', auth, adminAuth, approveApplication);
router.put('/applications/:id/reject', auth, adminAuth, rejectApplication);

// ── ADMIN — coupon requests ──
router.get('/coupon-requests', auth, adminAuth, getCouponRequests);
router.put('/coupon-requests/:id/approve', auth, adminAuth, approveCouponRequest);
router.put('/coupon-requests/:id/reject', auth, adminAuth, rejectCouponRequest);

// ── VENDOR ──
router.get('/me', auth, vendorAuth, getVendorDashboard);
router.get('/packages', auth, vendorAuth, getVendorPackages);
router.post('/coupon-requests', auth, vendorAuth, couponReqLimiter, requestCoupons);
router.get('/coupon-requests/mine', auth, vendorAuth, getMyCouponRequests);

module.exports = router;
