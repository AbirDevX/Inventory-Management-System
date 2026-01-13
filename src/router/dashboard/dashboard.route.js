const express = require('express');
const router = express.Router();
const dashboardController = require('../../controller/dashboard/dashboard.controller');
const isAuthorizedUserMiddleware = require('../../middleware/auth/isAuthorizedUser.middleware');
const { tenantIsolationMiddleware } = require('../../middleware/tenant/tenantIsolation.middleware');
const { requirePermission } = require('../../middleware/auth/roleAccess.middleware');

// All routes require authentication and tenant isolation
router.use(isAuthorizedUserMiddleware);
router.use(tenantIsolationMiddleware);

// Dashboard overview
router.get('/', requirePermission('dashboard:read'), dashboardController.getDashboard);

// Detailed analytics
router.get('/inventory-value', requirePermission('reports:read'), dashboardController.getInventoryValue);
router.get('/sales-analytics', requirePermission('reports:read'), dashboardController.getSalesAnalytics);
router.get('/stock-movements', requirePermission('reports:read'), dashboardController.getStockMovementSummary);

module.exports = router;
