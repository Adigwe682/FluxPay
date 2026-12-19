const User = require('../models/User'); 
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { emailTemplate, p, box, li, muted, APP_URL } = require('../utils/emailTemplate');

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
                html: emailTemplate({
                    heading: `Welcome, ${newUser.username}! 🎉`,
                    content: `
                        ${p('Your FluxPay account has been created successfully. You are now part of a platform designed to help your money work for you.')}
                        ${box(`
                            <p style="margin:0 0 10px; font-size:14px; color:#8fa6ad;">Here is how FluxPay works:</p>
                            <ul style="margin:0; padding-left:18px;">
                                ${li('Activate a package using your coupon code')}
                                ${li('Complete daily sponsored tasks to earn ROI')}
                                ${li('Withdraw your earnings after 31 days')}
                                ${li('Get your capital back after 5 months')}
                            </ul>
                        `)}
                        ${p('If you have any questions, simply reply to this email and we will be happy to help.')}
                        ${muted('Welcome aboard,<br><strong style="color:#c9d6da;">The FluxPay Team</strong>')}
                    `,
                    cta: { label: 'Log in to your dashboard', url: APP_URL },
                    footer: 'You received this email because you created a FluxPay account. If this was not you, please ignore this email.'
                })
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
                html: emailTemplate({
                    heading: 'Your temporary password 🔐',
                    content: `
                        ${p(`Hello <strong style="color:#ffffff;">${user.username}</strong>,`)}
                        ${p('You requested a password reset for your FluxPay account. Here is your temporary password:')}
                        <div style="background:#0a1013; border:1px dashed #00ff87; border-radius:10px; padding:18px; text-align:center; font-size:26px; letter-spacing:6px; font-weight:bold; color:#ffffff; font-family:'Courier New',Courier,monospace; margin:16px 0 20px;">
                            ${tempPassword}
                        </div>
                        ${box('<strong style="color:#ffffff;">Note:</strong> Log in with this password, then change it immediately in your Profile Settings.', '#ffd84d')}
                        ${muted('If you did not request this reset, ignore this email — no one can access your account without this code.')}
                    `,
                    cta: { label: 'Log in now', url: APP_URL },
                    footer: 'This password replaces your old one as soon as this email was sent. Set a new one right after signing in.'
                })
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