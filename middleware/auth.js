const jwt = require('jsonwebtoken');

module.exports = function(req, res, next) {
    // 1. Get token from header (Standard Bearer or x-auth-token)
    let token = req.header('Authorization');
    
    // Check if it's a Bearer token and strip the "Bearer " prefix
    if (token && token.startsWith('Bearer ')) {
        token = token.split(' ')[1];
    } else {
        // Fallback to x-auth-token header
        token = req.header('x-auth-token');
    }

    // 2. Check if no token
    if (!token) {
        return res.status(401).json({ message: 'No token, access denied' });
    }

    // 3. Verify token
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded; 
        next();
    } catch (err) {
        res.status(401).json({ message: 'Token is not valid' });
    }
};