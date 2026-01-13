const express = require('express');
const router = express.Router();
const tenantController = require('../../controller/tenant/tenant.controller');
const isAuthorizedUserMiddleware = require('../../middleware/auth/isAuthorizedUser.middleware');
const { tenantIsolationMiddleware } = require('../../middleware/tenant/tenantIsolation.middleware');
const { ownerOnly, managerOrOwner, requirePermission } = require('../../middleware/auth/roleAccess.middleware');

// Public routes (no auth required)
router.post('/register', tenantController.registerTenant);
router.post('/login', tenantController.login);
router.post('/refresh-token', tenantController.refreshToken);

// Protected routes (auth required)
router.use(isAuthorizedUserMiddleware);
router.use(tenantIsolationMiddleware);

// Profile
router.get('/profile', tenantController.getProfile);

// Settings (Owner only for write)
router.get('/settings', tenantController.getTenantSettings);
router.put('/settings', ownerOnly, tenantController.updateTenantSettings);

// User management (Owner/Manager)
router.get('/users', requirePermission('users:read'), tenantController.listUsers);
router.post('/users/invite', requirePermission('users:write'), tenantController.inviteUser);

module.exports = router;
