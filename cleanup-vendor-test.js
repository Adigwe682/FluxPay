// Cleanup for dev/test artifacts: visual-check vendor, sample members,
// test packages/coupons/applications. Run: node cleanup-vendor-test.js
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('./models/User');
const Coupon = require('./models/Coupon');
const Package = require('./models/Package');
const UserPackage = require('./models/UserPackage');
const VendorApplication = require('./models/VendorApplication');

(async () => {
    await mongoose.connect(process.env.MONGO_URI);

    const testEmails = /^(visual-vendor-check|sample-member-|vendor-test|vendor-upgrade|vendor-new|vendor-reject|plain|ui-test)-?.*@example\.com$/;
    const users = await User.find({ email: testEmails }).select('_id email');
    const userIds = users.map(u => u._id);

    // Only packages that back my own test coupons — never touch
    // production packages, whatever they are named.
    const testCoupons = await Coupon.find({
        $or: [{ vendorId: { $in: userIds } }, { usedBy: { $in: userIds } }, { code: /^(VD|SM)/ }]
    }).select('_id packageId');
    const testPackageIds = [...new Set(testCoupons.map(c => String(c.packageId)))];

    const res = {
        users: users.length,
        userPackages: (await UserPackage.deleteMany({ userId: { $in: userIds } })).deletedCount,
        coupons: (await Coupon.deleteMany({ _id: { $in: testCoupons.map(c => c._id) } })).deletedCount,
        packages: (await Package.deleteMany({ _id: { $in: testPackageIds } })).deletedCount,
        applications: (await VendorApplication.deleteMany({ email: testEmails })).deletedCount
    };

    await User.deleteMany({ _id: { $in: userIds } });

    console.log('cleaned:', JSON.stringify(res));
    console.log('remaining test users:', await User.countDocuments({ email: /@example\.com$/ }));

    await mongoose.disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });
