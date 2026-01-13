const { HttpException } = require('../../utility/exception/httpException');

/**
 * Permission definitions for each role
 */
const rolePermissions = {
    owner: [
        'users:read', 'users:write', 'users:delete',
        'products:read', 'products:write', 'products:delete',
        'inventory:read', 'inventory:write', 'inventory:adjust',
        'orders:read', 'orders:write', 'orders:cancel',
        'suppliers:read', 'suppliers:write', 'suppliers:delete',
        'purchase_orders:read', 'purchase_orders:write', 'purchase_orders:receive',
        'reports:read', 'dashboard:read',
        'settings:read', 'settings:write',
        'tenant:read', 'tenant:write'
    ],
    manager: [
        'products:read', 'products:write',
        'inventory:read', 'inventory:write', 'inventory:adjust',
        'orders:read', 'orders:write', 'orders:cancel',
        'suppliers:read', 'suppliers:write',
        'purchase_orders:read', 'purchase_orders:write', 'purchase_orders:receive',
        'reports:read', 'dashboard:read'
    ],
    staff: [
        'products:read',
        'inventory:read',
        'orders:read', 'orders:write',
        'dashboard:read'
    ]
};

/**
 * Check if a role has a specific permission
 */
const hasPermission = (role, permission) => {
    const permissions = rolePermissions[role] || [];
    return permissions.includes(permission);
};

/**
 * Role-based access control middleware factory
 * @param {string|string[]} requiredPermissions - Permission(s) required to access the route
 * @param {object} options - Additional options
 * @param {boolean} options.requireAll - If true, user must have ALL permissions (default: false - any one)
 */
const requirePermission = (requiredPermissions, options = {}) => {
    const { requireAll = false } = options;
    const permissions = Array.isArray(requiredPermissions) ? requiredPermissions : [requiredPermissions];

    return (req, res, next) => {
        try {
            if (!req.user) {
                throw new HttpException(401, 'Authentication required');
            }

            const userRole = req.user.role;
            
            if (!userRole) {
                throw new HttpException(403, 'User role not found');
            }

            const userPermissions = rolePermissions[userRole] || [];
            
            let hasAccess;
            if (requireAll) {
                // User must have ALL specified permissions
                hasAccess = permissions.every(p => userPermissions.includes(p));
            } else {
                // User must have at least ONE of the specified permissions
                hasAccess = permissions.some(p => userPermissions.includes(p));
            }

            if (!hasAccess) {
                throw new HttpException(403, `Insufficient permissions. Required: ${permissions.join(', ')}`);
            }

            // Attach permissions to request for use in controllers
            req.userPermissions = userPermissions;
            
            next();
        } catch (error) {
            const status = error?.status || 500;
            const message = error?.message || 'Authorization failed';
            
            return res.status(status).json({
                success: false,
                message,
                status_code: status
            });
        }
    };
};

/**
 * Role-based access control middleware
 * @param {string|string[]} allowedRoles - Role(s) allowed to access the route
 */
const requireRole = (allowedRoles) => {
    const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];

    return (req, res, next) => {
        try {
            if (!req.user) {
                throw new HttpException(401, 'Authentication required');
            }

            const userRole = req.user.role;
            
            if (!userRole) {
                throw new HttpException(403, 'User role not found');
            }

            if (!roles.includes(userRole)) {
                throw new HttpException(403, `Access denied. Required role: ${roles.join(' or ')}`);
            }

            next();
        } catch (error) {
            const status = error?.status || 500;
            const message = error?.message || 'Authorization failed';
            
            return res.status(status).json({
                success: false,
                message,
                status_code: status
            });
        }
    };
};

/**
 * Owner-only middleware shorthand
 */
const ownerOnly = requireRole('owner');

/**
 * Manager or Owner middleware shorthand
 */
const managerOrOwner = requireRole(['owner', 'manager']);

module.exports = {
    rolePermissions,
    hasPermission,
    requirePermission,
    requireRole,
    ownerOnly,
    managerOrOwner
};
