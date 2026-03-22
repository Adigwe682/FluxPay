const User = require('../models/User');
const Coupon = require('../models/Coupon');
const Package = require('../models/Package');
const Withdrawal = require('../models/Withdrawal');
const SponsoredPost = require('../models/SponsoredPost');
const Announcement = require('../models/Announcement');
const UserPackage = require('../models/UserPackage');
const bcrypt = require('bcryptjs');

// ── EMAIL HELPER (Brevo HTTP API) ──
async function sendEmail({ to, subject, html, fromName = 'FluxPay' }) {
    try {
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/json',
                'api-key': process.env.BREVO_API_KEY
            },
            body: JSON.stringify({
                sender: { name: fromName, email: process.env.EMAIL_USER },
                to: [{ email: to }],
                subject: subject,
                htmlContent: html
            })
        });

        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.message || 'Brevo API error');
        }

        console.log(`[EMAIL SENT] To: ${to} | Subject: ${subject}`);
    } catch (err) {
        console.error('[EMAIL ERROR]', err.message);
    }
}

// 1. Get FluxPay Overview Stats
exports.getStats = async (req, res) => {
    try {
        const userCount = await User.countDocuments({ role: 'user' });
        const vendorCount = await User.countDocuments({ role: 'vendor' });
        const pendingROI = await Withdrawal.countDocuments({ type: 'ROI', status: 'pending' });
        const pendingCapital = await Withdrawal.countDocuments({ type: 'Capital', status: 'pending' });
        const totalCoupons = await Coupon.countDocuments();
        const usedCoupons = await Coupon.countDocuments({ isUsed: true });
        const unusedCoupons = await Coupon.countDocuments({ isUsed: false });

        const users = await User.find({});
        const totalLockedCapital = users.reduce((acc, user) => acc + (user.lockedCapital || 0), 0);

        res.json({ 
            userCount,
            vendorCount,
            pendingROI, 
            pendingCapital,
            totalLockedCapital,
            totalCoupons,
            usedCoupons,
            unusedCoupons
        });
    } catch (err) {
        console.error("Get Stats Error:", err);
        res.status(500).json({ message: "Error fetching FluxPay stats" });
    }
};

// 2. Get All Users
exports.getAllUsers = async (req, res) => {
    try {
        const users = await User.find({ role: 'user' })
            .select('-password')
            .sort({ createdAt: -1 });
        res.json(users);
    } catch (err) {
        console.error("Get All Users Error:", err);
        res.status(500).json({ message: "Error fetching users" });
    }
};

// 3. Search User by Email or Username
exports.searchUser = async (req, res) => {
    try {
        const { query } = req.query;

        if (!query) {
            return res.status(400).json({ message: "Search query is required" });
        }

        const users = await User.find({
            $or: [
                { email: { $regex: new RegExp(query.trim(), 'i') } },
                { username: { $regex: new RegExp(query.trim(), 'i') } }
            ]
        }).select('-password');

        res.json(users);
    } catch (err) {
        console.error("Search User Error:", err);
        res.status(500).json({ message: "Error searching users" });
    }
};

// 4. Get Single User Full Details
exports.getUserById = async (req, res) => {
    try {
        const user = await User.findById(req.params.id)
            .select('-password')
            .populate({
                path: 'activePackages',
                populate: { path: 'packageId', select: 'name price' }
            });

        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        const withdrawals = await Withdrawal.find({ userId: user._id })
            .sort({ createdAt: -1 });

        res.json({ user, withdrawals });
    } catch (err) {
        console.error("Get User By ID Error:", err);
        res.status(500).json({ message: "Error fetching user details" });
    }
};

// 5. Get All Packages
exports.getPackages = async (req, res) => {
    try {
        const packages = await Package.find().sort({ createdAt: -1 });
        res.json(packages);
    } catch (err) {
        console.error("Get Packages Error:", err);
        res.status(500).json({ message: "Error fetching packages" });
    }
};

// 6. Create Package
exports.createPackage = async (req, res) => {
    try {
        const { name, price, roiPercent, roiDurationDays, capitalLockMonths } = req.body;

        if (!name || !price) {
            return res.status(400).json({ message: "Package name and price are required" });
        }

        const newPackage = new Package({
            name,
            price,
            roiPercent: roiPercent || 50,
            roiDurationDays: roiDurationDays || 31,
            capitalLockMonths: capitalLockMonths || 4
        });

        await newPackage.save();
        res.status(201).json({ message: "Package created successfully", package: newPackage });
    } catch (err) {
        console.error("Create Package Error:", err);
        res.status(500).json({ message: "Error creating package" });
    }
};

// 7. Edit Package
exports.editPackage = async (req, res) => {
    try {
        const { name, price, roiPercent, roiDurationDays, capitalLockMonths, status } = req.body;

        const updated = await Package.findByIdAndUpdate(
            req.params.id,
            { name, price, roiPercent, roiDurationDays, capitalLockMonths, status },
            { new: true }
        );

        if (!updated) {
            return res.status(404).json({ message: "Package not found" });
        }

        res.json({ message: "Package updated successfully", package: updated });
    } catch (err) {
        console.error("Edit Package Error:", err);
        res.status(500).json({ message: "Error updating package" });
    }
};

// 8. Delete Package
exports.deletePackage = async (req, res) => {
    try {
        const pkg = await Package.findByIdAndDelete(req.params.id);
        if (!pkg) {
            return res.status(404).json({ message: "Package not found" });
        }
        res.json({ message: "Package deleted successfully" });
    } catch (err) {
        console.error("Delete Package Error:", err);
        res.status(500).json({ message: "Error deleting package" });
    }
};

// 9. Get All Coupons
exports.getCoupons = async (req, res) => {
    try {
        const coupons = await Coupon.find()
            .populate('packageId', 'name price')
            .populate('vendorId', 'username email')
            .populate('usedBy', 'username email')
            .sort({ createdAt: -1 });
        res.json(coupons);
    } catch (err) {
        console.error("Get Coupons Error:", err);
        res.status(500).json({ message: "Error fetching coupons" });
    }
};

// 10. Generate New Coupon
exports.generateCoupon = async (req, res) => {
    try {
        const { code, packageId, vendorId } = req.body;

        if (!code || !packageId || !vendorId) {
            return res.status(400).json({ message: "Code, packageId and vendorId are required" });
        }

        const packageExists = await Package.findById(packageId);
        if (!packageExists) {
            return res.status(404).json({ message: "Package not found" });
        }

        const vendor = await User.findById(vendorId);
        if (!vendor || vendor.role !== 'vendor') {
            return res.status(404).json({ message: "Vendor not found" });
        }

        const existing = await Coupon.findOne({ code: code.toUpperCase().trim() });
        if (existing) {
            return res.status(400).json({ message: "Coupon code already exists" });
        }

        const newCoupon = new Coupon({ 
            code: code.toUpperCase().trim(), 
            packageId, 
            vendorId 
        });
        await newCoupon.save();

        await User.findByIdAndUpdate(vendorId, {
            $inc: { 'vendorDetails.assignedCoupons': 1 }
        });
        
        res.status(201).json({ message: "Coupon generated successfully", coupon: newCoupon });
    } catch (err) {
        console.error("Generate Coupon Error:", err);
        res.status(500).json({ message: "Error generating coupon" });
    }
};

// 11. Get All Withdrawals
exports.getWithdrawals = async (req, res) => {
    try {
        const { type, status, username } = req.query;
        const filter = {};
        if (type) filter.type = type;
        if (status) filter.status = status;

        if (username && username.trim()) {
            const matchingUsers = await User.find({
                $or: [
                    { username: { $regex: new RegExp(username.trim(), 'i') } },
                    { email: { $regex: new RegExp(username.trim(), 'i') } }
                ]
            }).select('_id');

            if (matchingUsers.length === 0) {
                return res.json([]);
            }

            filter.userId = { $in: matchingUsers.map(u => u._id) };
        }

        const withdrawals = await Withdrawal.find(filter)
            .populate('userId', 'username email bankDetails')
            .populate('packageId', 'name price')
            .sort({ createdAt: -1 });
        res.json(withdrawals);
    } catch (err) {
        console.error("Get Withdrawals Error:", err);
        res.status(500).json({ message: "Error fetching withdrawals" });
    }
};

// 12. Approve Withdrawal
exports.approveWithdrawal = async (req, res) => {
    try {
        const { id } = req.params;
        const request = await Withdrawal.findById(id);
        
        if (!request) {
            return res.status(404).json({ message: "Withdrawal request not found" });
        }

        if (request.status !== 'pending') {
            return res.status(400).json({ message: "Only pending withdrawals can be approved" });
        }

        request.status = 'approved';
        await request.save();

        const approvedUser = await User.findById(request.userId).select('email username');
        if (approvedUser) {
            await sendEmail({
                to: approvedUser.email,
                subject: '✅ FluxPay: Your Withdrawal Has Been Approved',
                html: `
                    <div style="font-family:sans-serif; max-width:500px; margin:auto; padding:24px;">
                        <h2 style="color:#16c784;">Withdrawal Approved!</h2>
                        <p>Hi <strong>${approvedUser.username}</strong>,</p>
                        <p>Your <strong>${request.type}</strong> withdrawal of
                           <strong>₦${request.amount.toLocaleString()}</strong> has been <strong>approved</strong>.</p>
                        <p>Payment will be processed to your registered bank account shortly.</p>
                        <p style="color:#888; font-size:13px;">Questions? Contact FluxPay support.</p>
                    </div>
                `
            });
        }

        res.json({ message: "Withdrawal approved successfully" });
    } catch (err) {
        console.error("Approve Withdrawal Error:", err);
        res.status(500).json({ message: "Approval failed" });
    }
};

// 13. Mark Withdrawal as Paid
exports.markWithdrawalPaid = async (req, res) => {
    try {
        const { id } = req.params;
        const { paymentReference } = req.body;

        const request = await Withdrawal.findById(id);

        if (!request) {
            return res.status(404).json({ message: "Withdrawal request not found" });
        }

        if (request.status !== 'approved') {
            return res.status(400).json({ message: "Only approved withdrawals can be marked as paid" });
        }

        request.status = 'paid';
        request.paymentReference = paymentReference || '';
        await request.save();

        if (request.type === 'ROI') {
            await User.findByIdAndUpdate(request.userId, {
                $inc: { balance: -request.amount }
            });

            await UserPackage.findByIdAndUpdate(request.packageId, {
                roiAccrued: 0,
                roiWithdrawn: false,
                tasksCompleted: 0,
                daysCompleted: 1,
                roiUnlockDate: null,
                status: 'active'
            });
        }

        if (request.type === 'Capital') {
            const userPkg = await UserPackage.findById(request.packageId);

            if (userPkg) {
                await User.findByIdAndUpdate(request.userId, {
                    $inc: { lockedCapital: -userPkg.capitalAmount },
                    $pull: { activePackages: userPkg._id }
                });

                await UserPackage.findByIdAndDelete(request.packageId);
            }
        }

        const paidUser = await User.findById(request.userId).select('email username');
        if (paidUser) {
            const isROI = request.type === 'ROI';
            await sendEmail({
                to: paidUser.email,
                subject: '💰 FluxPay: Payment Sent to Your Bank Account',
                html: `
                    <div style="font-family:sans-serif; max-width:500px; margin:auto; padding:24px;">
                        <h2 style="color:#16c784;">Payment Confirmed! 🎉</h2>
                        <p>Hi <strong>${paidUser.username}</strong>,</p>
                        <p>Your <strong>${request.type}</strong> payment of
                           <strong>₦${request.amount.toLocaleString()}</strong> has been sent to your registered bank account.</p>
                        ${paymentReference ? `<p><strong>Reference:</strong> ${paymentReference}</p>` : ''}
                        ${isROI ? `<p style="background:#f0fdf4; padding:12px; border-radius:8px; border-left:4px solid #16c784;">
                            ✅ Your package has been reset and a new 31-day earning cycle has started automatically!
                        </p>` : `<p style="background:#fff7f0; padding:12px; border-radius:8px; border-left:4px solid #f97316;">
                            📦 This package has now been closed. You can activate a new package anytime with a coupon code.
                        </p>`}
                        <p style="color:#888; font-size:13px;">Thank you for using FluxPay.</p>
                    </div>
                `
            });
        }

        res.json({ message: "Withdrawal marked as paid" });
    } catch (err) {
        console.error("Mark Paid Error:", err);
        res.status(500).json({ message: "Error marking withdrawal as paid" });
    }
};

// 14. Reject Withdrawal
exports.rejectWithdrawal = async (req, res) => {
    try {
        const { id } = req.params;
        const { reason } = req.body;

        const request = await Withdrawal.findById(id);

        if (!request) {
            return res.status(404).json({ message: "Withdrawal request not found" });
        }

        if (request.status === 'paid') {
            return res.status(400).json({ message: "Cannot reject an already paid withdrawal" });
        }

        request.status = 'rejected';
        request.adminNote = reason || "Does not meet FluxPay withdrawal criteria";
        await request.save();

        if (request.packageId) {
            if (request.type === 'ROI') {
                await UserPackage.findByIdAndUpdate(request.packageId, { roiWithdrawn: false });
            } else if (request.type === 'Capital') {
                await UserPackage.findByIdAndUpdate(request.packageId, { capitalWithdrawn: false });
            }
        }

        const rejectedUser = await User.findById(request.userId).select('email username');
        if (rejectedUser) {
            await sendEmail({
                to: rejectedUser.email,
                subject: '❌ FluxPay: Withdrawal Request Update',
                html: `
                    <div style="font-family:sans-serif; max-width:500px; margin:auto; padding:24px;">
                        <h2 style="color:#ef4444;">Withdrawal Not Processed</h2>
                        <p>Hi <strong>${rejectedUser.username}</strong>,</p>
                        <p>Unfortunately your <strong>${request.type}</strong> withdrawal request of
                           <strong>₦${request.amount.toLocaleString()}</strong> could not be processed at this time.</p>
                        <p><strong>Reason:</strong> ${request.adminNote}</p>
                        <p style="background:#fff7f0; padding:12px; border-radius:8px; border-left:4px solid #f97316;">
                            Your withdrawal button has been re-enabled — you can submit a new request once the issue is resolved.
                        </p>
                        <p style="color:#888; font-size:13px;">Contact FluxPay support if you have questions.</p>
                    </div>
                `
            });
        }

        res.json({ message: "Withdrawal rejected" });
    } catch (err) {
        console.error("Reject Withdrawal Error:", err);
        res.status(500).json({ message: "Rejection failed" });
    }
};

// 15. Create Sponsored Post
exports.createSponsoredPost = async (req, res) => {
    try {
        const { title, content, mediaUrl, platform, taskDate } = req.body;

        if (!title || !content || !platform || !taskDate) {
            return res.status(400).json({ message: "Title, content, platform and taskDate are required" });
        }

        const [year, month, day] = taskDate.split('-').map(Number);
        const parsedDate = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));

        const existingPost = await SponsoredPost.findOne({ taskDate: parsedDate });
        if (existingPost) {
            return res.status(400).json({ message: "A sponsored post already exists for this date" });
        }

        const newPost = new SponsoredPost({
            title,
            content,
            mediaUrl: mediaUrl || '',
            platform,
            taskDate: parsedDate,
            status: 'active',
            createdBy: req.user.id
        });

        await newPost.save();
        res.status(201).json({ message: "Sponsored post created successfully", post: newPost });
    } catch (err) {
        console.error("Create Sponsored Post Error:", err);
        res.status(500).json({ message: "Error creating sponsored post" });
    }
};

// 16. Get All Sponsored Posts
exports.getSponsoredPosts = async (req, res) => {
    try {
        const posts = await SponsoredPost.find()
            .populate('createdBy', 'username')
            .sort({ taskDate: -1 });
        res.json(posts);
    } catch (err) {
        console.error("Get Sponsored Posts Error:", err);
        res.status(500).json({ message: "Error fetching sponsored posts" });
    }
};

// 17. Toggle Sponsored Post Status
exports.togglePostStatus = async (req, res) => {
    try {
        const post = await SponsoredPost.findById(req.params.id);

        if (!post) {
            return res.status(404).json({ message: "Post not found" });
        }

        post.status = post.status === 'active' ? 'inactive' : 'active';
        await post.save();

        res.json({ message: `Post ${post.status}`, post });
    } catch (err) {
        console.error("Toggle Post Status Error:", err);
        res.status(500).json({ message: "Error updating post status" });
    }
};

// 18. Delete Sponsored Post
exports.deletePost = async (req, res) => {
    try {
        const post = await SponsoredPost.findByIdAndDelete(req.params.id);
        if (!post) {
            return res.status(404).json({ message: "Post not found" });
        }
        res.json({ message: "Sponsored post deleted successfully" });
    } catch (err) {
        console.error("Delete Post Error:", err);
        res.status(500).json({ message: "Error deleting sponsored post" });
    }
};

// 19. Create Announcement
exports.createAnnouncement = async (req, res) => {
    try {
        const { title, message } = req.body;

        if (!title || !message) {
            return res.status(400).json({ message: "Title and message are required" });
        }

        const announcement = new Announcement({
            title,
            message,
            createdBy: req.user.id
        });

        await announcement.save();
        res.status(201).json({ message: "Announcement posted successfully", announcement });
    } catch (err) {
        console.error("Create Announcement Error:", err);
        res.status(500).json({ message: "Error creating announcement" });
    }
};

// 20. Get All Announcements
exports.getAnnouncements = async (req, res) => {
    try {
        const announcements = await Announcement.find()
            .populate('createdBy', 'username')
            .sort({ createdAt: -1 });
        res.json(announcements);
    } catch (err) {
        console.error("Get Announcements Error:", err);
        res.status(500).json({ message: "Error fetching announcements" });
    }
};

// 21. Delete Announcement
exports.deleteAnnouncement = async (req, res) => {
    try {
        const announcement = await Announcement.findByIdAndDelete(req.params.id);
        if (!announcement) {
            return res.status(404).json({ message: "Announcement not found" });
        }
        res.json({ message: "Announcement deleted successfully" });
    } catch (err) {
        console.error("Delete Announcement Error:", err);
        res.status(500).json({ message: "Error deleting announcement" });
    }
};

// 22. Get All Vendors
exports.getVendors = async (req, res) => {
    try {
        const vendors = await User.find({ role: 'vendor' })
            .select('-password')
            .sort({ createdAt: -1 });
        res.json(vendors);
    } catch (err) {
        console.error("Get Vendors Error:", err);
        res.status(500).json({ message: "Error fetching vendors" });
    }
};

// 23. Create Vendor
exports.createVendor = async (req, res) => {
    try {
        const { username, email, password, whatsappNumber } = req.body;

        if (!username || !email || !password) {
            return res.status(400).json({ message: "Username, email and password are required" });
        }

        const existingUser = await User.findOne({
            $or: [
                { email: { $regex: new RegExp("^" + email.toLowerCase().trim() + "$", "i") } },
                { username: { $regex: new RegExp("^" + username.toLowerCase().trim() + "$", "i") } }
            ]
        });

        if (existingUser) {
            return res.status(400).json({ message: "Username or email already exists" });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const vendor = new User({
            username: username.trim(),
            email: email.toLowerCase().trim(),
            password: hashedPassword,
            whatsappNumber: whatsappNumber ? whatsappNumber.trim() : '',
            role: 'vendor',
            vendorDetails: {
                assignedCoupons: 0,
                redeemedCoupons: 0
            }
        });

        await vendor.save();
        res.status(201).json({ 
            message: "Vendor created successfully", 
            vendor: { id: vendor._id, username: vendor.username } 
        });
    } catch (err) {
        console.error("Create Vendor Error:", err);
        res.status(500).json({ message: "Error creating vendor" });
    }
};

// 24. Edit Vendor
exports.editVendor = async (req, res) => {
    try {
        const { username, email, whatsappNumber } = req.body;
        const vendor = await User.findById(req.params.id);

        if (!vendor || vendor.role !== 'vendor') {
            return res.status(404).json({ message: "Vendor not found" });
        }

        if (username) vendor.username = username.trim();
        if (email) vendor.email = email.toLowerCase().trim();
        if (whatsappNumber) vendor.whatsappNumber = whatsappNumber.trim();

        await vendor.save();
        res.json({ message: "Vendor updated successfully" });
    } catch (err) {
        console.error("Edit Vendor Error:", err);
        res.status(500).json({ message: "Error updating vendor" });
    }
};

// 25. Delete Vendor
exports.deleteVendor = async (req, res) => {
    try {
        const vendor = await User.findById(req.params.id);

        if (!vendor || vendor.role !== 'vendor') {
            return res.status(404).json({ message: "Vendor not found" });
        }

        await User.findByIdAndDelete(req.params.id);
        res.json({ message: "Vendor removed successfully" });
    } catch (err) {
        console.error("Delete Vendor Error:", err);
        res.status(500).json({ message: "Error removing vendor" });
    }
};

// 26. Send Coupon Reminder Emails to Unactivated Users
exports.sendReminderEmails = async (req, res) => {
    try {
        // Find all users who have never activated a package
        const unactivatedUsers = await User.find({
            role: 'user',
            $or: [
                { activePackages: { $exists: false } },
                { activePackages: { $size: 0 } }
            ]
        }).select('email username');

        if (unactivatedUsers.length === 0) {
            return res.json({ message: "No unactivated users found.", sent: 0 });
        }

        let sent = 0;
        let failed = 0;

        for (const user of unactivatedUsers) {
            try {
                await sendEmail({
                    to: user.email,
                    subject: '🚨 Don\'t Miss Out — Activate Your FluxPay Package Now!',
                    fromName: 'FluxPay',
                    html: `
                        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 30px; border-radius: 12px; background: #0d1417; color: #ffffff;">
                            
                            <div style="text-align: center; margin-bottom: 24px;">
                                <h1 style="font-size: 32px; margin: 0; letter-spacing: 4px;">FLUX<span style="color: #00ff87;">PAY</span></h1>
                            </div>

                            <div style="background: rgba(255,59,59,0.08); border: 1px solid rgba(255,59,59,0.3); border-radius: 10px; padding: 16px; text-align: center; margin-bottom: 24px;">
                                <p style="color: #ff6b6b; font-size: 16px; font-weight: 700; margin: 0;">⚠️ Your Account Is Not Yet Active!</p>
                            </div>

                            <h2 style="color: #00ff87; font-size: 22px;">Hi ${user.username}, you're missing out! 😢</h2>
                            
                            <p style="color: #ccc; line-height: 1.8; margin-bottom: 16px;">
                                You created a FluxPay account but you haven't activated a package yet. 
                                While you're waiting, <strong style="color: #fff;">other users are already earning ROI</strong> and getting paid every 31 days!
                            </p>

                            <div style="background: rgba(0,255,135,0.06); border: 1px solid rgba(0,255,135,0.2); border-radius: 10px; padding: 20px; margin-bottom: 24px;">
                                <p style="color: #00ff87; font-weight: 700; margin: 0 0 12px 0; font-size: 15px;">💰 What you're missing:</p>
                                <ul style="color: #ccc; line-height: 2.2; margin: 0; padding-left: 20px;">
                                    <li>Silver Package — Invest ₦100,000 → Earn ₦20,000 ROI in 31 days</li>
                                    <li>Gold Package — Invest ₦200,000 → Earn ₦40,000 ROI in 31 days</li>
                                    <li>Premium Package — Invest ₦350,000 → Earn ₦70,000 ROI in 31 days</li>
                                    <li>Your capital is returned safely after 5 months</li>
                                </ul>
                            </div>

                            <div style="background: #1a2226; border-radius: 10px; padding: 20px; margin-bottom: 24px;">
                                <p style="color: #fff; font-weight: 700; margin: 0 0 14px 0;">🚀 How to get started in 3 easy steps:</p>
                                <div style="display: flex; flex-direction: column; gap: 10px;">
                                    <div style="display: flex; align-items: center; gap: 12px;">
                                        <div style="width: 28px; height: 28px; background: rgba(0,255,135,0.15); border: 1px solid rgba(0,255,135,0.3); border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #00ff87; font-weight: 700; font-size: 13px; flex-shrink: 0;">1</div>
                                        <p style="color: #ccc; margin: 0;">Make payment for your preferred package and <strong style="color: #fff;">DM us on WhatsApp</strong></p>
                                    </div>
                                    <div style="display: flex; align-items: center; gap: 12px;">
                                        <div style="width: 28px; height: 28px; background: rgba(0,255,135,0.15); border: 1px solid rgba(0,255,135,0.3); border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #00ff87; font-weight: 700; font-size: 13px; flex-shrink: 0;">2</div>
                                        <p style="color: #ccc; margin: 0;">Receive your <strong style="color: #fff;">unique coupon code</strong> and activate it on your dashboard</p>
                                    </div>
                                    <div style="display: flex; align-items: center; gap: 12px;">
                                        <div style="width: 28px; height: 28px; background: rgba(0,255,135,0.15); border: 1px solid rgba(0,255,135,0.3); border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #00ff87; font-weight: 700; font-size: 13px; flex-shrink: 0;">3</div>
                                        <p style="color: #ccc; margin: 0;">Complete your <strong style="color: #fff;">daily sponsored task</strong> and watch your ROI grow!</p>
                                    </div>
                                </div>
                            </div>

                            <div style="background: rgba(255,216,77,0.06); border: 1px solid rgba(255,216,77,0.2); border-radius: 10px; padding: 16px; margin-bottom: 24px; text-align: center;">
                                <p style="color: #ffd84d; font-weight: 700; font-size: 15px; margin: 0 0 6px 0;">🔥 People are already receiving ROI!</p>
                                <p style="color: #ccc; font-size: 13px; margin: 0;">Don't be left out. Every day you wait is a day you're not earning.</p>
                            </div>

                            <div style="text-align: center; margin-bottom: 24px;">
                                <a href="https://fluxpay-live.up.railway.app/dashboard" 
                                   style="display: inline-block; background: #00ff87; color: #000; font-weight: 800; font-size: 14px; letter-spacing: 2px; text-decoration: none; padding: 14px 36px; border-radius: 10px; text-transform: uppercase;">
                                    ACTIVATE MY PACKAGE NOW
                                </a>
                            </div>

                            <p style="color: #ccc; line-height: 1.7;">
                                Questions? Simply reply to this email or contact us on WhatsApp and we'll guide you through the process.
                            </p>

                            <p style="color: #ccc; margin-top: 16px;">
                                Don't miss out,<br>
                                <strong style="color: #fff;">The FluxPay Team</strong>
                            </p>

                            <hr style="border: none; border-top: 1px solid #2a3a40; margin: 24px 0;">
                            <p style="color: #555; font-size: 11px; text-align: center;">
                                You received this because you registered on FluxPay. Login at fluxpay-live.up.railway.app
                            </p>
                        </div>
                    `
                });
                sent++;
            } catch (emailErr) {
                console.error(`[REMINDER EMAIL FAILED] ${user.email}:`, emailErr.message);
                failed++;
            }

            // Small delay between emails to avoid rate limiting
            await new Promise(resolve => setTimeout(resolve, 200));
        }

        res.json({ 
            message: `Reminder emails sent successfully! ${sent} sent, ${failed} failed.`,
            sent,
            failed,
            total: unactivatedUsers.length
        });

    } catch (err) {
        console.error("Send Reminder Emails Error:", err);
        res.status(500).json({ message: "Error sending reminder emails" });
    }
};