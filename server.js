const express = require('express');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const helmet = require('helmet');
const { startCronJobs } = require('./cronJobs');

// Load environment variables
dotenv.config();

const app = express();

// ── SECURITY HEADERS (helmet) ──
// Views use inline scripts/styles and Google Fonts; media can be external URLs.
// scriptSrcAttr must allow 'unsafe-inline': the views are built around inline
// onclick/oninput handlers (script-src already allows inline <script> blocks, so
// this does not weaken the policy — input is escaped at render time).
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'"],
            scriptSrcAttr: ["'unsafe-inline'"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
            fontSrc: ["'self'", "https://fonts.gstatic.com"],
            imgSrc: ["'self'", "data:", "https:"],
            connectSrc: ["'self'"],
            objectSrc: ["'none'"],
            // Test mode allows the local mobile-audit harness to embed pages
            // in an iframe; production keeps frame-ancestors locked down.
            frameAncestors: process.env.NODE_ENV === 'test' ? ["'self'"] : ["'none'"],
            baseUri: ["'self'"],
            formAction: ["'self'"]
        }
    },
    crossOriginResourcePolicy: { policy: "cross-origin" }
}));

// Behind Render's proxy — required for correct client IPs (rate limiting)
app.set('trust proxy', 1);

// ── MIDDLEWARE ──
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// API responses must never be revalidated (ETag 304s break fetch() callers
// — res.ok is false for 304, which silently aborted admin loaders).
app.use('/api', (req, res, next) => {
    delete req.headers['if-none-match'];
    delete req.headers['if-modified-since'];
    res.set('Cache-Control', 'no-store');
    res.set('Pragma', 'no-cache');
    next();
});

app.use(express.static(path.join(__dirname, 'public')));

// ── DATABASE CONNECTION ──
mongoose.connect(process.env.MONGO_URI)
    .then(() => {
        console.log('✅ Connected to FluxPay Database');
        startCronJobs(); // Start midnight day counter after DB is ready
    })
    .catch(err => {
        console.error('❌ Database connection error:', err);
        process.exit(1); // Stop server if DB fails
    });

// ── API ROUTES ──
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/dashboard', require('./routes/dashboardRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));
app.use('/api/vendors', require('./routes/vendorRoutes'));

// ── VIEW ROUTES ──
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'views', 'login.html'));
});

app.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, 'views', 'login.html'));
});

app.get('/register', (req, res) => {
    res.sendFile(path.join(__dirname, 'views', 'register.html'));
});

app.get('/dashboard', (req, res) => {
    res.sendFile(path.join(__dirname, 'views', 'dashboard.html'));
});

// Vendor application form + vendor dashboard.
// '/vendor.html' too, so the same link works on Netlify's file-based host.
app.get(['/vendor', '/vendor.html'], (req, res) => {
    res.sendFile(path.join(__dirname, 'views', 'vendor.html'));
});

app.get(['/become-a-vendor', '/vendor-register'], (req, res) => {
    res.sendFile(path.join(__dirname, 'views', 'vendor-register.html'));
});

// ── ADMIN — SECRET URL (set ADMIN_PATH in .env) ──
// e.g. ADMIN_PATH=a8f3k29d01bc  →  yoursite.com/a8f3k29d01bc
// Anyone visiting /admin gets a 404. If ADMIN_PATH is unset, the admin
// panel is completely disabled (no hardcoded fallback — repo is public).
app.get('/admin', (req, res) => {
    res.status(404).json({ message: 'Route not found' });
});

if (process.env.ADMIN_PATH) {
    app.get(`/${process.env.ADMIN_PATH}`, (req, res) => {
        res.sendFile(path.join(__dirname, 'views', 'admin.html'));
    });
} else {
    console.warn('⚠️ ADMIN_PATH not set — admin panel disabled');
}

// ── 404 HANDLER ──
app.use((req, res) => {
    res.status(404).json({ message: 'Route not found' });
});

// ── START SERVER ──
const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 FluxPay Server running on port ${PORT}`);
});