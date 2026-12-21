const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Coupon = require('../models/Coupon');
const UserPackage = require('../models/UserPackage');
const VendorApplication = require('../models/VendorApplication');
const CouponRequest = require('../models/CouponRequest');
const Package = require('../models/Package');
const sendEmail = require('../utils/sendEmail');
const { emailTemplate, p, box, li, muted, APP_URL } = require('../utils/emailTemplate');

const ROI_DAYS = 31; // matches the product's 31-task-day cashout rule

// ─────────────────────────────────────────────
// PUBLIC — apply to become a vendor
// ─────────────────────────────────────────────
exports.applyAsVendor = async (req, res) => {
    try {
        const fullName = String(req.body.fullName || '').trim();
        const email = String(req.body.email || '').toLowerCase().trim();
        const whatsappNumber = String(req.body.whatsappNumber || '').trim();
        const reason = String(req.body.reason || '').trim();

        if (fullName.length < 3) {
            return res.status(400).json({ message: 'Please enter your full name.' });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ message: 'Please enter a valid email address.' });
        }
        if (whatsappNumber.length > 25) {
            return res.status(400).json({ message: 'WhatsApp number is too long.' });
        }
        if (reason.length > 500) {
            return res.status(400).json({ message: 'Keep your reason under 500 characters.' });
        }

        // Already a vendor/admin? Nothing to apply for.
        const existingUser = await User.findOne({ email });
        if (existingUser && existingUser.role !== 'user') {
            return res.status(400).json({ message: 'This email already has vendor/admin access. Just log in.' });
        }

        // One live application at a time per email
        const pending = await VendorApplication.findOne({ email, status: 'pending' });
        if (pending) {
            return res.status(409).json({ message: 'You already have an application awaiting review.' });
        }

        const application = await VendorApplication.create({
            fullName,
            email,
            whatsappNumber,
            reason
        });

        res.status(201).json({
            message: 'Application received! The FluxPay team will review it and email you the result.',
            id: application._id
        });
    } catch (err) {
        console.error('Vendor Apply Error:', err);
        res.status(500).json({ message: 'Could not submit your application. Please try again.' });
    }
};

// ─────────────────────────────────────────────
// ADMIN — list applications
// ─────────────────────────────────────────────
exports.getApplications = async (req, res) => {
    try {
        const filter = {};
        if (['pending', 'approved', 'rejected'].includes(req.query.status)) {
            filter.status = req.query.status;
        }

        const applications = await VendorApplication.find(filter)
            .sort({ status: 1, createdAt: -1 })
            .limit(200);

        res.json(applications);
    } catch (err) {
        console.error('Get Applications Error:', err);
        res.status(500).json({ message: 'Error fetching applications' });
    }
};

// Build a unique, readable username from a full name (vendor accounts
// created at approval time need one).
async function usernameFromName(fullName) {
    const base = (fullName || 'vendor')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 16) || 'vendor';

    let candidate = base;
    for (let i = 0; i < 25; i++) {
        const clash = await User.findOne({ username: candidate });
        if (!clash) return candidate;
        candidate = `${base}${crypto.randomBytes(2).toString('hex')}`;
    }
    return `${base}${Date.now().toString(36)}`;
}

// ─────────────────────────────────────────────
// ADMIN — approve an application
// ─────────────────────────────────────────────
exports.approveApplication = async (req, res) => {
    try {
        const application = await VendorApplication.findById(req.params.id);
        if (!application) {
            return res.status(404).json({ message: 'Application not found' });
        }
        if (application.status !== 'pending') {
            return res.status(400).json({ message: `This application was already ${application.status}.` });
        }

        const existingUser = await User.findOne({ email: application.email });
        let vendorUser = existingUser;
        let generatedPassword = null;

        if (existingUser && existingUser.role === 'user') {
            // Upgrade the existing earner account to vendor
            existingUser.role = 'vendor';
            existingUser.markModified('vendorDetails');
            await existingUser.save();
        } else if (!existingUser) {
            // Create the vendor account with a generated password
            generatedPassword = crypto.randomBytes(6).toString('hex'); // 12 chars
            const username = await usernameFromName(application.fullName);
            const bcrypt = require('bcryptjs');
            const hashed = await bcrypt.hash(generatedPassword, 10);

            vendorUser = await User.create({
                username,
                email: application.email,
                fullName: application.fullName,
                password: hashed,
                whatsappNumber: application.whatsappNumber,
                role: 'vendor',
                balance: 0,
                lockedCapital: 0,
                activePackages: []
            });
        } else {
            // Already a vendor (or admin) — approving is then just bookkeeping
            vendorUser = existingUser;
        }

        application.status = 'approved';
        application.reviewedAt = new Date();
        application.processedUserId = vendorUser ? vendorUser._id : null;
        await application.save();

        // Tell the applicant — but never fail the approval over an email hiccup
        try {
            await sendEmail({
                to: application.email,
                subject: '✅ FluxPay: Your Vendor Application Was Approved',
                fromName: 'FluxPay',
                html: emailTemplate({
                    heading: `Congratulations, ${application.fullName}! 🏪`,
                    accent: '#00ff87',
                    content: `
                        ${p('Your application to become a <strong style="color:#ffffff;">FluxPay vendor</strong> has been <strong style="color:#00ff87;">approved</strong>. You now have your own vendor dashboard.')}
                        ${generatedPassword
                            ? box(`
                                <p style="margin:0 0 8px; font-size:14px; color:#8fa6ad;">Your login details:</p>
                                <p style="margin:0 0 4px; font-size:14px; color:#c9d6da;">Email: <strong style="color:#ffffff;">${application.email}</strong></p>
                                <p style="margin:0; font-size:14px; color:#c9d6da;">Password: <strong style="color:#ffffff; font-family:'Courier New',Courier,monospace; letter-spacing:1px;">${generatedPassword}</strong></p>
                            `, '#ffd84d')
                            : box('Log in with your existing FluxPay email and password — your account has been upgraded to a vendor account.', '#ffd84d')}
                        ${p('From your dashboard you can see every user who activated a package with your coupon codes, their packages, registration dates and when each one can cash out.')}
                        ${box(`
                            <p style="margin:0 0 10px; font-size:14px; color:#8fa6ad;">Next steps:</p>
                            <ul style="margin:0; padding-left:18px;">
                                ${li('Log in and save your profile details')}
                                ${li('Ask the FluxPay team for your coupon codes')}
                                ${li('Every user who activates with your code appears in your dashboard')}
                            </ul>
                        `)}
                        ${muted('Welcome to the vendor team,<br><strong style="color:#c9d6da;">The FluxPay Team</strong>')}
                    `,
                    cta: { label: 'Open your vendor dashboard', url: `${APP_URL}/vendor` },
                    footer: 'This approval was issued by the FluxPay admin team.'
                })
            });
        } catch (emailErr) {
            console.error('[VENDOR APPROVAL EMAIL ERROR]', emailErr.message);
        }

        res.json({
            message: generatedPassword
                ? 'Vendor approved — account created and credentials emailed.'
                : 'Vendor approved.',
            vendor: { id: vendorUser ? vendorUser._id : null, email: application.email }
        });
    } catch (err) {
        console.error('Approve Application Error:', err);
        res.status(500).json({ message: 'Approval failed' });
    }
};

// ─────────────────────────────────────────────
// ADMIN — reject an application
// ─────────────────────────────────────────────
exports.rejectApplication = async (req, res) => {
    try {
        const reason = String((req.body && req.body.reason) || '').trim().slice(0, 300);

        const application = await VendorApplication.findById(req.params.id);
        if (!application) {
            return res.status(404).json({ message: 'Application not found' });
        }
        if (application.status !== 'pending') {
            return res.status(400).json({ message: `This application was already ${application.status}.` });
        }

        application.status = 'rejected';
        application.adminNote = reason || 'Did not meet FluxPay vendor requirements';
        application.reviewedAt = new Date();
        await application.save();

        try {
            await sendEmail({
                to: application.email,
                subject: 'FluxPay: Vendor Application Update',
                fromName: 'FluxPay Support',
                html: emailTemplate({
                    heading: 'Vendor application update',
                    accent: '#ef4444',
                    content: `
                        ${p(`Hi <strong style="color:#ffffff;">${application.fullName}</strong>,`)}
                        ${p('Thank you for your interest in becoming a FluxPay vendor. After review, we are unable to approve this application at this time.')}
                        ${box(`<strong style="color:#ffffff;">Reason:</strong> <span style="color:#c9d6da;">${String(application.adminNote).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</span>`, '#ef4444')}
                        ${p('You are welcome to apply again in the future, and your normal FluxPay account keeps working as before.')}
                        ${muted('Regards,<br><strong style="color:#c9d6da;">The FluxPay Team</strong>')}
                    `,
                    cta: { label: 'Go to FluxPay', url: APP_URL },
                    footer: 'If you have questions, reply to this email.'
                })
            });
        } catch (emailErr) {
            console.error('[VENDOR REJECTION EMAIL ERROR]', emailErr.message);
        }

        res.json({ message: 'Application rejected' });
    } catch (err) {
        console.error('Reject Application Error:', err);
        res.status(500).json({ message: 'Rejection failed' });
    }
};

// ─────────────────────────────────────────────
// VENDOR — dashboard data (my downline)
// ─────────────────────────────────────────────
exports.getVendorDashboard = async (req, res) => {
    try {
        const vendor = await User.findById(req.user.id);
        if (!vendor || (vendor.role !== 'vendor' && vendor.role !== 'admin')) {
            return res.status(403).json({ message: 'Access denied: vendor privileges required.' });
        }

        // Users under this vendor = users who redeemed one of its coupons
        const coupons = await Coupon.find({ vendorId: vendor._id })
            .select('code usedBy usedAt packageId')
            .sort({ usedAt: -1 });

        const downlineIds = [
            ...new Set(coupons.filter(c => c.usedBy).map(c => String(c.usedBy)))
        ];

        if (downlineIds.length === 0) {
            return res.json({
                vendor: { username: vendor.username, email: vendor.email, since: vendor.createdAt },
                stats: { members: 0, activePackages: 0, capitalUnder: 0, roiAccrued: 0, nextCashout: null },
                members: []
            });
        }

        const [users, packages] = await Promise.all([
            User.find({ _id: { $in: downlineIds } })
                .select('username email whatsappNumber createdAt balance'),
            UserPackage.find({ userId: { $in: downlineIds } })
                .populate('packageId', 'name price roiPercent roiDurationDays capitalLockMonths')
                .populate('couponId', 'code')
                .sort({ activationDate: -1 })
        ]);

        // coupon bookkeeping per user (when they redeemed, with which code)
        const byUser = {};
        coupons.forEach(c => {
            if (!c.usedBy) return;
            const key = String(c.usedBy);
            if (!byUser[key]) byUser[key] = [];
            byUser[key].push({ code: c.code, usedAt: c.usedAt });
        });

        const userById = {};
        users.forEach(u => { userById[String(u._id)] = u; });

        // Cashout due date: set once day 31 hits, otherwise projected
        const cashoutDueFor = (pkg) => {
            if (pkg.roiUnlockDate) return pkg.roiUnlockDate;
            const projected = new Date(new Date(pkg.activationDate).getTime() + ROI_DAYS * 86400000);
            return projected;
        };

        const members = downlineIds.map(id => {
            const key = String(id);
            const u = userById[key];
            if (!u) return null;

            const myPkgs = packages
                .filter(p => String(p.userId) === key)
                .map(p => ({
                    id: p._id,
                    package: p.packageId ? p.packageId.name : 'Package',
                    coupon: p.couponId ? p.couponId.code : '',
                    capital: p.capitalAmount,
                    activatedAt: p.activationDate,
                    daysDone: p.daysCompleted,
                    roiAccrued: p.roiAccrued,
                    roiWithdrawn: p.roiWithdrawn,
                    cashoutDue: cashoutDueFor(p),
                    capitalUnlock: p.capitalUnlockDate,
                    capitalWithdrawn: p.capitalWithdrawn,
                    status: p.status
                }));

            const redeemed = byUser[key] || [];

            return {
                userId: u._id,
                username: u.username,
                email: u.email,
                whatsappNumber: u.whatsappNumber || '',
                joinedAt: u.createdAt,
                balance: u.balance,
                redeemedAt: redeemed.length ? redeemed[0].usedAt : null,
                coupons: redeemed.map(r => r.code),
                packages: myPkgs
            };
        }).filter(Boolean).sort((a, b) => new Date(b.joinedAt) - new Date(a.joinedAt));

        // Stats
        const allPkgs = members.flatMap(m => m.packages);
        const activePkgs = allPkgs.filter(p => p.status === 'active');
        const capitalUnder = allPkgs
            .filter(p => !p.capitalWithdrawn)
            .reduce((sum, p) => sum + (p.capital || 0), 0);
        const roiAccrued = activePkgs.reduce((sum, p) => sum + (p.roiAccrued || 0), 0);

        const upcoming = activePkgs
            .filter(p => !p.roiWithdrawn)
            .map(p => new Date(p.cashoutDue).getTime())
            .filter(t => !Number.isNaN(t))
            .sort((a, b) => a - b);

        res.json({
            vendor: {
                username: vendor.username,
                email: vendor.email,
                since: vendor.createdAt,
                couponsAssigned: vendor.vendorDetails ? vendor.vendorDetails.assignedCoupons : 0,
                couponsRedeemed: vendor.vendorDetails ? vendor.vendorDetails.redeemedCoupons : 0
            },
            stats: {
                members: members.length,
                activePackages: activePkgs.length,
                capitalUnder,
                roiAccrued,
                nextCashout: upcoming.length ? new Date(upcoming[0]) : null
            },
            members
        });
    } catch (err) {
        console.error('Vendor Dashboard Error:', err);
        res.status(500).json({ message: 'Error loading vendor dashboard' });
    }
};

// ─────────────────────────────────────────────
// VENDOR — packages available for coupon requests
// ─────────────────────────────────────────────
exports.getVendorPackages = async (req, res) => {
    try {
        const packages = await Package.find()
            .select('name price roiPercent roiDurationDays')
            .sort({ price: 1 });
        res.json(packages);
    } catch (err) {
        console.error('Vendor Packages Error:', err);
        res.status(500).json({ message: 'Error loading packages' });
    }
};

// ─────────────────────────────────────────────
// VENDOR — request coupon codes
// ─────────────────────────────────────────────
exports.requestCoupons = async (req, res) => {
    try {
        const packageId = String(req.body.packageId || '').trim();
        const quantity = parseInt(req.body.quantity, 10);
        const note = String(req.body.note || '').trim().slice(0, 300);

        if (!packageId) {
            return res.status(400).json({ message: 'Please choose a package.' });
        }
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
            return res.status(400).json({ message: 'Quantity must be between 1 and 20.' });
        }
        if (!mongoose.isValidObjectId(packageId)) {
            return res.status(404).json({ message: 'Package not found.' });
        }

        const pkg = await Package.findById(packageId);
        if (!pkg) {
            return res.status(404).json({ message: 'Package not found.' });
        }

        // One live request at a time
        const pending = await CouponRequest.findOne({ vendorId: req.user.id, status: 'pending' });
        if (pending) {
            return res.status(409).json({ message: 'You already have a coupon request awaiting review.' });
        }

        const request = await CouponRequest.create({
            vendorId: req.user.id,
            packageId,
            quantity,
            note
        });

        res.status(201).json({
            message: 'Request sent! The FluxPay team will generate your codes shortly.',
            request
        });
    } catch (err) {
        console.error('Coupon Request Error:', err);
        res.status(500).json({ message: 'Could not send your request. Please try again.' });
    }
};

// ─────────────────────────────────────────────
// VENDOR — my coupon requests (+ codes received)
// ─────────────────────────────────────────────
exports.getMyCouponRequests = async (req, res) => {
    try {
        const requests = await CouponRequest.find({ vendorId: req.user.id })
            .populate('packageId', 'name price')
            .sort({ createdAt: -1 })
            .limit(50);

        res.json(requests.map(r => ({
            id: r._id,
            package: r.packageId ? r.packageId.name : 'Package',
            quantity: r.quantity,
            note: r.note,
            status: r.status,
            adminNote: r.adminNote,
            codes: r.codes || [],
            createdAt: r.createdAt,
            reviewedAt: r.reviewedAt
        })));
    } catch (err) {
        console.error('My Coupon Requests Error:', err);
        res.status(500).json({ message: 'Error loading your requests' });
    }
};

// Build unique, readable coupon codes (FP-XXXXXX, no 0/O/1/I)
async function generateUniqueCodes(count) {
    const codes = [];
    const seen = new Set();
    const raw = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    while (codes.length < count) {
        let code = 'FP-';
        for (let i = 0; i < 6; i++) {
            code += raw[crypto.randomInt(raw.length)];
        }
        if (seen.has(code)) continue;
        const exists = await Coupon.findOne({ code });
        if (exists) continue;
        seen.add(code);
        codes.push(code);
    }
    return codes;
}

// ─────────────────────────────────────────────
// ADMIN — list coupon requests
// ─────────────────────────────────────────────
exports.getCouponRequests = async (req, res) => {
    try {
        const filter = {};
        if (['pending', 'approved', 'rejected'].includes(req.query.status)) {
            filter.status = req.query.status;
        }

        const requests = await CouponRequest.find(filter)
            .populate('vendorId', 'username email')
            .populate('packageId', 'name price')
            .sort({ status: 1, createdAt: -1 })
            .limit(200);

        res.json(requests);
    } catch (err) {
        console.error('Get Coupon Requests Error:', err);
        res.status(500).json({ message: 'Error fetching coupon requests' });
    }
};

// ─────────────────────────────────────────────
// ADMIN — approve: generate codes + email vendor
// ─────────────────────────────────────────────
exports.approveCouponRequest = async (req, res) => {
    try {
        const request = await CouponRequest.findById(req.params.id)
            .populate('vendorId', 'username email')
            .populate('packageId', 'name price');
        if (!request) {
            return res.status(404).json({ message: 'Request not found' });
        }
        if (request.status !== 'pending') {
            return res.status(400).json({ message: `This request was already ${request.status}.` });
        }
        if (!request.vendorId || !request.packageId) {
            return res.status(400).json({ message: 'Request is missing its vendor or package.' });
        }

        const codes = await generateUniqueCodes(request.quantity);

        await Coupon.insertMany(codes.map(code => ({
            code,
            packageId: request.packageId._id,
            vendorId: request.vendorId._id
        })));

        await User.findByIdAndUpdate(request.vendorId._id, {
            $inc: { 'vendorDetails.assignedCoupons': codes.length }
        });

        request.status = 'approved';
        request.codes = codes;
        request.reviewedAt = new Date();
        await request.save();

        // Email the vendor their codes — never fail the approval over email
        try {
            await sendEmail({
                to: request.vendorId.email,
                subject: '🎟 FluxPay: Your Coupon Codes Are Ready',
                fromName: 'FluxPay',
                html: emailTemplate({
                    heading: `Coupon codes are ready! 🎟`,
                    accent: '#00ff87',
                    content: `
                        ${p(`Your request for <strong style="color:#ffffff;">${codes.length}</strong> coupon code(s) for <strong style="color:#ffffff;">${request.packageId.name}</strong> has been <strong style="color:#00ff87;">approved</strong>.`)}
                        ${box(codes.map(c => `<p style="margin:0 0 6px; font-size:15px; color:#ffffff; font-family:'Courier New',Courier,monospace; letter-spacing:2px; text-align:center;">${c}</p>`).join('') + `<p style="margin:8px 0 0; font-size:12px; color:#8fa6ad; text-align:center;">Share these with your users — each code links them to you.</p>`, '#ffd84d')}
                        ${p('Every user who activates a package with your codes appears in your vendor dashboard automatically.')}
                        ${muted('Regards,<br><strong style="color:#c9d6da;">The FluxPay Team</strong>')}
                    `,
                    cta: { label: 'Open your vendor dashboard', url: `${APP_URL}/vendor` },
                    footer: 'You can view your codes anytime in your vendor dashboard.'
                })
            });
        } catch (emailErr) {
            console.error('[COUPON REQUEST EMAIL ERROR]', emailErr.message);
        }

        res.json({ message: `${codes.length} coupon code(s) generated and emailed to the vendor.`, codes });
    } catch (err) {
        console.error('Approve Coupon Request Error:', err);
        res.status(500).json({ message: 'Approval failed' });
    }
};

// ─────────────────────────────────────────────
// ADMIN — reject a coupon request
// ─────────────────────────────────────────────
exports.rejectCouponRequest = async (req, res) => {
    try {
        const reason = String((req.body && req.body.reason) || '').trim().slice(0, 300);

        const request = await CouponRequest.findById(req.params.id)
            .populate('vendorId', 'email');
        if (!request) {
            return res.status(404).json({ message: 'Request not found' });
        }
        if (request.status !== 'pending') {
            return res.status(400).json({ message: `This request was already ${request.status}.` });
        }

        request.status = 'rejected';
        request.adminNote = reason || 'Request declined by FluxPay team';
        request.reviewedAt = new Date();
        await request.save();

        try {
            await sendEmail({
                to: request.vendorId.email,
                subject: 'FluxPay: Coupon Request Update',
                fromName: 'FluxPay Support',
                html: emailTemplate({
                    heading: 'Coupon request update',
                    accent: '#ef4444',
                    content: `
                        ${p('Thank you for your coupon request. After review, we are unable to fulfil it at this time.')}
                        ${box(`<strong style="color:#ffffff;">Reason:</strong> <span style="color:#c9d6da;">${String(request.adminNote).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</span>`, '#ef4444')}
                        ${p('You are welcome to send a new request from your vendor dashboard.')}
                        ${muted('Regards,<br><strong style="color:#c9d6da;">The FluxPay Team</strong>')}
                    `,
                    cta: { label: 'Go to your dashboard', url: `${APP_URL}/vendor` },
                    footer: 'If you have questions, reply to this email.'
                })
            });
        } catch (emailErr) {
            console.error('[COUPON REQUEST REJECT EMAIL ERROR]', emailErr.message);
        }

        res.json({ message: 'Request rejected' });
    } catch (err) {
        console.error('Reject Coupon Request Error:', err);
        res.status(500).json({ message: 'Rejection failed' });
    }
};
