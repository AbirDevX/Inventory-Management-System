const express = require('express');
const router = express.Router();
const purchaseOrderController = require('../../controller/purchaseOrder/purchaseOrder.controller');
const isAuthorizedUserMiddleware = require('../../middleware/auth/isAuthorizedUser.middleware');
const { tenantIsolationMiddleware } = require('../../middleware/tenant/tenantIsolation.middleware');
const { requirePermission } = require('../../middleware/auth/roleAccess.middleware');

// All routes require authentication and tenant isolation
router.use(isAuthorizedUserMiddleware);
router.use(tenantIsolationMiddleware);

// Purchase Orders CRUD
router.get('/', requirePermission('purchase_orders:read'), purchaseOrderController.listPurchaseOrders);
router.get('/:id', requirePermission('purchase_orders:read'), purchaseOrderController.getPurchaseOrder);
router.post('/', requirePermission('purchase_orders:write'), purchaseOrderController.createPurchaseOrder);
router.put('/:id', requirePermission('purchase_orders:write'), purchaseOrderController.updatePurchaseOrder);
router.delete('/:id', requirePermission('purchase_orders:write'), purchaseOrderController.deletePurchaseOrder);

// Status management
router.patch('/:id/status', requirePermission('purchase_orders:write'), purchaseOrderController.updatePurchaseOrderStatus);

// Delivery recording
router.post('/:id/receive', requirePermission('purchase_orders:receive'), purchaseOrderController.recordDelivery);

module.exports = router;
