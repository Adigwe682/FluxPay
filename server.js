const express = require('express');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const { startCronJobs } = require('./cronJobs');

// Load environment variables
dotenv.config();

const app = express();

// ── MIDDLEWARE ──
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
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

// ── ADMIN — SECRET URL (set ADMIN_PATH in .env) ──
// e.g. ADMIN_PATH=8046b0971cf2  →  yoursite.com/8046b0971cf2
// Anyone visiting /admin gets a 404
app.get('/admin', (req, res) => {
    res.status(404).json({ message: 'Route not found' });
});

app.get(`/${process.env.ADMIN_PATH || '8046b0971cf2'}`, (req, res) => {
    res.sendFile(path.join(__dirname, 'views', 'admin.html'));
});

// ── 404 HANDLER ──
app.use((req, res) => {
    res.status(404).json({ message: 'Route not found' });
});

// ── START SERVER ──
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`🚀 FluxPay Server running at http://localhost:${PORT}`);
});