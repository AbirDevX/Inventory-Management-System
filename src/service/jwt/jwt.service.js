const jwt = require('jsonwebtoken');

/**
 * Generate Access Token with tenant and role information
 * @param {Object} user - User object from MongoDB
 * @param {Object} tenant - Tenant object (optional, can be embedded in user)
 */
exports.generateAccessToken = async (user, tenant = null) => {
    const payload = {
        sub: user._id || user.id,
        tenant_id: user.tenant_id || tenant?._id,
        role: user.role,
        email: user.email,
        permissions: user.permissions,
        created_at: user.createdAt || user.created_at
    };

    const secret = process.env.JWT_ACCESS_TOKEN_SECRET;
    const options = { expiresIn: '24h' };

    return jwt.sign(payload, secret, options);
};

/**
 * Generate Refresh Token
 * @param {Object} user - User object from MongoDB
 */
exports.generateRefreshToken = async (user) => {
    const payload = {
        sub: user._id || user.id,
        tenant_id: user.tenant_id,
        type: 'refresh',
        created_at: user.createdAt || user.created_at
    };

    const secret = process.env.JWT_REFRESH_TOKEN_SECRET;
    const options = { expiresIn: '30d' };

    return jwt.sign(payload, secret, options);
};

/**
 * Verify Access Token
 * @param {string} token - JWT access token
 */
exports.verifyAccessToken = async (token) => {
    const secret = process.env.JWT_ACCESS_TOKEN_SECRET;
    try {
        const decoded = jwt.verify(token, secret);
        return { success: true, data: decoded };
    } catch (error) {
        return { success: false, error: error.message };
    }
};

/**
 * Verify Refresh Token
 * @param {string} token - JWT refresh token
 */
exports.verifyRefreshToken = async (token) => {
    const secret = process.env.JWT_REFRESH_TOKEN_SECRET;
    try {
        const decoded = jwt.verify(token, secret);
        return { success: true, data: decoded };
    } catch (error) {
        return { success: false, error: error.message };
    }
};

/**
 * Decode token without verification (for debugging)
 * @param {string} token - JWT token
 */
exports.decodeToken = (token) => {
    try {
        return jwt.decode(token);
    } catch (error) {
        return null;
    }
};