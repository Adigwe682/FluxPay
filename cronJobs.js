const cron = require('node-cron');
const UserPackage = require('./models/UserPackage');

// ─────────────────────────────────────────────────────────────────
// MIDNIGHT CRON JOB — Auto-advance day counter for all active packages
//
// Runs every day at midnight (00:00) Africa/Lagos.
// For every active package:
//   - Increments daysCompleted by the number of Lagos days elapsed
//     since it was last advanced (idempotent catch-up)
//   - If daysCompleted reaches 31 → marks package as 'completed' (ROI unlocked)
//
// The catch-up matters on free hosting (Render sleeps with inactivity):
// if the server was asleep across midnight, the next boot or wake
// advances the counter correctly instead of losing the user's day.
// ─────────────────────────────────────────────────────────────────

// Lagos is UTC+1 with no daylight saving — simple and reliable.
const LAGOS_OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 86400000;

function lagosDayNumber(date) {
    return Math.floor((date.getTime() + LAGOS_OFFSET_MS) / DAY_MS);
}

async function advanceDays() {
    const today = lagosDayNumber(new Date());
    const activePackages = await UserPackage.find({ status: 'active' });

    let advanced = 0;
    let unlocked = 0;

    for (const pkg of activePackages) {
        const last = pkg.lastAdvancedAt || pkg.activationDate;
        const elapsed = today - lagosDayNumber(last);

        // Already ticked today (or activated today) — nothing to do
        if (elapsed <= 0) continue;

        const newDays = (pkg.daysCompleted || 0) + elapsed;
        const update = { daysCompleted: newDays, lastAdvancedAt: new Date() };

        if (newDays >= 31) {
            update.status = 'completed';
            update.roiUnlockDate = new Date();
            unlocked++;
        }

        await UserPackage.findByIdAndUpdate(pkg._id, update);
        advanced++;
    }

    if (advanced > 0 || unlocked > 0) {
        console.log(`[CRON] ✅ Advanced ${advanced} packages. ${unlocked} packages unlocked ROI.`);
    }
    return { advanced, unlocked };
}

function startCronJobs() {
    // Catch-up on boot: recover any midnights missed while the server was asleep
    advanceDays()
        .then(r => {
            if (r.advanced > 0) console.log('[CRON] ✅ Boot catch-up complete.');
        })
        .catch(err => console.error('[CRON] ❌ Boot catch-up error:', err.message));

    cron.schedule('0 0 * * *', async () => {
        console.log('[CRON] Running midnight day counter advancement...');
        try {
            await advanceDays();
        } catch (err) {
            console.error('[CRON] ❌ Day counter error:', err.message);
        }
    }, {
        timezone: 'Africa/Lagos'   // Nigerian time
    });

    console.log('[CRON] ✅ Midnight day counter job scheduled (Africa/Lagos timezone)');
}

module.exports = { startCronJobs, advanceDays };
