// Coupon request feature — end-to-end API tests against the local server.
// Run: node coupon-request-test.js   (server must be up on PORT from .env)
const User = require('./models/User');
const Coupon = require('./models/Coupon');
const Package = require('./models/Package');
const CouponRequest = require('./models/CouponRequest');
const mongoose = require('mongoose');
require('dotenv').config();

const BASE = 'http://localhost:4200';
const STAMP = Date.now().toString(36);

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra = '') {
    if (cond) { pass++; console.log(`  PASS  ${name}`); }
    else { fail++; failures.push(name); console.log(`  FAIL  ${name}${extra ? ' :: ' + extra : ''}`); }
}

async function req(path, { method = 'GET', token, body } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${BASE}${path}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { status: res.status, data };
}

const created = { users: [], requests: [], coupons: [], packages: [] };

async function main() {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('\n=== Coupon request E2E tests ===\n');

    // Sweep leftovers from aborted runs (test emails only)
    const staleVendorIds = (await User.find({ email: /^creq-.*@example\.com$/ }).select('_id')).map(u => u._id);
    const staleReqs = await CouponRequest.deleteMany({
        $or: [{ vendorId: { $in: staleVendorIds } }, { note: /For my Lagos group/ }]
    });
    const staleCoupons = await Coupon.deleteMany({ vendorId: { $in: staleVendorIds } });
    const staleUsers = await User.deleteMany({ _id: { $in: staleVendorIds } });
    if (staleUsers.deletedCount || staleReqs.deletedCount || staleCoupons.deletedCount) {
        console.log(`  (swept ${staleUsers.deletedCount} stale user(s), ${staleReqs.deletedCount} stale request(s), ${staleCoupons.deletedCount} stale coupon(s))`);
    }

    // ── Setup: admin login + vendor account + package ──
    let r = await req('/api/auth/login', { method: 'POST', body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } });
    check('admin login -> 200', r.status === 200, `got ${r.status}`);
    const adminToken = r.data?.token;
    if (!adminToken) throw new Error('no admin token');

    const vendorEmail = `creq-vendor-${STAMP}@example.com`;
    r = await req('/api/auth/register', { method: 'POST', body: { fullName: 'Coupon Req Vendor', username: `crq${STAMP}`, email: vendorEmail, password: 'TestPass123!' } });
    check('register vendor-to-be -> 201', r.status === 201, `got ${r.status} ${JSON.stringify(r.data)}`);
    r = await req('/api/vendors/apply', { method: 'POST', body: { fullName: 'Coupon Req Vendor', email: vendorEmail } });
    const appId = r.data?.id;
    r = await req(`/api/vendors/applications/${appId}/approve`, { method: 'PUT', token: adminToken });
    check('approve vendor application -> 200', r.status === 200, `got ${r.status}`);

    r = await req('/api/auth/login', { method: 'POST', body: { email: vendorEmail, password: 'TestPass123!' } });
    check('vendor login -> 200', r.status === 200, `got ${r.status}`);
    const vendorToken = r.data?.token;
    if (!vendorToken) throw new Error('no vendor token');

    const pkg = await Package.create({ name: `CRQ PKG ${STAMP}`, price: 150000, roiPercent: 20, roiDurationDays: 31, capitalLockMonths: 4 });
    created.packages.push(pkg._id);

    // ── 1. Auth gates ──
    r = await req('/api/vendors/packages');
    check('packages without token -> 401', r.status === 401, `got ${r.status}`);
    r = await req('/api/vendors/coupon-requests', { method: 'POST', body: {} });
    check('create request without token -> 401', r.status === 401, `got ${r.status}`);
    r = await req('/api/vendors/coupon-requests/mine');
    check('my-requests without token -> 401', r.status === 401, `got ${r.status}`);

    // Plain user must be blocked (vendorAuth)
    const plainEmail = `creq-plain-${STAMP}@example.com`;
    await req('/api/auth/register', { method: 'POST', body: { fullName: 'Plain', username: `cpl${STAMP}`, email: plainEmail, password: 'TestPass123!' } });
    r = await req('/api/auth/login', { method: 'POST', body: { email: plainEmail, password: 'TestPass123!' } });
    const plainToken = r.data?.token;
    r = await req('/api/vendors/coupon-requests', { method: 'POST', token: plainToken, body: { packageId: pkg._id.toString(), quantity: 1 } });
    check('plain user request -> 403', r.status === 403, `got ${r.status}`);

    // ── 2. Packages list for vendor ──
    r = await req('/api/vendors/packages', { token: vendorToken });
    check('vendor packages -> 200', r.status === 200, `got ${r.status}`);
    check('our package listed', (r.data || []).some(p => p._id === pkg._id.toString()), JSON.stringify(r.data).slice(0, 200));

    // ── 3. Validation ──
    r = await req('/api/vendors/coupon-requests', { method: 'POST', token: vendorToken, body: { quantity: 3 } });
    check('missing package -> 400', r.status === 400, `got ${r.status}`);
    r = await req('/api/vendors/coupon-requests', { method: 'POST', token: vendorToken, body: { packageId: pkg._id.toString(), quantity: 99 } });
    check('quantity 99 -> 400', r.status === 400, `got ${r.status}`);
    r = await req('/api/vendors/coupon-requests', { method: 'POST', token: vendorToken, body: { packageId: 'nonexistent', quantity: 3 } });
    check('bad package id -> 404', r.status === 404, `got ${r.status}`);

    // ── 4. Create a real request ──
    r = await req('/api/vendors/coupon-requests', { method: 'POST', token: vendorToken, body: { packageId: pkg._id.toString(), quantity: 3, note: 'For my Lagos group' } });
    check('valid request -> 201', r.status === 201, `got ${r.status} ${JSON.stringify(r.data)}`);
    const reqId = r.data?.request?._id;
    if (reqId) created.requests.push(reqId);

    r = await req('/api/vendors/coupon-requests', { method: 'POST', token: vendorToken, body: { packageId: pkg._id.toString(), quantity: 2 } });
    check('second pending request -> 409', r.status === 409, `got ${r.status}`);

    // ── 5. Vendor sees their request ──
    r = await req('/api/vendors/coupon-requests/mine', { token: vendorToken });
    check('my-requests -> 200', r.status === 200, `got ${r.status}`);
    const mine = (r.data || []).find(x => x.id === reqId);
    check('request listed', Boolean(mine));
    check('request shows package name', mine?.package === pkg.name, `got ${mine?.package}`);
    check('request status pending', mine?.status === 'pending');
    check('request note stored', mine?.note === 'For my Lagos group');
    check('no codes yet', Array.isArray(mine?.codes) && mine.codes.length === 0);

    // ── 6. Admin gates ──
    r = await req('/api/vendors/coupon-requests');
    check('admin list without token -> 401', r.status === 401, `got ${r.status}`);
    r = await req('/api/vendors/coupon-requests', { token: vendorToken });
    check('vendor hitting admin list -> 403', r.status === 403, `got ${r.status}`);
    r = await req(`/api/vendors/coupon-requests/${reqId}/approve`, { method: 'PUT', token: vendorToken });
    check('vendor cannot approve -> 403', r.status === 403, `got ${r.status}`);

    r = await req('/api/vendors/coupon-requests?status=pending', { token: adminToken });
    check('admin pending list -> 200', r.status === 200, `got ${r.status}`);
    check('our request in admin list', (r.data || []).some(x => x._id === reqId));

    // ── 7. Approve: codes generated + assigned ──
    const vendorUser = await User.findOne({ email: vendorEmail });
    const assignedBefore = vendorUser.vendorDetails ? (vendorUser.vendorDetails.assignedCoupons || 0) : 0;

    r = await req(`/api/vendors/coupon-requests/${reqId}/approve`, { method: 'PUT', token: adminToken });
    check('approve request -> 200', r.status === 200, `got ${r.status} ${JSON.stringify(r.data)}`);
    check('3 codes returned', r.data?.codes?.length === 3, JSON.stringify(r.data?.codes));
    check('codes have FP- prefix', (r.data?.codes || []).every(c => /^FP-[A-Z0-9]{6}$/.test(c)), JSON.stringify(r.data?.codes));
    check('codes unique', new Set(r.data?.codes || []).size === 3);

    // Coupons actually created + assigned to this vendor
    const coupons = await Coupon.find({ code: { $in: r.data?.codes || [] } });
    check('coupons persisted', coupons.length === 3, `got ${coupons.length}`);
    check('coupons carry vendorId', coupons.every(c => String(c.vendorId) === String(vendorUser._id)));
    check('coupons carry packageId', coupons.every(c => String(c.packageId) === String(pkg._id)));
    check('coupons unused', coupons.every(c => c.isUsed === false));

    const vendorAfter = await User.findOne({ email: vendorEmail });
    check('assignedCoupons incremented by 3', vendorAfter.vendorDetails?.assignedCoupons === assignedBefore + 3, `got ${vendorAfter.vendorDetails?.assignedCoupons}`);

    // Re-approve must fail
    r = await req(`/api/vendors/coupon-requests/${reqId}/approve`, { method: 'PUT', token: adminToken });
    check('re-approve -> 400', r.status === 400, `got ${r.status}`);
    const totalAfterRe = await Coupon.countDocuments({ code: { $in: r.data?.codes || coupons.map(c => c.code) } });
    check('no duplicate coupons on re-approve', totalAfterRe === 3, `got ${totalAfterRe}`);

    // Vendor sees the codes
    r = await req('/api/vendors/coupon-requests/mine', { token: vendorToken });
    const approved = (r.data || []).find(x => x.id === reqId);
    check('vendor sees approved status', approved?.status === 'approved');
    check('vendor sees 3 codes', approved?.codes?.length === 3, JSON.stringify(approved?.codes));

    // ── 8. Reject path (new request) ──
    r = await req('/api/vendors/coupon-requests', { method: 'POST', token: vendorToken, body: { packageId: pkg._id.toString(), quantity: 5 } });
    const req2 = r.data?.request?._id;
    check('second request after approval -> 201', r.status === 201, `got ${r.status}`);
    if (req2) created.requests.push(req2);

    r = await req(`/api/vendors/coupon-requests/${req2}/reject`, { method: 'PUT', token: adminToken, body: { reason: 'Not enough stock this week' } });
    check('reject request -> 200', r.status === 200, `got ${r.status}`);

    const rejected = await CouponRequest.findById(req2);
    check('status rejected', rejected?.status === 'rejected');
    check('rejection reason stored', rejected?.adminNote === 'Not enough stock this week');
    check('no codes on rejection', rejected?.codes.length === 0);

    r = await req('/api/vendors/coupon-requests/mine', { token: vendorToken });
    const rej = (r.data || []).find(x => x.id === req2);
    check('vendor sees rejection + reason', rej?.status === 'rejected' && rej?.adminNote === 'Not enough stock this week');

    // ── Cleanup ──
    const strayUsers = await User.find({ email: /^creq-.*@example\.com$/ });
    strayUsers.forEach(u => created.users.push(u._id));
    for (const code of coupons.map(c => c.code)) await Coupon.deleteOne({ code });
    for (const id of created.requests) await CouponRequest.findByIdAndDelete(id);
    for (const id of created.packages) await Package.findByIdAndDelete(id);
    for (const id of created.users) await User.findByIdAndDelete(id);
    console.log('  (test data cleaned up)');

    console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
    if (fail) {
        console.log('Failures:');
        failures.forEach(f => console.log('  - ' + f));
        process.exitCode = 1;
    }
    await mongoose.disconnect();
}

main().catch(async (err) => {
    console.error('Fatal:', err);
    try {
        // Any coupons created against this run's test packages
        await Coupon.deleteMany({ packageId: { $in: created.packages } });
        for (const id of created.requests) await CouponRequest.findByIdAndDelete(id);
        for (const id of created.packages) await Package.findByIdAndDelete(id);
        for (const id of created.users) await User.findByIdAndDelete(id);
        // Sweep by email pattern too (register doesn't return ids)
        const stray = await User.find({ email: /^creq-.*@example\.com$/ });
        for (const u of stray) {
            await Coupon.deleteMany({ vendorId: u._id });
            await CouponRequest.deleteMany({ vendorId: u._id });
            await u.deleteOne();
        }
    } catch {}
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
