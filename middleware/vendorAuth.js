/**
 * FluxPay Vendor Authorization Middleware
 * Ensures the logged-in user has vendor privileges.
 */
module.exports = (req, res, next) => {
    if (req.user && (req.user.role === 'vendor' || req.user.role === 'admin')) {
        next();
    } else {
        return res.status(403).json({ 
            message: "Access Denied: You do not have FluxPay vendor privileges." 
        });
    }
};