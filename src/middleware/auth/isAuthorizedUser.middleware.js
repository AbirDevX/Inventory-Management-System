const { verifyAccessToken } = require('../../service/jwt/jwt.service');

/**
 * Authentication Middleware
 * Verifies JWT and attaches user info (including tenant_id and role) to request
 */
const isAuthorizedUserMiddleware = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        
        if (!authHeader) {
            return res.status(401).json({ 
                success: false, 
                message: "Unauthorized: No authorization header provided", 
                status_code: 401 
            });
        }

        const parts = authHeader.split(' ');
        
        if (parts.length !== 2 || parts[0] !== 'Bearer') {
            return res.status(401).json({ 
                success: false, 
                message: "Unauthorized: Invalid authorization format. Use 'Bearer <token>'", 
                status_code: 401 
            });
        }

        const token = parts[1];

        if (!token) {
            return res.status(401).json({ 
                success: false, 
                message: "Unauthorized: No token provided", 
                status_code: 401 
            });
        }

        const response = await verifyAccessToken(token);
        
        if (!response.success) {
            return res.status(401).json({ 
                success: false, 
                message: "Authorization failed: " + (response.error || "Invalid token"), 
                status_code: 401 
            });
        }

        // Attach decoded user info to request
        // Now includes: sub (user_id), tenant_id, role, email, permissions
        req.user = {
            id: response.data.sub,
            _id: response.data.sub,
            tenant_id: response.data.tenant_id,
            role: response.data.role,
            email: response.data.email,
            permissions: response.data.permissions,
            // Legacy support
            sub: response.data.sub
        };

        next();
    } catch (error) {
        return res.status(401).json({ 
            success: false, 
            message: "Unauthorized: " + (error.message || "Token verification failed"), 
            status_code: 401 
        });
    }
};

module.exports = isAuthorizedUserMiddleware;