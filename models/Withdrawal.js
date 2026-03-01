const mongoose = require('mongoose');

const withdrawalSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    packageId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'UserPackage',
        required: true
    },
    amount: {
        type: Number,
        required: true
    },
    type: {
        type: String,
        enum: ['ROI', 'Capital'],
        required: true
    },
    status: {
        type: String,
        enum: ['pending', 'approved', 'rejected', 'paid'],
        default: 'pending'
    },
    bankDetails: {
        bankName: String,
        accountName: String,
        accountNumber: String
    },
    adminNote: {
        type: String,
        default: ''
    },
    paymentReference: {
        type: String,
        default: ''
    }
}, { timestamps: true });

module.exports = mongoose.model('Withdrawal', withdrawalSchema);