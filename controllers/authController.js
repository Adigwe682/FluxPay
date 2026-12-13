const User = require('../models/User'); 
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

// --- HELPER: SEND EMAIL VIA BREVO HTTP API (plain fetch) ---
async function sendEmail({ to, subject, html, fromName = 'FluxPay' }) {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
            'api-key': process.env.BREVO_API_KEY
        },
        body: JSON.stringify({
            sender: { name: fromName, email: process.env.EMAIL_USER },
            to: [{ email: to }],
            subject: subject,
            htmlContent: html
        })
    });

    if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Brevo API error');
    }

    return response.json();
}

// --- LOGIN LOGIC ---
exports.login = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ message: "Please enter your credentials" });
        }

        // Exact match on the stored lowercase form — no regex built from user input
        const foundUser = await User.findOne({ 
            email: email.toLowerCase().trim()
        });

        if (!foundUser) {
            return res.status(401).json({ message: "Invalid email or password" });
        }

        const isMatch = await bcrypt.compare(password, foundUser.password);
        if (!isMatch) {
            return res.status(401).json({ message: "Invalid email or password" });
        }

        const token = jwt.sign(
            { id: foundUser._id, role: foundUser.role },
            process.env.JWT_SECRET,
            { expiresIn: '1d' }
        );

        res.json({
            token,
            user: {
                id: foundUser._id,
                username: foundUser.username,
                role: foundUser.role
            },
            // Only admins receive the secret panel URL — keeps it hidden from everyone else
            ...(foundUser.role === 'admin' && process.env.ADMIN_PATH
                ? { adminPath: '/' + process.env.ADMIN_PATH }
                : {})
        });

    } catch (err) {
        console.error("Login Error:", err);
        res.status(500).json({ message: "Server error during login" });
    }
};

// --- REGISTER LOGIC ---
exports.register = async (req, res) => {
    try {
        const { username, email, password, whatsappNumber, fullName } = req.body;

        if (!username || !email || !password) {
            return res.status(400).json({ message: "All fields are required" });
        }

        // Case-insensitive uniqueness check via collation — no regex from user input
        const existingUser = await User.findOne({ 
            $or: [
                { email: email.toLowerCase().trim() },
                { username: username.trim() }
            ] 
        }).collation({ locale: 'en', strength: 2 });

        if (existingUser) {
            return res.status(400).json({ message: "Username or Email already exists" });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const newUser = new User({
            username: username.trim(),
            email: email.toLowerCase().trim(),
            fullName: fullName ? fullName.trim().slice(0, 80) : '',
            password: hashedPassword,
            whatsappNumber: whatsappNumber ? whatsappNumber.trim() : '',
            balance: 0,
            lockedCapital: 0,
            activePackages: []
        });

        await newUser.save();

        // Send welcome email
        try {
            await sendEmail({
                to: newUser.email,
                subject: 'Welcome to FluxPay!',
                fromName: 'FluxPay',
                html: `
                    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 30px; border-radius: 12px; background: #0d1417; color: #ffffff;">
                        <div style="text-align: center; margin-bottom: 30px;">
                            <h1 style="font-size: 32px; margin: 0;">FLUX<span style="color: #00ff87;">PAY</span></h1>
                        </div>
                        <h2 style="color: #00ff87;">Welcome, ${newUser.username}! 🎉</h2>
                        <p style="color: #ccc; line-height: 1.7;">Your FluxPay account has been created successfully. You are now part of a platform designed to help your money work for you.</p>
                        <div style="background: #1a2226; border-radius: 10px; padding: 20px; margin: 24px 0; border-left: 4px solid #00ff87;">
                            <p style="margin: 0; color: #ccc;">Here is how FluxPay works:</p>
                            <ul style="color: #ccc; line-height: 2; margin-top: 10px;">
                                <li>Activate a package using your coupon code</li>
                                <li>Complete daily sponsored tasks to earn ROI</li>
                                <li>Withdraw your earnings after 31 days</li>
                                <li>Get your capital back after 5 months</li>
                            </ul>
                        </div>
                        <p style="color: #ccc;">If you have any questions, simply reply to this email and we will be happy to help.</p>
                        <p style="color: #ccc;">Welcome aboard,<br><strong style="color: #fff;">The FluxPay Team</strong></p>
                        <hr style="border: none; border-top: 1px solid #2a3a40; margin: 24px 0;">
                        <p style="color: #666; font-size: 11px; text-align: center;">You received this email because you created a FluxPay account. If this was not you, please ignore this email.</p>
                    </div>
                `
            });
        } catch (emailErr) {
            console.error('[WELCOME EMAIL ERROR]', emailErr.message);
            // Never fail registration because of email error
        }

        res.status(201).json({ message: "Account created successfully! Welcome to FluxPay." });

    } catch (err) {
        console.error("Register Error:", err);
        res.status(500).json({ message: "Error creating account" });
    }
};

// --- FORGOT PASSWORD LOGIC ---
exports.forgotPassword = async (req, res) => {
    try {
        const { email } = req.body;

        if (!email) {
            return res.status(400).json({ message: "Please provide an email address" });
        }

        const user = await User.findOne({ 
            email: email.toLowerCase().trim()
        });

        if (!user) {
            return res.json({ message: "If this email exists, a temporary password has been sent" });
        }

        const tempPassword = crypto.randomBytes(4).toString('hex');

        // Send the email BEFORE saving the new password. If delivery fails the
        // user's existing password stays valid — never lock them out silently.
        try {
            await sendEmail({
                to: user.email,
                subject: 'Your FluxPay Temporary Password',
                fromName: 'FluxPay Support',
                html: `
                    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; border: 1px solid #eee; padding: 20px; border-radius: 10px;">
                        <h2 style="color: #00d094; text-align: center;">FLUXPAY</h2>
                        <p>Hello <strong>${user.username}</strong>,</p>
                        <p>You requested a password reset. Here is your temporary password:</p>
                        <div style="background: #f4f4f4; padding: 15px; font-size: 24px; text-align: center; letter-spacing: 4px; font-weight: bold; color: #333; margin: 20px 0;">
                            ${tempPassword}
                        </div>
                        <p><strong>Note:</strong> Log in with this password and change it immediately in your Profile Settings for security.</p>
                        <hr style="border: none; border-top: 1px solid #eee;">
                        <p style="color: #888; font-size: 12px; text-align: center;">If you did not request this, please ignore this email.</p>
                    </div>
                `
            });
        } catch (emailErr) {
            console.error('[FORGOT PASSWORD EMAIL ERROR]', emailErr.message);
            // Email failed — keep the current password and tell the user honestly
            return res.status(502).json({ message: "Could not send the reset email right now. Please try again in a few minutes." });
        }

        const salt = await bcrypt.genSalt(10);
        user.password = await bcrypt.hash(tempPassword, salt);
        await user.save();

        res.json({ message: "If this email exists, a temporary password has been sent" });

    } catch (err) {
        console.error("Forgot Password Error:", err);
        res.status(500).json({ message: "Error processing request or sending email" });
    }
};

// --- CHANGE PASSWORD LOGIC ---
exports.changePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({ message: "All fields are required" });
        }

        if (newPassword.length < 6) {
            return res.status(400).json({ message: "New password must be at least 6 characters" });
        }

        const user = await User.findById(req.user.id);
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        const isMatch = await bcrypt.compare(currentPassword, user.password);
        if (!isMatch) {
            return res.status(401).json({ message: "Current password is incorrect" });
        }

        const salt = await bcrypt.genSalt(10);
        user.password = await bcrypt.hash(newPassword, salt);
        await user.save();

        res.json({ message: "Password changed successfully" });

    } catch (err) {
        console.error("Change Password Error:", err);
        res.status(500).json({ message: "Server error changing password" });
    }
};