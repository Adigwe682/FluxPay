const mongoose = require('mongoose');

const taskCompletionSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    userPackageId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'UserPackage',
        required: true
    },
    sponsoredPostId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'SponsoredPost',
        default: null   // null = no sponsored post was available that day
    },
    taskDate: { type: Date, required: true },
    earnedAmount: { type: Number, required: true, default: 0 },  // 0 if no post, dailyEarning if post existed
    completedAt: { type: Date, default: Date.now }
}, { timestamps: true });

// Prevents a user from completing the same task twice
// for the same package on the same day
taskCompletionSchema.index(
    { userId: 1, userPackageId: 1, taskDate: 1 },
    { unique: true }
);

module.exports = mongoose.model('TaskCompletion', taskCompletionSchema);