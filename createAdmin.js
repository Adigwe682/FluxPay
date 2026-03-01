const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./models/User'); // Adjust path if needed
require('dotenv').config();

const createAdmin = async () => {
    try {
        await mongoose.connect(process.env.MONGO_URI);

        const adminExists = await User.findOne({ email: 'admin@racksterli.com' });
        if (adminExists) {
            console.log("Admin already exists.");
            process.exit();
        }

        const hashedPassword = await bcrypt.hash('admin1234', 10);

        const admin = new User({
            username: 'RackAdmin',
            email: 'admin@racksterli.com',
            password: hashedPassword,
            role: 'admin',
            walletBalance: 0
        });

        await admin.save();
        console.log("Admin Account Created Successfully!");
        console.log("Email: admin@racksterli.com");
        console.log("Password: admin1234");
        process.exit();
    } catch (err) {
        console.error(err);
        process.exit(1);
    }
};

createAdmin();