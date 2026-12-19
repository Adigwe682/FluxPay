const mongoose = require('mongoose');

// Someone who applied to become a FluxPay vendor through the public
// form. Admin approves or rejects it; approval creates/upgrades the
// actual vendor User account.
const vendorApplicationSchema = new mongoose.Schema({
    fullName: {
        type: String,
        required: true,
        trim: true,
        maxlength: 80
    },
    email: {
        type: String,
        required: true,
        lowercase: true,
        trim: true
    },
    whatsappNumber: {
        type: String,
        default: '',
        trim: true,
        maxlength: 25
    },
    reason: {
        type: String,
        default: '',
        trim: true,
        maxlength: 500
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
    reviewedAt: {
        type: Date,
        default: null
    },
    // Set when approval creates or upgrades the vendor account, so the
    // same application can never create two accounts.
    processedUserId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    }
}, { timestamps: true });

vendorApplicationSchema.index({ email: 1, status: 1 });

module.exports = mongoose.model('VendorApplication', vendorApplicationSchema);
