const express = require('express');
const router = express.Router();
const orderController = require('../../controller/order/order.controller.mongo');
const isAuthorizedUserMiddleware = require('../../middleware/auth/isAuthorizedUser.middleware');
const { tenantIsolationMiddleware } = require('../../middleware/tenant/tenantIsolation.middleware');
const { requirePermission } = require('../../middleware/auth/roleAccess.middleware');

// All routes require authentication and tenant isolation
router.use(isAuthorizedUserMiddleware);
router.use(tenantIsolationMiddleware);

// Orders CRUD
router.get('/', requirePermission('orders:read'), orderController.listOrders);
router.get('/:id', requirePermission('orders:read'), orderController.getOrder);
router.post('/', requirePermission('orders:write'), orderController.createOrder);

// Status management
router.patch('/:id/status', requirePermission('orders:write'), orderController.updateOrderStatus);
router.patch('/:id/payment', requirePermission('orders:write'), orderController.updatePaymentStatus);

// Cancel order
router.post('/:id/cancel', requirePermission('orders:cancel'), orderController.cancelOrder);

module.exports = router;
