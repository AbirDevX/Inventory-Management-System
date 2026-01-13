const express = require('express');
const router = express.Router();
const inventoryController = require('../../controller/inventory/inventory.controller');
const isAuthorizedUserMiddleware = require('../../middleware/auth/isAuthorizedUser.middleware');
const { tenantIsolationMiddleware } = require('../../middleware/tenant/tenantIsolation.middleware');
const { requirePermission, managerOrOwner } = require('../../middleware/auth/roleAccess.middleware');

// All routes require authentication and tenant isolation
router.use(isAuthorizedUserMiddleware);
router.use(tenantIsolationMiddleware);

// Products
router.get('/products', requirePermission('products:read'), inventoryController.listProducts);
router.get('/products/categories', requirePermission('products:read'), inventoryController.getCategories);
router.get('/products/:id', requirePermission('products:read'), inventoryController.getProduct);
router.post('/products', requirePermission('products:write'), inventoryController.createProduct);
router.put('/products/:id', requirePermission('products:write'), inventoryController.updateProduct);
router.delete('/products/:id', requirePermission('products:delete'), inventoryController.deleteProduct);

// Stock Management
router.post('/products/:id/adjust-stock', requirePermission('inventory:adjust'), inventoryController.adjustStock);
router.get('/products/:id/stock-history', requirePermission('inventory:read'), inventoryController.getStockHistory);

// Low Stock Alerts
router.get('/low-stock-alerts', requirePermission('inventory:read'), inventoryController.getLowStockAlerts);

module.exports = router;
