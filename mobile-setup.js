// Temp setup for the mobile-friendliness check: creates tokens for
// admin / user / vendor (with a populated downline) and prints JSON.
// Run: node mobile-setup.js   (server must be running on :4200)
require('dotenv').config();
const mongoose = require('mongoose');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('./models/User');
const Coupon = require('./models/Coupon');
const Package = require('./models/Package');
const UserPackage = require('./models/UserPackage');
const VendorApplication = require('./models/VendorApplication');
const CouponRequest = require('./models/CouponRequest');

const BASE = 'http://localhost:4200';
const STAMP = Date.now().toString(36);
const PW = 'TestPass123!';

async function req(path, { method = 'GET', token, body } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${BASE}${path}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { status: res.status, data };
}

async function login(email) {
    const r = await req('/api/auth/login', { method: 'POST', body: { email, password: PW } });
    if (!r.data || !r.data.token) throw new Error(`login failed for ${email}: ` + JSON.stringify(r.data));
    return r.data;
}

async function register(fullName, username, email) {
    await req('/api/auth/register', { method: 'POST', body: { fullName, username, email, password: PW } });
}

(async () => {
    await mongoose.connect(process.env.MONGO_URI);

    // 1. Admin token
    const admin = await req('/api/auth/login', { method: 'POST', body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } });
    if (!admin.data || !admin.data.token) throw new Error('admin login failed: ' + JSON.stringify(admin.data));
    const adminToken = admin.data.token;

    // 2. Fresh user for the dashboard (has a package so tables have data)
    const userEmail = `mobile-user-${STAMP}@example.com`;
    await register('Mobile Test User', `mob${STAMP}`, userEmail);
    const userData = await login(userEmail);
    const userId = userData.user.id;

    const pkg = await Package.findOne({});
    if (!pkg) throw new Error('no packages in DB');

    const userCoupon = await Coupon.create({
        code: `FP-MOB${STAMP.toUpperCase().slice(0, 6)}`.replace(/[^A-Z0-9-]/g, 'X'),
        packageId: pkg._id,
        vendorId: userId, // arbitrary owner; keeps this coupon out of the vendor's downline
        usedBy: userId,
        usedAt: new Date()
    });
    await UserPackage.create({
        userId, packageId: pkg._id, couponId: userCoupon._id,
        capitalAmount: pkg.price, roiPercent: pkg.roiPercent || 5,
        dailyEarning: Math.round((pkg.price * (pkg.roiPercent || 5)) / 100 / 31),
        activationDate: new Date(Date.now() - 5 * 86400000),
        daysCompleted: 5,
        roiAccrued: 1200,
        capitalUnlockDate: new Date(Date.now() + 115 * 86400000),
        status: 'active'
    });

    // 3. Vendor: register a normal user, apply, approve -> upgraded to vendor
    //    (approve keeps the existing password when the email already exists)
    const vendorEmail = `mobile-vendor-${STAMP}@example.com`;
    await register('Mobile Vendor', `mvend${STAMP}`, vendorEmail);
    const apply = await req('/api/vendors/apply', {
        method: 'POST',
        body: { fullName: 'Mobile Vendor', email: vendorEmail, whatsappNumber: '08030000000', reason: 'Mobile audit sample' }
    });
    if (apply.status !== 201) throw new Error('apply failed: ' + apply.status + ' ' + JSON.stringify(apply.data));
    const approval = await req(`/api/vendors/applications/${apply.data.id}/approve`, { method: 'PUT', token: adminToken });
    if (approval.status !== 200 && approval.status !== 201) throw new Error('approve failed: ' + approval.status + ' ' + JSON.stringify(approval.data));

    const vendorData = await login(vendorEmail);
    const vendorId = vendorData.user.id;

    // 4. Downline: users who redeemed this vendor's coupons (worst case: wide table)
    const names = ['Ada Obi', 'Chinedu Eze', 'Blessing Ade', 'Tunde Bakare', 'Ngozi Umeh', 'Samuel Okafor'];
    for (let i = 0; i < names.length; i++) {
        const email = `downline-${STAMP}-${i}@example.com`;
        await register(names[i], `dl${STAMP}${i}`, email);
        const d = await login(email);
        const c = await Coupon.create({
            code: `FP-DL${STAMP.toUpperCase().slice(0, 4)}${i}`,
            packageId: pkg._id,
            vendorId,
            usedBy: d.user.id,
            usedAt: new Date(Date.now() - i * 86400000 * 3)
        });
        await UserPackage.create({
            userId: d.user.id, packageId: pkg._id, couponId: c._id,
            capitalAmount: pkg.price, roiPercent: pkg.roiPercent || 5,
            dailyEarning: Math.round((pkg.price * (pkg.roiPercent || 5)) / 100 / 31),
            activationDate: new Date(Date.now() - (i + 1) * 86400000 * 3),
            daysCompleted: (i + 1) * 3,
            roiAccrued: 500 * (i + 1),
            capitalUnlockDate: new Date(Date.now() + (120 - i * 9) * 86400000),
            status: i === 3 ? 'completed' : 'active'
        });
    }

    // 5. Pending coupon request so the admin section has a row
    await CouponRequest.create({ vendorId, packageId: pkg._id, quantity: 3, note: 'Mobile audit sample', status: 'pending' });

    console.log(JSON.stringify({ adminToken, userToken: userData.token, vendorToken: vendorData.token, vendorEmail, userEmail }, null, 2));
    await mongoose.disconnect();
})().catch(e => { console.error('SETUP ERROR:', e.message); process.exit(1); });
