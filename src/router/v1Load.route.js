const express = require('express');
const isAuthorizedUserMiddleware = require('../middleware/auth/isAuthorizedUser.middleware');

const v1MainLoadRouter = express.Router();

// Route definitions
const routes = [
    // Public/Auth routes
    {
        prefix: "/tenant",
        route: require("./tenant/tenant.route")
    },
    // Legacy auth routes (kept for backward compatibility)
    {
        prefix: "/auth",
        route: require("./auth/auth.route")
    },
    // Legacy product routes (Sequelize-based, kept for reference)
    {
        prefix: "/product",
        route: require("./product/product.route")
    },
    // Legacy order routes (Sequelize-based, kept for reference)
    {
        prefix: "/order",
        route: require("./order/order.route"),
        middleware: isAuthorizedUserMiddleware
    },
    // New Multi-Tenant Inventory Management routes (MongoDB-based)
    {
        prefix: "/inventory",
        route: require("./inventory/inventory.route")
    },
    {
        prefix: "/suppliers",
        route: require("./supplier/supplier.route")
    },
    {
        prefix: "/purchase-orders",
        route: require("./purchaseOrder/purchaseOrder.route")
    },
    {
        prefix: "/orders",
        route: require("./orders/orders.route")
    },
    {
        prefix: "/dashboard",
        route: require("./dashboard/dashboard.route")
    }
];

// Register routes
routes.forEach((route) => {
    if (route.middleware) {
        v1MainLoadRouter.use(route.prefix, route.middleware, route.route);
    } else {
        v1MainLoadRouter.use(route.prefix, route.route);
    }
});

module.exports = v1MainLoadRouter;