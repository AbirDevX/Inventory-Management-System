const mongoose = require('mongoose');
const { Order, Product, StockMovement } = require('../../models/mongoose');
const { HttpException } = require('../../utility/exception/httpException');
const { logError, logInfo } = require('../../utility/logger/logger.utility');

/**
 * Create a new order with Pessimistic Locking
 * Uses MongoDB sessions to reserve stock atomically
 */
exports.createOrder = async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const tenantId = req.tenant._id;
        const userId = req.user.id;
        const { customer, items, notes, paymentMethod, discount, tax, shippingCharge } = req.body;

        if (!items || items.length === 0) {
            throw new HttpException(400, 'Order must have at least one item');
        }

        const enrichedItems = [];
        const stockMovements = [];
        let subtotal = 0;

        // PESSIMISTIC LOCKING: Reserve stock for each item within transaction
        for (const item of items) {
            const product = await Product.findOne({
                _id: item.product_id,
                tenant_id: tenantId,
                isDeleted: false,
                status: 'active'
            }).session(session);

            if (!product) {
                throw new HttpException(404, `Product ${item.product_id} not found`);
            }

            let sku, currentStock, price, variantAttributes;

            if (item.variant_sku && product.hasVariants) {
                const variant = product.variants.find(v => v.sku === item.variant_sku.toUpperCase());
                if (!variant) {
                    throw new HttpException(404, `Variant ${item.variant_sku} not found`);
                }
                sku = variant.sku;
                currentStock = variant.stock - (variant.reservedStock || 0);
                price = item.unitPrice || variant.price;
                variantAttributes = variant.attributes;
            } else if (!product.hasVariants) {
                sku = product.baseSku;
                currentStock = product.baseStock - (product.baseReservedStock || 0);
                price = item.unitPrice || product.basePrice;
            } else {
                throw new HttpException(400, `Variant SKU required for product ${product.name}`);
            }

            // Check available stock
            if (currentStock < item.qty) {
                throw new HttpException(409, 
                    `Insufficient stock for ${product.name} (${sku}). Available: ${currentStock}, Requested: ${item.qty}`
                );
            }

            // PESSIMISTIC LOCK: Reserve stock atomically
            let reserveResult;
            if (product.hasVariants) {
                reserveResult = await Product.findOneAndUpdate(
                    {
                        _id: product._id,
                        tenant_id: tenantId,
                        'variants.sku': sku,
                        $expr: {
                            $gte: [
                                { $subtract: ['$variants.stock', { $ifNull: ['$variants.reservedStock', 0] }] },
                                item.qty
                            ]
                        }
                    },
                    {
                        $inc: { 'variants.$.reservedStock': item.qty }
                    },
                    { session, new: true }
                );
            } else {
                reserveResult = await Product.findOneAndUpdate(
                    {
                        _id: product._id,
                        tenant_id: tenantId,
                        $expr: {
                            $gte: [
                                { $subtract: ['$baseStock', { $ifNull: ['$baseReservedStock', 0] }] },
                                item.qty
                            ]
                        }
                    },
                    {
                        $inc: { baseReservedStock: item.qty }
                    },
                    { session, new: true }
                );
            }

            if (!reserveResult) {
                throw new HttpException(409, 
                    `Failed to reserve stock for ${product.name} (${sku}). Stock may have been modified by another transaction.`
                );
            }

            const itemTotal = (item.qty * price) - (item.discount || 0);
            subtotal += itemTotal;

            enrichedItems.push({
                product_id: product._id,
                productName: product.name,
                variant_sku: sku,
                variantAttributes,
                qty: item.qty,
                fulfilledQty: 0,
                unitPrice: price,
                discount: item.discount || 0,
                totalPrice: itemTotal,
                status: 'reserved'
            });
        }

        const totalAmount = subtotal - (discount || 0) + (tax || 0) + (shippingCharge || 0);

        // Create order
        const order = await Order.create([{
            tenant_id: tenantId,
            customer,
            items: enrichedItems,
            status: 'confirmed',
            paymentStatus: 'pending',
            paymentMethod: paymentMethod || 'cash',
            subtotal,
            discount: discount || 0,
            tax: tax || 0,
            shippingCharge: shippingCharge || 0,
            totalAmount,
            notes,
            statusHistory: [{
                status: 'confirmed',
                changedAt: new Date(),
                changedBy: userId,
                notes: 'Order created'
            }],
            createdBy: userId,
            updatedBy: userId
        }], { session });

        const createdOrder = order[0];

        // Now finalize: convert reserved stock to actual decrement
        for (const item of enrichedItems) {
            const product = await Product.findOne({
                _id: item.product_id,
                tenant_id: tenantId
            }).session(session);

            let previousStock, newStock;

            if (product.hasVariants) {
                const variant = product.variants.find(v => v.sku === item.variant_sku);
                previousStock = variant.stock;
                newStock = previousStock - item.qty;

                await Product.updateOne(
                    { _id: product._id, 'variants.sku': item.variant_sku },
                    {
                        $inc: {
                            'variants.$.stock': -item.qty,
                            'variants.$.reservedStock': -item.qty
                        }
                    },
                    { session }
                );
            } else {
                previousStock = product.baseStock;
                newStock = previousStock - item.qty;

                await Product.updateOne(
                    { _id: product._id },
                    {
                        $inc: {
                            baseStock: -item.qty,
                            baseReservedStock: -item.qty
                        }
                    },
                    { session }
                );
            }

            // Update item status
            await Order.updateOne(
                { _id: createdOrder._id, 'items.variant_sku': item.variant_sku },
                { $set: { 'items.$.status': 'fulfilled', 'items.$.fulfilledQty': item.qty } },
                { session }
            );

            // Record stock movement
            stockMovements.push({
                tenant_id: tenantId,
                product_id: item.product_id,
                productName: item.productName,
                variant_sku: item.variant_sku,
                variantAttributes: item.variantAttributes,
                type: 'sale',
                quantity: -item.qty,
                previousStock,
                balanceAfter: newStock,
                unitCost: item.unitPrice,
                totalCost: item.totalPrice,
                reference: {
                    type: 'order',
                    id: createdOrder._id,
                    number: createdOrder.orderNumber
                },
                reason: `Sold via order ${createdOrder.orderNumber}`,
                createdBy: userId
            });
        }

        // Record all stock movements
        if (stockMovements.length > 0) {
            await StockMovement.insertMany(stockMovements, { session });
        }

        await session.commitTransaction();

        // Fetch complete order
        const completeOrder = await Order.findById(createdOrder._id);

        logInfo('Order created', { 
            orderId: completeOrder._id, 
            orderNumber: completeOrder.orderNumber,
            tenantId 
        });

        return res.status(201).json({
            success: true,
            message: 'Order created successfully',
            status_code: 201,
            data: {
                order: completeOrder,
                summary: {
                    orderNumber: completeOrder.orderNumber,
                    totalItems: items.length,
                    subtotal,
                    discount: discount || 0,
                    tax: tax || 0,
                    shippingCharge: shippingCharge || 0,
                    totalAmount
                }
            }
        });

    } catch (error) {
        await session.abortTransaction();
        logError('Create Order', error?.message);
        const status = error?.status || 500;
        const message = error?.message || 'INTERNAL_SERVER_ERROR';

        return res.status(status).json({
            success: false,
            message,
            status_code: status
        });
    } finally {
        session.endSession();
    }
};

/**
 * List orders
 */
exports.listOrders = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const {
            page = 1, limit = 20,
            status, paymentStatus,
            sortBy = 'createdAt', sortOrder = 'desc',
            search, startDate, endDate
        } = req.query;

        const query = { tenant_id: tenantId, isDeleted: false };

        if (status) query.status = status;
        if (paymentStatus) query.paymentStatus = paymentStatus;
        
        if (search) {
            query.$or = [
                { orderNumber: { $regex: search, $options: 'i' } },
                { 'customer.name': { $regex: search, $options: 'i' } },
                { 'customer.email': { $regex: search, $options: 'i' } },
                { 'customer.phone': { $regex: search, $options: 'i' } }
            ];
        }

        if (startDate || endDate) {
            query.createdAt = {};
            if (startDate) query.createdAt.$gte = new Date(startDate);
            if (endDate) query.createdAt.$lte = new Date(endDate);
        }

        const orders = await Order.find(query)
            .sort({ [sortBy]: sortOrder === 'desc' ? -1 : 1 })
            .skip((parseInt(page) - 1) * parseInt(limit))
            .limit(parseInt(limit))
            .populate('createdBy', 'full_name email');

        const total = await Order.countDocuments(query);

        return res.status(200).json({
            success: true,
            message: 'Orders fetched successfully',
            status_code: 200,
            pagination: {
                total,
                totalPages: Math.ceil(total / limit),
                currentPage: parseInt(page),
                perPage: parseInt(limit)
            },
            data: orders
        });

    } catch (error) {
        logError('List Orders', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};

/**
 * Get single order
 */
exports.getOrder = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;

        const order = await Order.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false
        }).populate('createdBy', 'full_name email');

        if (!order) {
            throw new HttpException(404, 'Order not found');
        }

        return res.status(200).json({
            success: true,
            message: 'Order fetched successfully',
            status_code: 200,
            data: { order }
        });

    } catch (error) {
        logError('Get Order', error?.message);
        const status = error?.status || 500;
        const message = error?.message || 'INTERNAL_SERVER_ERROR';

        return res.status(status).json({
            success: false,
            message,
            status_code: status
        });
    }
};

/**
 * Update order status
 */
exports.updateOrderStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;
        const userId = req.user.id;
        const { status, notes, shippingInfo } = req.body;

        const order = await Order.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false
        });

        if (!order) {
            throw new HttpException(404, 'Order not found');
        }

        if (!order.canTransitionTo(status)) {
            throw new HttpException(400, 
                `Cannot transition from ${order.status} to ${status}`
            );
        }

        order.status = status;
        order.statusHistory.push({
            status,
            changedAt: new Date(),
            changedBy: userId,
            notes
        });

        if (shippingInfo) {
            order.shippingInfo = { ...order.shippingInfo, ...shippingInfo };
        }

        order.updatedBy = userId;
        await order.save();

        logInfo('Order status updated', { orderId: id, status, tenantId });

        return res.status(200).json({
            success: true,
            message: `Order ${status} successfully`,
            status_code: 200,
            data: { order }
        });

    } catch (error) {
        logError('Update Order Status', error?.message);
        const status = error?.status || 500;
        const message = error?.message || 'INTERNAL_SERVER_ERROR';

        return res.status(status).json({
            success: false,
            message,
            status_code: status
        });
    }
};

/**
 * Cancel order - restores stock
 */
exports.cancelOrder = async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;
        const userId = req.user.id;
        const { reason } = req.body;

        const order = await Order.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false,
            status: { $nin: ['delivered', 'cancelled', 'returned'] }
        }).session(session);

        if (!order) {
            throw new HttpException(404, 'Order not found or cannot be cancelled');
        }

        const stockMovements = [];

        // Restore stock for each item
        for (const item of order.items) {
            if (item.fulfilledQty > 0) {
                const product = await Product.findOne({
                    _id: item.product_id,
                    tenant_id: tenantId
                }).session(session);

                if (!product) continue;

                let previousStock, newStock;

                if (product.hasVariants) {
                    const variant = product.variants.find(v => v.sku === item.variant_sku);
                    if (variant) {
                        previousStock = variant.stock;
                        newStock = previousStock + item.fulfilledQty;

                        await Product.updateOne(
                            { _id: product._id, 'variants.sku': item.variant_sku },
                            { $inc: { 'variants.$.stock': item.fulfilledQty } },
                            { session }
                        );
                    }
                } else {
                    previousStock = product.baseStock;
                    newStock = previousStock + item.fulfilledQty;

                    await Product.updateOne(
                        { _id: product._id },
                        { $inc: { baseStock: item.fulfilledQty } },
                        { session }
                    );
                }

                // Record return stock movement
                stockMovements.push({
                    tenant_id: tenantId,
                    product_id: item.product_id,
                    productName: item.productName,
                    variant_sku: item.variant_sku,
                    type: 'return',
                    quantity: item.fulfilledQty,
                    previousStock,
                    balanceAfter: newStock,
                    reference: {
                        type: 'order',
                        id: order._id,
                        number: order.orderNumber
                    },
                    reason: `Order cancelled: ${reason || 'No reason provided'}`,
                    createdBy: userId
                });
            }

            // Update item status
            item.status = 'cancelled';
        }

        // Update order
        order.status = 'cancelled';
        order.statusHistory.push({
            status: 'cancelled',
            changedAt: new Date(),
            changedBy: userId,
            notes: reason
        });
        order.updatedBy = userId;
        await order.save({ session });

        // Record stock movements
        if (stockMovements.length > 0) {
            await StockMovement.insertMany(stockMovements, { session });
        }

        await session.commitTransaction();

        logInfo('Order cancelled', { orderId: id, tenantId });

        return res.status(200).json({
            success: true,
            message: 'Order cancelled successfully',
            status_code: 200,
            data: { order }
        });

    } catch (error) {
        await session.abortTransaction();
        logError('Cancel Order', error?.message);
        const status = error?.status || 500;
        const message = error?.message || 'INTERNAL_SERVER_ERROR';

        return res.status(status).json({
            success: false,
            message,
            status_code: status
        });
    } finally {
        session.endSession();
    }
};

/**
 * Update payment status
 */
exports.updatePaymentStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;
        const { paymentStatus, paidAmount, paymentMethod } = req.body;

        const order = await Order.findOneAndUpdate(
            { _id: id, tenant_id: tenantId, isDeleted: false },
            {
                $set: {
                    paymentStatus,
                    paidAmount: paidAmount || 0,
                    paymentMethod: paymentMethod || 'cash',
                    updatedBy: req.user.id
                }
            },
            { new: true }
        );

        if (!order) {
            throw new HttpException(404, 'Order not found');
        }

        return res.status(200).json({
            success: true,
            message: 'Payment status updated successfully',
            status_code: 200,
            data: { order }
        });

    } catch (error) {
        logError('Update Payment Status', error?.message);
        const status = error?.status || 500;
        const message = error?.message || 'INTERNAL_SERVER_ERROR';

        return res.status(status).json({
            success: false,
            message,
            status_code: status
        });
    }
};
