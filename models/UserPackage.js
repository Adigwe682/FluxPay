const mongoose = require('mongoose');

const userPackageSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    packageId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Package',
        required: true
    },
    couponId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Coupon',
        required: true
    },
    // Snapshot of package details at time of activation
    // In case admin edits the package later, this preserves original terms
    capitalAmount: { type: Number, required: true },
    roiPercent: { type: Number, required: true },
    dailyEarning: { type: Number, required: true }, // capitalAmount * roiPercent / 100 / 31
    
    activationDate: { type: Date, default: Date.now },
    
    // ROI tracking
    daysCompleted: { type: Number, default: 1 },    // auto-advances every midnight via cron
    lastAdvancedAt: { type: Date, default: null },  // last time daysCompleted was ticked (idempotent catch-up)
    tasksCompleted: { type: Number, default: 0 },   // only increments when user completes a task
    roiAccrued: { type: Number, default: 0 },
    roiWithdrawn: { type: Boolean, default: false },
    roiUnlockDate: { type: Date, default: null },   // set when daysCompleted hits 31
    
    // Capital tracking
    capitalUnlockDate: { type: Date, required: true }, // activationDate + 4 months
    capitalWithdrawn: { type: Boolean, default: false },
    
    status: {
        type: String,
        enum: ['active', 'completed', 'cancelled'],
        default: 'active'
    }
}, { timestamps: true });

module.exports = mongoose.model('UserPackage', userPackageSchema);