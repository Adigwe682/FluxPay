const User = require('../models/User');
const Coupon = require('../models/Coupon');
const Package = require('../models/Package');
const UserPackage = require('../models/UserPackage');
const TaskCompletion = require('../models/TaskCompletion');
const Withdrawal = require('../models/Withdrawal');
const SponsoredPost = require('../models/SponsoredPost');
const Announcement = require('../models/Announcement');

// 1. Get Dashboard Data
exports.getDashboardData = async (req, res) => {
    try {
        const user = await User.findById(req.user.id)
            .select('-password')
            .populate({
                path: 'activePackages',
                populate: { path: 'packageId', select: 'name price' }
            });

        // Get today's date range in UTC — matches how admin saves taskDate
        const now = new Date();
        const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
        const tomorrow = new Date(today);
        tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

        // Get today's sponsored post (may or may not exist — that's fine)
        const todayPost = await SponsoredPost.findOne({
            taskDate: { $gte: today, $lt: tomorrow },
            status: 'active'
        });

        // Get active announcements
        const announcements = await Announcement.find({ status: 'active' })
            .sort({ createdAt: -1 })
            .limit(5);

        // Check which packages have completed today's task
        const taskStatuses = {};
        if (user.activePackages.length > 0) {
            for (const pkg of user.activePackages) {
                const completion = await TaskCompletion.findOne({
                    userId: user._id,
                    userPackageId: pkg._id,
                    taskDate: { $gte: today, $lt: tomorrow }
                });
                taskStatuses[pkg._id] = !!completion;
            }
        }

        res.json({
            user,
            todayPost,   // null if admin hasn't posted — frontend handles this gracefully
            announcements,
            taskStatuses
        });
    } catch (err) {
        console.error("Get Dashboard Data Error:", err);
        res.status(500).json({ message: "Error fetching dashboard data" });
    }
};

// 2. Activate Package
exports.activatePackage = async (req, res) => {
    try {
        const { code } = req.body;

        if (!code) {
            return res.status(400).json({ message: "Coupon code is required" });
        }

        const coupon = await Coupon.findOne({
            code: code.toUpperCase().trim(),
            isUsed: false,
            status: 'active'
        }).populate('packageId');

        if (!coupon) {
            return res.status(400).json({ message: "Invalid or already used coupon code" });
        }

        if (!coupon.packageId) {
            return res.status(400).json({ message: "Package linked to this coupon no longer exists" });
        }

        const pkg = coupon.packageId;
        const user = await User.findById(req.user.id);

        // Calculate daily earning
        const roiAmount = (pkg.price * pkg.roiPercent) / 100;
        const dailyEarning = roiAmount / pkg.roiDurationDays;

        // Capital unlock date (4 months from now)
        const capitalUnlockDate = new Date();
        capitalUnlockDate.setMonth(capitalUnlockDate.getMonth() + pkg.capitalLockMonths);

        // Create UserPackage document
        // daysCompleted starts at 1 — activation day counts as day 1
        const userPackage = new UserPackage({
            userId: user._id,
            packageId: pkg._id,
            couponId: coupon._id,
            capitalAmount: pkg.price,
            roiPercent: pkg.roiPercent,
            dailyEarning: parseFloat(dailyEarning.toFixed(2)),
            activationDate: new Date(),
            capitalUnlockDate,
            daysCompleted: 1,       // day counter starts at 1
            tasksCompleted: 0,      // task counter starts at 0
            roiAccrued: 0,
            status: 'active'
        });

        await userPackage.save();

        // Update user
        user.activePackages.push(userPackage._id);
        user.lockedCapital += pkg.price;
        await user.save();

        // Mark coupon as used
        coupon.isUsed = true;
        coupon.usedBy = user._id;
        coupon.usedAt = new Date();
        await coupon.save();

        // Update vendor redeemed count
        if (coupon.vendorId) {
            await User.findByIdAndUpdate(coupon.vendorId, {
                $inc: { 'vendorDetails.redeemedCoupons': 1 }
            });
        }

        res.json({
            message: `${pkg.name} Package Activated! Your 31-day cycle starts now.`,
            package: userPackage
        });
    } catch (err) {
        console.error("Activate Package Error:", err);
        res.status(500).json({ message: "Activation failed. Please contact support." });
    }
};

// 3. Complete Daily Task
// ─────────────────────────────────────────────────────────────────
// NEW RULES:
//   - Complete Task button only appears when sponsored post exists
//   - Clicking it increments tasksCompleted and adds earnings
//   - daysCompleted is handled automatically by the cron job (midnight)
//   - ROI unlocks when daysCompleted reaches 31 (not tasksCompleted)
// ─────────────────────────────────────────────────────────────────
exports.completeTask = async (req, res) => {
    try {
        const { userPackageId } = req.body;

        if (!userPackageId) {
            return res.status(400).json({ message: "Package ID is required" });
        }

        // Verify the package belongs to this user and is active
        const userPackage = await UserPackage.findOne({
            _id: userPackageId,
            userId: req.user.id,
            status: 'active'
        });

        if (!userPackage) {
            return res.status(404).json({ message: "Active package not found" });
        }

        // Today's date range in UTC — matches how admin saves taskDate
        const now = new Date();
        const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
        const tomorrow = new Date(today);
        tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

        // ── REQUIRE A SPONSORED POST TO COMPLETE TASK ──
        const todayPost = await SponsoredPost.findOne({
            taskDate: { $gte: today, $lt: tomorrow },
            status: 'active'
        });

        if (!todayPost) {
            return res.status(400).json({ message: "No sponsored post available today. Check back tomorrow." });
        }

        // Check not already completed today for this package
        const taskToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
        const taskTomorrow = new Date(taskToday);
        taskTomorrow.setUTCDate(taskTomorrow.getUTCDate() + 1);

        const alreadyDone = await TaskCompletion.findOne({
            userId: req.user.id,
            userPackageId,
            taskDate: { $gte: taskToday, $lt: taskTomorrow }
        });

        if (alreadyDone) {
            return res.status(400).json({ message: "Today's task already completed for this package" });
        }

        const earnedAmount = userPackage.dailyEarning;

        // Record task completion
        const taskCompletion = new TaskCompletion({
            userId: req.user.id,
            userPackageId,
            sponsoredPostId: todayPost._id,
            taskDate: today,
            earnedAmount
        });

        await taskCompletion.save();

        // Only increment tasksCompleted and roiAccrued — daysCompleted is handled by cron
        userPackage.tasksCompleted += 1;
        userPackage.roiAccrued += earnedAmount;
        await userPackage.save();

        // Update user balance
        await User.findByIdAndUpdate(req.user.id, {
            $inc: { balance: earnedAmount }
        });

        res.json({
            message: `Task complete! You earned ₦${earnedAmount.toLocaleString()} today. Tasks: ${userPackage.tasksCompleted}/31`,
            tasksCompleted: userPackage.tasksCompleted,
            daysCompleted: userPackage.daysCompleted,
            roiAccrued: userPackage.roiAccrued,
            earnedToday: earnedAmount
        });

    } catch (err) {
        console.error("Complete Task Error:", err);
        res.status(500).json({ message: "Error completing task" });
    }
};

// 4. Withdraw ROI (31-Day Guard — based on daysCompleted, not tasksCompleted)
exports.withdrawProfit = async (req, res) => {
    try {
        const { userPackageId } = req.body;

        if (!userPackageId) {
            return res.status(400).json({ message: "Package ID is required" });
        }

        const userPackage = await UserPackage.findOne({
            _id: userPackageId,
            userId: req.user.id
        });

        if (!userPackage) {
            return res.status(404).json({ message: "Package not found" });
        }

        // ROI unlocks when 31 calendar days have passed (daysCompleted), not task count
        if ((userPackage.daysCompleted || 0) < 31) {
            return res.status(400).json({
                message: `ROI locked. ${userPackage.daysCompleted || 0}/31 days completed. Keep going!`
            });
        }

        if (userPackage.roiWithdrawn) {
            return res.status(400).json({ message: "ROI already withdrawn for this package" });
        }

        if (userPackage.roiAccrued <= 0) {
            return res.status(400).json({ message: "No ROI available to withdraw" });
        }

        const user = await User.findById(req.user.id);

        const request = new Withdrawal({
            userId: user._id,
            packageId: userPackage._id,
            amount: userPackage.roiAccrued,
            type: 'ROI',
            bankDetails: {
                bankName: user.bankDetails?.bankName,
                accountNumber: user.bankDetails?.accountNumber,
                accountName: user.bankDetails?.accountName
            }
        });

        await request.save();

        userPackage.roiWithdrawn = true;
        await userPackage.save();

        res.json({ message: "ROI withdrawal request submitted successfully!" });
    } catch (err) {
        console.error("Withdraw Profit Error:", err);
        res.status(500).json({ message: "ROI withdrawal failed" });
    }
};

// 5. Withdraw Capital (4-Month Guard)
exports.withdrawCapital = async (req, res) => {
    try {
        const { userPackageId } = req.body;

        if (!userPackageId) {
            return res.status(400).json({ message: "Package ID is required" });
        }

        const userPackage = await UserPackage.findOne({
            _id: userPackageId,
            userId: req.user.id
        });

        if (!userPackage) {
            return res.status(404).json({ message: "Package not found" });
        }

        if (userPackage.capitalWithdrawn) {
            return res.status(400).json({ message: "Capital already withdrawn for this package" });
        }

        const now = new Date();
        if (now < new Date(userPackage.capitalUnlockDate)) {
            const daysRemaining = Math.ceil(
                (new Date(userPackage.capitalUnlockDate) - now) / (1000 * 60 * 60 * 24)
            );
            return res.status(400).json({
                message: `Capital locked. ${daysRemaining} days remaining until maturity.`
            });
        }

        const user = await User.findById(req.user.id);

        const request = new Withdrawal({
            userId: user._id,
            packageId: userPackage._id,
            amount: userPackage.capitalAmount,
            type: 'Capital',
            bankDetails: {
                bankName: user.bankDetails?.bankName,
                accountNumber: user.bankDetails?.accountNumber,
                accountName: user.bankDetails?.accountName
            }
        });

        await request.save();

        userPackage.capitalWithdrawn = true;
        await userPackage.save();

        res.json({ message: "Capital release request submitted successfully!" });
    } catch (err) {
        console.error("Withdraw Capital Error:", err);
        res.status(500).json({ message: "Capital withdrawal failed" });
    }
};

// 6. Get Profile
exports.getProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user.id)
            .select('-password')
            .populate({
                path: 'activePackages',
                populate: { path: 'packageId', select: 'name price' }
            });

        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        res.json(user);
    } catch (err) {
        console.error("Get Profile Error:", err);
        res.status(500).json({ message: "Error fetching profile" });
    }
};

// 7. Update Bank Details
exports.updateBankDetails = async (req, res) => {
    try {
        const { bankName, accountNumber, accountName } = req.body;

        // Sanitize inputs
        const cleanBankName = (bankName || '').trim();
        const cleanAccountNumber = (accountNumber || '').replace(/\D/g, '');  // digits only
        const cleanAccountName = (accountName || '').trim();

        if (!cleanBankName || !cleanAccountNumber || !cleanAccountName) {
            return res.status(400).json({ message: "All bank details are required" });
        }

        if (cleanAccountNumber.length < 10 || cleanAccountNumber.length > 10) {
            return res.status(400).json({ message: "Account number must be exactly 10 digits" });
        }

        if (cleanAccountName.length < 3) {
            return res.status(400).json({ message: "Account name is too short" });
        }

        await User.findByIdAndUpdate(req.user.id, {
            bankDetails: {
                bankName: cleanBankName,
                accountNumber: cleanAccountNumber,
                accountName: cleanAccountName
            }
        });

        res.json({ message: "Bank details updated successfully" });
    } catch (err) {
        console.error("Update Bank Details Error:", err);
        res.status(500).json({ message: "Error updating bank details" });
    }
};

// 8. Get Withdrawal History
exports.getWithdrawalHistory = async (req, res) => {
    try {
        const withdrawals = await Withdrawal.find({ userId: req.user.id })
            .sort({ createdAt: -1 });

        res.json(withdrawals);
    } catch (err) {
        console.error("Get Withdrawal History Error:", err);
        res.status(500).json({ message: "Error fetching withdrawal history" });
    }
};