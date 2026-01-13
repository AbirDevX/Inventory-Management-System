// Mongoose Models Export
const Tenant = require('./Tenant.model');
const User = require('./User.model');
const Product = require('./Product.model');
const Supplier = require('./Supplier.model');
const PurchaseOrder = require('./PurchaseOrder.model');
const StockMovement = require('./StockMovement.model');
const Order = require('./Order.model');

module.exports = {
    Tenant,
    User,
    Product,
    Supplier,
    PurchaseOrder,
    StockMovement,
    Order
};
