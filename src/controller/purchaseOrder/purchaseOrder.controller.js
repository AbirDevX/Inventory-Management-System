const mongoose = require('mongoose');
const { PurchaseOrder, Supplier, Product, StockMovement } = require('../../models/mongoose');
const { HttpException } = require('../../utility/exception/httpException');
const { logError, logInfo } = require('../../utility/logger/logger.utility');

/**
 * Create a new purchase order
 */
exports.createPurchaseOrder = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const userId = req.user.id;
        const { supplier_id, items, expectedDate, notes, shippingAddress } = req.body;

        // Validate supplier
        const supplier = await Supplier.findOne({
            _id: supplier_id,
            tenant_id: tenantId,
            isDeleted: false,
            status: 'active'
        });

        if (!supplier) {
            throw new HttpException(404, 'Supplier not found or inactive');
        }

        // Validate and enrich items
        const enrichedItems = [];
        for (const item of items) {
            const product = await Product.findOne({
                _id: item.product_id,
                tenant_id: tenantId,
                isDeleted: false
            });

            if (!product) {
                throw new HttpException(404, `Product ${item.product_id} not found`);
            }

            // Validate variant if specified
            if (item.variant_sku && product.hasVariants) {
                const variant = product.variants.find(v => v.sku === item.variant_sku.toUpperCase());
                if (!variant) {
                    throw new HttpException(404, `Variant ${item.variant_sku} not found`);
                }
                enrichedItems.push({
                    product_id: product._id,
                    productName: product.name,
                    variant_sku: variant.sku,
                    variantAttributes: variant.attributes,
                    orderedQty: item.qty,
                    receivedQty: 0,
                    unitPrice: item.unitPrice || variant.costPrice || variant.price,
                    totalPrice: item.qty * (item.unitPrice || variant.costPrice || variant.price)
                });
            } else {
                enrichedItems.push({
                    product_id: product._id,
                    productName: product.name,
                    variant_sku: product.baseSku,
                    orderedQty: item.qty,
                    receivedQty: 0,
                    unitPrice: item.unitPrice || product.baseCostPrice || product.basePrice,
                    totalPrice: item.qty * (item.unitPrice || product.baseCostPrice || product.basePrice)
                });
            }
        }

        const totalAmount = enrichedItems.reduce((sum, item) => sum + item.totalPrice, 0);

        const purchaseOrder = await PurchaseOrder.create({
            tenant_id: tenantId,
            supplier_id: supplier._id,
            supplierName: supplier.name,
            status: 'draft',
            items: enrichedItems,
            totalAmount,
            expectedDate,
            notes,
            shippingAddress,
            statusHistory: [{
                status: 'draft',
                changedAt: new Date(),
                changedBy: userId,
                notes: 'Purchase order created'
            }],
            createdBy: userId,
            updatedBy: userId
        });

        logInfo('Purchase order created', { poId: purchaseOrder._id, tenantId });

        return res.status(201).json({
            success: true,
            message: 'Purchase order created successfully',
            status_code: 201,
            data: { purchaseOrder }
        });

    } catch (error) {
        logError('Create Purchase Order', error?.message);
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
 * List purchase orders
 */
exports.listPurchaseOrders = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const {
            page = 1, limit = 20,
            status, supplier_id,
            sortBy = 'createdAt', sortOrder = 'desc'
        } = req.query;

        const query = { tenant_id: tenantId, isDeleted: false };
        if (status) query.status = status;
        if (supplier_id) query.supplier_id = supplier_id;

        const purchaseOrders = await PurchaseOrder.find(query)
            .populate('supplier_id', 'name code')
            .sort({ [sortBy]: sortOrder === 'desc' ? -1 : 1 })
            .skip((parseInt(page) - 1) * parseInt(limit))
            .limit(parseInt(limit));

        const total = await PurchaseOrder.countDocuments(query);

        return res.status(200).json({
            success: true,
            message: 'Purchase orders fetched successfully',
            status_code: 200,
            pagination: {
                total,
                totalPages: Math.ceil(total / limit),
                currentPage: parseInt(page),
                perPage: parseInt(limit)
            },
            data: purchaseOrders
        });

    } catch (error) {
        logError('List Purchase Orders', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};

/**
 * Get single purchase order
 */
exports.getPurchaseOrder = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;

        const purchaseOrder = await PurchaseOrder.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false
        }).populate('supplier_id', 'name code email phone address');

        if (!purchaseOrder) {
            throw new HttpException(404, 'Purchase order not found');
        }

        return res.status(200).json({
            success: true,
            message: 'Purchase order fetched successfully',
            status_code: 200,
            data: { purchaseOrder }
        });

    } catch (error) {
        logError('Get Purchase Order', error?.message);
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
 * Update purchase order status
 */
exports.updatePurchaseOrderStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;
        const userId = req.user.id;
        const { status, notes } = req.body;

        const purchaseOrder = await PurchaseOrder.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false
        });

        if (!purchaseOrder) {
            throw new HttpException(404, 'Purchase order not found');
        }

        // Validate transition
        if (!purchaseOrder.canTransitionTo(status)) {
            throw new HttpException(400, 
                `Cannot transition from ${purchaseOrder.status} to ${status}`
            );
        }

        purchaseOrder.status = status;
        purchaseOrder.statusHistory.push({
            status,
            changedAt: new Date(),
            changedBy: userId,
            notes
        });
        purchaseOrder.updatedBy = userId;
        await purchaseOrder.save();

        logInfo('PO status updated', { poId: id, status, tenantId });

        return res.status(200).json({
            success: true,
            message: `Purchase order ${status} successfully`,
            status_code: 200,
            data: { purchaseOrder }
        });

    } catch (error) {
        logError('Update PO Status', error?.message);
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
 * Record delivery (partial or full)
 * Auto-updates stock on receipt
 */
exports.recordDelivery = async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;
        const userId = req.user.id;
        const { items, invoiceNumber, invoiceAmount, notes } = req.body;

        const purchaseOrder = await PurchaseOrder.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false,
            status: { $in: ['confirmed', 'partial'] }
        }).session(session);

        if (!purchaseOrder) {
            throw new HttpException(404, 'Purchase order not found or not in receivable status');
        }

        const stockMovements = [];
        const deliveryItems = [];

        for (const deliveryItem of items) {
            const poItem = purchaseOrder.items.find(
                i => i.variant_sku === deliveryItem.sku.toUpperCase()
            );

            if (!poItem) {
                throw new HttpException(400, `SKU ${deliveryItem.sku} not found in PO`);
            }

            const remainingQty = poItem.orderedQty - poItem.receivedQty;
            if (deliveryItem.qty > remainingQty) {
                throw new HttpException(400, 
                    `Cannot receive ${deliveryItem.qty} for ${deliveryItem.sku}. Remaining: ${remainingQty}`
                );
            }

            // Update PO item received qty
            poItem.receivedQty += deliveryItem.qty;

            deliveryItems.push({
                variant_sku: deliveryItem.sku.toUpperCase(),
                qty: deliveryItem.qty,
                condition: deliveryItem.condition || 'good'
            });

            // Update product stock
            const product = await Product.findOne({
                _id: poItem.product_id,
                tenant_id: tenantId
            }).session(session);

            if (!product) continue;

            let previousStock, newStock;

            if (product.hasVariants) {
                const variant = product.variants.find(v => v.sku === deliveryItem.sku.toUpperCase());
                if (variant) {
                    previousStock = variant.stock;
                    newStock = previousStock + deliveryItem.qty;
                    
                    await Product.updateOne(
                        { _id: product._id, 'variants.sku': deliveryItem.sku.toUpperCase() },
                        { $inc: { 'variants.$.stock': deliveryItem.qty } },
                        { session }
                    );
                }
            } else {
                previousStock = product.baseStock;
                newStock = previousStock + deliveryItem.qty;
                
                await Product.updateOne(
                    { _id: product._id },
                    { $inc: { baseStock: deliveryItem.qty } },
                    { session }
                );
            }

            // Create stock movement
            stockMovements.push({
                tenant_id: tenantId,
                product_id: poItem.product_id,
                productName: poItem.productName,
                variant_sku: deliveryItem.sku.toUpperCase(),
                variantAttributes: poItem.variantAttributes,
                type: 'purchase',
                quantity: deliveryItem.qty,
                previousStock,
                balanceAfter: newStock,
                unitCost: poItem.unitPrice,
                totalCost: deliveryItem.qty * poItem.unitPrice,
                reference: {
                    type: 'purchase_order',
                    id: purchaseOrder._id,
                    number: purchaseOrder.poNumber
                },
                reason: `Received from PO ${purchaseOrder.poNumber}`,
                createdBy: userId
            });
        }

        // Add delivery record
        purchaseOrder.deliveries.push({
            deliveryDate: new Date(),
            receivedBy: userId,
            items: deliveryItems,
            invoiceNumber,
            invoiceAmount,
            notes
        });

        // Update PO status
        if (purchaseOrder.isFullyReceived()) {
            purchaseOrder.status = 'received';
            purchaseOrder.statusHistory.push({
                status: 'received',
                changedAt: new Date(),
                changedBy: userId,
                notes: 'All items received'
            });
        } else {
            purchaseOrder.status = 'partial';
            if (!purchaseOrder.statusHistory.find(h => h.status === 'partial')) {
                purchaseOrder.statusHistory.push({
                    status: 'partial',
                    changedAt: new Date(),
                    changedBy: userId,
                    notes: 'Partial delivery received'
                });
            }
        }

        purchaseOrder.updatedBy = userId;
        await purchaseOrder.save({ session });

        // Record stock movements
        if (stockMovements.length > 0) {
            await StockMovement.insertMany(stockMovements, { session });
        }

        await session.commitTransaction();

        logInfo('PO delivery recorded', { 
            poId: id, 
            itemsReceived: deliveryItems.length,
            tenantId 
        });

        return res.status(200).json({
            success: true,
            message: 'Delivery recorded successfully',
            status_code: 200,
            data: {
                purchaseOrder,
                stockUpdated: stockMovements.length
            }
        });

    } catch (error) {
        await session.abortTransaction();
        logError('Record Delivery', error?.message);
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
 * Update purchase order (draft only)
 */
exports.updatePurchaseOrder = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;
        const userId = req.user.id;

        const purchaseOrder = await PurchaseOrder.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false,
            status: 'draft'
        });

        if (!purchaseOrder) {
            throw new HttpException(404, 'Purchase order not found or not in draft status');
        }

        const { items, expectedDate, notes, shippingAddress } = req.body;

        if (items) {
            // Re-validate and enrich items
            const enrichedItems = [];
            for (const item of items) {
                const product = await Product.findOne({
                    _id: item.product_id,
                    tenant_id: tenantId,
                    isDeleted: false
                });

                if (!product) continue;

                if (item.variant_sku && product.hasVariants) {
                    const variant = product.variants.find(v => v.sku === item.variant_sku.toUpperCase());
                    if (variant) {
                        enrichedItems.push({
                            product_id: product._id,
                            productName: product.name,
                            variant_sku: variant.sku,
                            variantAttributes: variant.attributes,
                            orderedQty: item.qty,
                            receivedQty: 0,
                            unitPrice: item.unitPrice || variant.costPrice,
                            totalPrice: item.qty * (item.unitPrice || variant.costPrice)
                        });
                    }
                } else {
                    enrichedItems.push({
                        product_id: product._id,
                        productName: product.name,
                        variant_sku: product.baseSku,
                        orderedQty: item.qty,
                        receivedQty: 0,
                        unitPrice: item.unitPrice || product.baseCostPrice,
                        totalPrice: item.qty * (item.unitPrice || product.baseCostPrice)
                    });
                }
            }
            purchaseOrder.items = enrichedItems;
            purchaseOrder.totalAmount = enrichedItems.reduce((sum, i) => sum + i.totalPrice, 0);
        }

        if (expectedDate) purchaseOrder.expectedDate = expectedDate;
        if (notes !== undefined) purchaseOrder.notes = notes;
        if (shippingAddress) purchaseOrder.shippingAddress = shippingAddress;

        purchaseOrder.updatedBy = userId;
        await purchaseOrder.save();

        return res.status(200).json({
            success: true,
            message: 'Purchase order updated successfully',
            status_code: 200,
            data: { purchaseOrder }
        });

    } catch (error) {
        logError('Update PO', error?.message);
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
 * Delete purchase order (draft only)
 */
exports.deletePurchaseOrder = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;

        const purchaseOrder = await PurchaseOrder.findOneAndUpdate(
            { 
                _id: id, 
                tenant_id: tenantId, 
                isDeleted: false,
                status: 'draft'
            },
            { $set: { isDeleted: true, updatedBy: req.user.id } },
            { new: true }
        );

        if (!purchaseOrder) {
            throw new HttpException(404, 'Purchase order not found or cannot be deleted');
        }

        return res.status(200).json({
            success: true,
            message: 'Purchase order deleted successfully',
            status_code: 200
        });

    } catch (error) {
        logError('Delete PO', error?.message);
        const status = error?.status || 500;
        const message = error?.message || 'INTERNAL_SERVER_ERROR';

        return res.status(status).json({
            success: false,
            message,
            status_code: status
        });
    }
};
