const express = require('express');
const router = express.Router();
const supplierController = require('../../controller/supplier/supplier.controller');
const isAuthorizedUserMiddleware = require('../../middleware/auth/isAuthorizedUser.middleware');
const { tenantIsolationMiddleware } = require('../../middleware/tenant/tenantIsolation.middleware');
const { requirePermission } = require('../../middleware/auth/roleAccess.middleware');

// All routes require authentication and tenant isolation
router.use(isAuthorizedUserMiddleware);
router.use(tenantIsolationMiddleware);

// Suppliers CRUD
router.get('/', requirePermission('suppliers:read'), supplierController.listSuppliers);
router.get('/:id', requirePermission('suppliers:read'), supplierController.getSupplier);
router.post('/', requirePermission('suppliers:write'), supplierController.createSupplier);
router.put('/:id', requirePermission('suppliers:write'), supplierController.updateSupplier);
router.delete('/:id', requirePermission('suppliers:delete'), supplierController.deleteSupplier);

// Product-Supplier links
router.post('/:id/products', requirePermission('suppliers:write'), supplierController.addProductToSupplier);
router.get('/for-product/:productId', requirePermission('suppliers:read'), supplierController.getSuppliersForProduct);

module.exports = router;
