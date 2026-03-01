/**
 * FluxPay Admin Authorization Middleware
 * Ensures the logged-in user has administrative privileges.
 */
module.exports = (req, res, next) => {
    // Check if user object exists (from auth middleware) and role is admin
    if (req.user && req.user.role === 'admin') {
        next();
    } else {
        // If not an admin, block access
        return res.status(403).json({ 
            message: "Access Denied: You do not have FluxPay administrative privileges." 
        });
    }
};