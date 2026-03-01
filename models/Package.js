const mongoose = require('mongoose');

const packageSchema = new mongoose.Schema({
    name: { type: String, required: true },
    price: { type: Number, required: true },
    roiPercent: { type: Number, default: 50 },
    roiDurationDays: { type: Number, default: 31 },
    capitalLockMonths: { type: Number, default: 4 },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' }
}, { timestamps: true });

module.exports = mongoose.model('Package', packageSchema);