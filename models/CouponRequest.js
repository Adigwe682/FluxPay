const mongoose = require('mongoose');

// A vendor's request for coupon codes. Admin approves → unique codes
// are generated, assigned to the vendor, and emailed to them.
const couponRequestSchema = new mongoose.Schema({
    vendorId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    packageId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Package',
        required: true
    },
    quantity: {
        type: Number,
        required: true,
        min: 1,
        max: 20
    },
    note: {
        type: String,
        default: '',
        trim: true,
        maxlength: 300
    },
    status: {
        type: String,
        enum: ['pending', 'approved', 'rejected'],
        default: 'pending'
    },
    adminNote: {
        type: String,
        default: '',
        maxlength: 300
    },
    // Filled on approval — the codes the vendor can now share
    codes: [{
        type: String,
        uppercase: true,
        trim: true
    }],
    reviewedAt: {
        type: Date,
        default: null
    }
}, { timestamps: true });

couponRequestSchema.index({ vendorId: 1, status: 1 });

module.exports = mongoose.model('CouponRequest', couponRequestSchema);
