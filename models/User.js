const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
    username: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true },
    fullName: { type: String, default: '' }, // shown on subscription receipts
    password: { type: String, required: true },
    role: { type: String, enum: ['user', 'vendor', 'admin'], default: 'user' },
    whatsappNumber: String,
    balance: { type: Number, default: 0 }, // ROI balance (withdrawable after 31 task days)
    lockedCapital: { type: Number, default: 0 }, // Capital locked for 4 months
    bankDetails: {
        bankName: String,
        accountNumber: String,
        accountName: String
    },
    activePackages: [{ 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'UserPackage' 
    }],
    // Only relevant when role is 'vendor'
    vendorDetails: {
        assignedCoupons: { type: Number, default: 0 },
        redeemedCoupons: { type: Number, default: 0 }
    }
}, { timestamps: true });

module.exports = mongoose.model('User', UserSchema);