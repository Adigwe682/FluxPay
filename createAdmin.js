const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./models/User');
require('dotenv').config();

// Usage: ADMIN_EMAIL=... ADMIN_PASSWORD=... node createAdmin.js
// Credentials MUST come from .env — no hardcoded passwords (repo is public).
const EMAIL = process.env.ADMIN_EMAIL;
const PASSWORD = process.env.ADMIN_PASSWORD;

const createAdmin = async () => {
    try {
        if (!EMAIL || !PASSWORD) {
            console.error('ERROR: ADMIN_EMAIL and ADMIN_PASSWORD must be set in .env');
            console.error('Generate a password: node -e "console.log(require(\'crypto\').randomBytes(12).toString(\'base64url\'))"');
            process.exit(1);
        }
        if (PASSWORD.length < 10) {
            console.error('ERROR: ADMIN_PASSWORD must be at least 10 characters');
            process.exit(1);
        }

        await mongoose.connect(process.env.MONGO_URI);

        const adminExists = await User.findOne({ email: EMAIL.toLowerCase() });
        if (adminExists) {
            console.log('Admin already exists:', adminExists.email);
            process.exit();
        }

        const hashedPassword = await bcrypt.hash(PASSWORD, 12);

        const admin = new User({
            username: 'FluxPayAdmin',
            email: EMAIL.toLowerCase(),
            password: hashedPassword,
            role: 'admin',
            balance: 0,
            lockedCapital: 0
        });

        await admin.save();
        console.log('Admin account created:', EMAIL);
        process.exit();
    } catch (err) {
        console.error(err);
        process.exit(1);
    }
};

createAdmin();
