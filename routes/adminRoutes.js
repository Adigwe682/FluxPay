const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const adminAuth = require('../middleware/adminAuth');
const adminController = require('../controllers/adminController');

// Protect all admin routes
router.use(auth, adminAuth);

// --- STATS ---
router.get('/stats', adminController.getStats);

// --- USER MANAGEMENT ---
router.get('/users', adminController.getAllUsers);
router.get('/users/search', adminController.searchUser);
router.get('/users/:id', adminController.getUserById);
router.get('/users/:id/subscriptions', adminController.getUserSubscriptions);

// --- VENDOR MANAGEMENT ---
router.get('/vendors', adminController.getVendors);
router.post('/vendors/create', adminController.createVendor);
router.put('/vendors/:id', adminController.editVendor);
router.delete('/vendors/:id', adminController.deleteVendor);

// --- PACKAGE MANAGEMENT ---
router.get('/packages', adminController.getPackages);
router.post('/packages', adminController.createPackage);
router.put('/packages/:id', adminController.editPackage);
router.delete('/packages/:id', adminController.deletePackage);

// --- COUPON MANAGEMENT ---
router.get('/coupons', adminController.getCoupons);
router.post('/coupons/generate', adminController.generateCoupon);

// --- WITHDRAWAL MANAGEMENT ---
router.get('/withdrawals', adminController.getWithdrawals);
router.put('/withdrawals/:id/approve', adminController.approveWithdrawal);
router.put('/withdrawals/:id/paid', adminController.markWithdrawalPaid);
router.put('/withdrawals/:id/reject', adminController.rejectWithdrawal);

// --- SPONSORED POSTS ---
router.get('/sponsored-posts', adminController.getSponsoredPosts);
router.post('/sponsored-posts', adminController.createSponsoredPost);
router.put('/sponsored-posts/:id/toggle', adminController.togglePostStatus);
router.delete('/sponsored-posts/:id', adminController.deletePost);

// --- ANNOUNCEMENTS ---
router.get('/announcements', adminController.getAnnouncements);
router.post('/announcements', adminController.createAnnouncement);
router.delete('/announcements/:id', adminController.deleteAnnouncement);
router.post('/send-reminders', adminAuth, adminController.sendReminderEmails);

module.exports = router;