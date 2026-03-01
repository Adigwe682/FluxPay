const mongoose = require('mongoose');

const sponsoredPostSchema = new mongoose.Schema({
    title: { type: String, required: true },
    content: { type: String, required: true },
    mediaUrl: { type: String, default: '' },
    platform: { 
        type: String, 
        enum: ['facebook', 'whatsapp', 'twitter', 'instagram', 'telegram'],
        required: true 
    },
    taskDate: { 
        type: Date, 
        required: true, 
        unique: true  // Enforces one post per day
    },
    status: { 
        type: String, 
        enum: ['active', 'inactive'],
        default: 'active' 
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    }
}, { timestamps: true });

module.exports = mongoose.model('SponsoredPost', sponsoredPostSchema);