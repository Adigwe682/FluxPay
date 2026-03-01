const cron = require('node-cron');
const UserPackage = require('./models/UserPackage');

// ─────────────────────────────────────────────────────────────────
// MIDNIGHT CRON JOB — Auto-advance day counter for all active packages
//
// Runs every day at midnight (00:00)
// For every active package:
//   - Increments daysCompleted by 1
//   - If daysCompleted reaches 31 → marks package as 'completed' (ROI unlocked)
//   - If daysCompleted reaches 31 again after reset → same thing
//
// This means the user's day counter ticks forward automatically
// regardless of whether they completed a task or a sponsored post existed.
// ─────────────────────────────────────────────────────────────────

function startCronJobs() {
    cron.schedule('0 0 * * *', async () => {
        console.log('[CRON] Running midnight day counter advancement...');

        try {
            // Get all active packages
            const activePackages = await UserPackage.find({ status: 'active' });

            let advanced = 0;
            let unlocked = 0;

            for (const pkg of activePackages) {
                const newDays = (pkg.daysCompleted || 0) + 1;

                const update = { daysCompleted: newDays };

                // If day counter just hit 31 — ROI is now unlocked
                if (newDays >= 31) {
                    update.status = 'completed';
                    update.roiUnlockDate = new Date();
                    unlocked++;
                }

                await UserPackage.findByIdAndUpdate(pkg._id, update);
                advanced++;
            }

            console.log(`[CRON] ✅ Advanced ${advanced} packages. ${unlocked} packages unlocked ROI.`);
        } catch (err) {
            console.error('[CRON] ❌ Day counter error:', err.message);
        }
    }, {
        timezone: 'Africa/Lagos'   // Nigerian time
    });

    console.log('[CRON] ✅ Midnight day counter job scheduled (Africa/Lagos timezone)');
}

module.exports = { startCronJobs };