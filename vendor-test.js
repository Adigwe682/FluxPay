// Vendor feature — end-to-end API tests against the local server.
// Run: node vendor-test.js   (server must be up on PORT from .env)
const User = require('./models/User');
const Coupon = require('./models/Coupon');
const Package = require('./models/Package');
const UserPackage = require('./models/UserPackage');
const VendorApplication = require('./models/VendorApplication');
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

const created = { users: [], applications: [], coupons: [], packages: [], userPackages: [] };

async function main() {
    // The script needs its own connection — the server's is separate.
    await mongoose.connect(process.env.MONGO_URI);
    console.log('\n=== Vendor feature E2E tests ===\n');

    // Sweep leftovers from any earlier aborted run (test emails only)
    const staleApps = await VendorApplication.deleteMany({ email: /^(vendor-test|vendor-upgrade|vendor-new|vendor-reject|plain)-.*@example\.com$/ });
    const staleUsers = await User.deleteMany({ email: /^(vendor-test|vendor-upgrade|vendor-new|vendor-reject|plain)-.*@example\.com$/ });
    if (staleApps.deletedCount || staleUsers.deletedCount) {
        console.log(`  (swept ${staleApps.deletedCount} stale test application(s), ${staleUsers.deletedCount} stale test user(s))`);
    }

    // ── 1. Pages served ──
    let r = await fetch(`${BASE}/vendor`);
    check('GET /vendor -> 200', r.status === 200, `got ${r.status}`);
    const vendorHtml = await r.text();
    check('/vendor page is the dashboard', vendorHtml.includes('Vendor Dashboard'));
    check('/vendor calls /api/vendors/me', vendorHtml.includes('/api/vendors/me'));

    r = await fetch(`${BASE}/vendor-register`);
    check('GET /vendor-register -> 200', r.status === 200, `got ${r.status}`);
    check('apply page posts /api/vendors/apply', (await r.text()).includes('/api/vendors/apply'));

    // ── 2. Public application validation ──
    r = await req('/api/vendors/apply', { method: 'POST', body: { fullName: 'Test Person', email: 'not-an-email' } });
    check('bad email -> 400', r.status === 400, `got ${r.status}`);

    const testEmail = `vendor-test-${STAMP}@example.com`;
    r = await req('/api/vendors/apply', { method: 'POST', body: { fullName: 'Vendor Test Person', email: testEmail, whatsappNumber: '+2348000000000', reason: 'Testing the vendor flow' } });
    check('valid application -> 201', r.status === 201, `got ${r.status} ${JSON.stringify(r.data)}`);
    const appId = r.data?.id;
    if (appId) created.applications.push(appId);

    r = await req('/api/vendors/apply', { method: 'POST', body: { fullName: 'Vendor Test Person', email: testEmail } });
    check('duplicate pending application -> 409', r.status === 409, `got ${r.status}`);

    // ── 3. Admin auth gate ──
    r = await req('/api/vendors/applications');
    check('applications without token -> 401', r.status === 401, `got ${r.status}`);

    const adminEmail = process.env.ADMIN_EMAIL;
    const adminPassword = process.env.ADMIN_PASSWORD;
    r = await req('/api/auth/login', { method: 'POST', body: { email: adminEmail, password: adminPassword } });
    check('admin login -> 200', r.status === 200, `got ${r.status}`);
    const adminToken = r.data?.token;
    if (!adminToken) throw new Error('no admin token — cannot continue');

    r = await req('/api/vendors/applications?status=pending', { token: adminToken });
    check('admin sees pending applications -> 200', r.status === 200, `got ${r.status}`);
    check('our application is listed', (r.data || []).some(a => a._id === appId));
    check('application carries the reason', (r.data || []).find(a => a._id === appId)?.reason === 'Testing the vendor flow');

    // ── 4. Approve path A: existing user gets upgraded ──
    const upEmail = `vendor-upgrade-${STAMP}@example.com`;
    r = await req('/api/auth/register', { method: 'POST', body: { fullName: 'Upgrade Tester', username: `upg${STAMP}`, email: upEmail, password: 'TestPass123!' } });
    check('register normal user -> 201', r.status === 201, `got ${r.status} ${JSON.stringify(r.data)}`);
    if (r.data?.user?.id) created.users.push(r.data.user.id);

    r = await req('/api/vendors/apply', { method: 'POST', body: { fullName: 'Upgrade Tester', email: upEmail } });
    check('existing user applies -> 201', r.status === 201, `got ${r.status}`);
    const upAppId = r.data?.id;
    if (upAppId) created.applications.push(upAppId);

    r = await req(`/api/vendors/applications/${upAppId}/approve`, { method: 'PUT', token: adminToken });
    check('approve existing-user application -> 200', r.status === 200, `got ${r.status} ${JSON.stringify(r.data)}`);

    const upgraded = await User.findOne({ email: upEmail });
    check('user role upgraded to vendor', upgraded && upgraded.role === 'vendor', `got ${upgraded?.role}`);

    // Old password still works, role now vendor
    r = await req('/api/auth/login', { method: 'POST', body: { email: upEmail, password: 'TestPass123!' } });
    check('upgraded user can log in', r.status === 200, `got ${r.status}`);
    check('login returns vendor role', r.data?.user?.role === 'vendor', `got ${r.data?.user?.role}`);
    const vendorToken = r.data?.token;

    // ── 5. Approve path B: new account created ──
    const brandEmail = `vendor-new-${STAMP}@example.com`;
    r = await req('/api/vendors/apply', { method: 'POST', body: { fullName: 'Brand New Vendor', email: brandEmail } });
    const newAppId = r.data?.id;
    if (newAppId) created.applications.push(newAppId);
    r = await req(`/api/vendors/applications/${newAppId}/approve`, { method: 'PUT', token: adminToken });
    check('approve new-user application -> 200', r.status === 200, `got ${r.status} ${JSON.stringify(r.data)}`);
    const createdVendor = await User.findOne({ email: brandEmail });
    check('new vendor account created', createdVendor && createdVendor.role === 'vendor', `got ${createdVendor?.role}`);
    if (createdVendor) created.users.push(createdVendor._id);
    check('new vendor got a generated username', Boolean(createdVendor?.username));
    check('new vendor password is hashed (not plaintext)', createdVendor && createdVendor.password && createdVendor.password.length > 20 && !createdVendor.password.includes(' '));

    // Approving twice must not create a second account
    const countBefore = await User.countDocuments({ email: brandEmail });
    r = await req(`/api/vendors/applications/${newAppId}/approve`, { method: 'PUT', token: adminToken });
    check('re-approve -> 400 (already approved)', r.status === 400, `got ${r.status}`);
    const countAfter = await User.countDocuments({ email: brandEmail });
    check('no duplicate account created', countBefore === countAfter);

    // ── 6. Reject path ──
    const rejEmail = `vendor-reject-${STAMP}@example.com`;
    r = await req('/api/vendors/apply', { method: 'POST', body: { fullName: 'Rejected Person', email: rejEmail } });
    const rejId = r.data?.id;
    if (rejId) created.applications.push(rejId);
    r = await req(`/api/vendors/applications/${rejId}/reject`, { method: 'PUT', token: adminToken, body: { reason: 'Testing rejection' } });
    check('reject application -> 200', r.status === 200, `got ${r.status}`);
    const rejected = await VendorApplication.findById(rejId);
    check('status stored as rejected', rejected?.status === 'rejected');
    check('rejection reason stored', rejected?.adminNote === 'Testing rejection');

    // ── 7. Vendor dashboard ──
    r = await req('/api/vendors/me');
    check('/me without token -> 401', r.status === 401, `got ${r.status}`);

    // A plain (non-vendor) user must get 403
    const plainEmail = `plain-${STAMP}@example.com`;
    r = await req('/api/auth/register', { method: 'POST', body: { fullName: 'Plain User', username: `pln${STAMP}`, email: plainEmail, password: 'TestPass123!' } });
    if (r.data?.user?.id) created.users.push(r.data.user.id);
    // Register doesn't return a token — log in to get one
    r = await req('/api/auth/login', { method: 'POST', body: { email: plainEmail, password: 'TestPass123!' } });
    const plainToken = r.data?.token;
    check('plain user login -> token', Boolean(plainToken), `got ${r.status}`);
    r = await req('/api/vendors/me', { token: plainToken });
    check('plain user /me -> 403', r.status === 403, `got ${r.status}`);

    r = await req('/api/vendors/me', { token: vendorToken });
    check('vendor /me -> 200', r.status === 200, `got ${r.status} ${JSON.stringify(r.data)}`);
    check('vendor identity returned', r.data?.vendor?.email === upEmail, `got ${r.data?.vendor?.email}`);
    check('stats shape present', r.data?.stats && typeof r.data.stats.members === 'number');
    check('starts with no members', r.data?.stats?.members === 0 && Array.isArray(r.data?.members));

    // ── 8. Build a downline, re-check ──
    const pkg = await Package.create({ name: `TEST PKG ${STAMP}`, price: 100000, roiPercent: 20, roiDurationDays: 31, capitalLockMonths: 4 });
    created.packages.push(pkg._id);

    const coupon = await Coupon.create({ code: `VD${STAMP}`.toUpperCase().slice(0, 16), packageId: pkg._id, vendorId: upgraded._id, isUsed: true, usedBy: upgraded._id, usedAt: new Date() });
    created.coupons.push(coupon._id);

    const up = await UserPackage.create({
        userId: upgraded._id,
        packageId: pkg._id,
        couponId: coupon._id,
        capitalAmount: 100000,
        roiPercent: 20,
        dailyEarning: 645,
        activationDate: new Date(Date.now() - 10 * 86400000),
        capitalUnlockDate: new Date(Date.now() + 110 * 86400000)
    });
    created.userPackages.push(up._id);

    r = await req('/api/vendors/me', { token: vendorToken });
    check('vendor /me with downline -> 200', r.status === 200, `got ${r.status}`);
    check('member counted', r.data?.stats?.members === 1, `got ${r.data?.stats?.members}`);
    const member = (r.data?.members || [])[0];
    check('member username present', member?.username === upgraded.username, `got ${member?.username}`);
    check('member joined date present', Boolean(member?.joinedAt));
    check('member package attached', member?.packages?.length === 1, `got ${member?.packages?.length}`);
    const mp = member?.packages?.[0];
    check('package capital stored', mp?.capital === 100000, `got ${mp?.capital}`);
    check('activation date present', Boolean(mp?.activatedAt));
    check('cashout due projected ~31d from activation', mp?.cashoutDue && Math.abs(new Date(mp.cashoutDue) - (new Date(up.activationDate).getTime() + 31 * 86400000)) < 1000, `got ${mp?.cashoutDue}`);
    check('capital unlock present', Boolean(mp?.capitalUnlock));
    check('task days present', mp?.daysDone === 1, `got ${mp?.daysDone}`);
    check('coupon code shown on member', (member?.coupons || []).includes(coupon.code), JSON.stringify(member?.coupons));
    check('capital under you counted', r.data?.stats?.capitalUnder === 100000, `got ${r.data?.stats?.capitalUnder}`);
    check('next cashout is a date', Boolean(r.data?.stats?.nextCashout));

    // ── 9. Admin-only gates ──
    r = await req('/api/vendors/applications', { token: vendorToken });
    check('vendor hitting admin endpoint -> 403', r.status === 403, `got ${r.status}`);
    r = await req(`/api/vendors/applications/${appId}/approve`, { method: 'PUT', token: vendorToken });
    check('vendor cannot approve -> 403', r.status === 403, `got ${r.status}`);

    // ── Cleanup ──
    // Register responses don't carry user ids, so pick up this run's
    // test accounts by their distinctive email pattern as well.
    const strayUsers = await User.find({ email: /^(vendor-test|vendor-upgrade|vendor-new|vendor-reject|plain)-.*@example\.com$/ });
    strayUsers.forEach(u => created.users.push(u._id));
    const strayApps = await VendorApplication.find({ email: /^(vendor-test|vendor-upgrade|vendor-new|vendor-reject|plain)-.*@example\.com$/ });
    strayApps.forEach(a => created.applications.push(a._id));

    for (const id of created.userPackages) await UserPackage.findByIdAndDelete(id);
    for (const id of created.coupons) await Coupon.findByIdAndDelete(id);
    for (const id of created.packages) await Package.findByIdAndDelete(id);
    for (const id of created.applications) await VendorApplication.findByIdAndDelete(id);
    for (const id of created.users) await User.findByIdAndDelete(id);
    console.log('\n  (test data cleaned up)');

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
        for (const id of created.userPackages) await UserPackage.findByIdAndDelete(id);
        for (const id of created.coupons) await Coupon.findByIdAndDelete(id);
        for (const id of created.packages) await Package.findByIdAndDelete(id);
        for (const id of created.applications) await VendorApplication.findByIdAndDelete(id);
        for (const id of created.users) await User.findByIdAndDelete(id);
    } catch {}
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
