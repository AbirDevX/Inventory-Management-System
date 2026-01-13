const { Tenant } = require('../../models/mongoose');
const { HttpException } = require('../../utility/exception/httpException');

/**
 * Tenant Isolation Middleware
 * Ensures all requests are scoped to the authenticated user's tenant
 * Attaches tenant info to req.tenant for use in controllers
 */
const tenantIsolationMiddleware = async (req, res, next) => {
    try {
        // User should be set by auth middleware
        if (!req.user) {
            throw new HttpException(401, 'Authentication required');
        }

        const tenantId = req.user.tenant_id;
        
        if (!tenantId) {
            throw new HttpException(401, 'Tenant information missing from token');
        }

        // Fetch and validate tenant
        const tenant = await Tenant.findOne({
            _id: tenantId,
            isDeleted: false,
            status: 'active'
        });

        if (!tenant) {
            throw new HttpException(403, 'Tenant not found or inactive');
        }

        // Check subscription status
        if (tenant.subscription.status !== 'active') {
            throw new HttpException(403, `Tenant subscription is ${tenant.subscription.status}. Please contact support.`);
        }

        // Attach tenant to request
        req.tenant = {
            _id: tenant._id,
            id: tenant._id.toString(),
            name: tenant.name,
            slug: tenant.slug,
            settings: tenant.settings,
            subscription: tenant.subscription
        };

        // Helper function for tenant-scoped queries
        req.tenantQuery = (additionalFilters = {}) => ({
            tenant_id: tenant._id,
            ...additionalFilters
        });

        // Helper for creating tenant-scoped documents
        req.withTenant = (data) => ({
            ...data,
            tenant_id: tenant._id
        });

        next();
    } catch (error) {
        const status = error?.status || 500;
        const message = error?.message || 'Tenant validation failed';
        
        return res.status(status).json({
            success: false,
            message,
            status_code: status
        });
    }
};

/**
 * Optional tenant middleware - doesn't fail if no tenant
 * Useful for routes that can work with or without tenant context
 */
const optionalTenantMiddleware = async (req, res, next) => {
    try {
        if (req.user?.tenant_id) {
            const tenant = await Tenant.findOne({
                _id: req.user.tenant_id,
                isDeleted: false,
                status: 'active'
            });

            if (tenant) {
                req.tenant = {
                    _id: tenant._id,
                    id: tenant._id.toString(),
                    name: tenant.name,
                    slug: tenant.slug,
                    settings: tenant.settings
                };

                req.tenantQuery = (additionalFilters = {}) => ({
                    tenant_id: tenant._id,
                    ...additionalFilters
                });

                req.withTenant = (data) => ({
                    ...data,
                    tenant_id: tenant._id
                });
            }
        }
        next();
    } catch (error) {
        // Continue without tenant context
        next();
    }
};

module.exports = {
    tenantIsolationMiddleware,
    optionalTenantMiddleware
};
