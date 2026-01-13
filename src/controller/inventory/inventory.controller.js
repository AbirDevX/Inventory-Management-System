const mongoose = require('mongoose');
const { Product, StockMovement, PurchaseOrder } = require('../../models/mongoose');
const { HttpException } = require('../../utility/exception/httpException');
const { logError, logInfo } = require('../../utility/logger/logger.utility');

/**
 * Create a new product (with or without variants)
 */
exports.createProduct = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const userId = req.user.id;
        const {
            name, description, category, brand,
            hasVariants, variantAttributes, variants,
            baseSku, basePrice, baseCostPrice, baseStock, baseReorderLevel,
            images, tags
        } = req.body;

        // Validate: either variants or base product info required
        if (hasVariants) {
            if (!variants || variants.length === 0) {
                throw new HttpException(400, 'Variants are required for a variant product');
            }
            // Check for duplicate SKUs
            const skus = variants.map(v => v.sku.toUpperCase());
            const uniqueSkus = [...new Set(skus)];
            if (skus.length !== uniqueSkus.length) {
                throw new HttpException(400, 'Duplicate SKUs found in variants');
            }
        } else {
            if (!baseSku || basePrice === undefined) {
                throw new HttpException(400, 'SKU and price are required for a simple product');
            }
        }

        // Check for existing SKUs
        const skusToCheck = hasVariants 
            ? variants.map(v => v.sku.toUpperCase())
            : [baseSku.toUpperCase()];

        const existingProduct = await Product.findOne({
            tenant_id: tenantId,
            isDeleted: false,
            $or: [
                { baseSku: { $in: skusToCheck } },
                { 'variants.sku': { $in: skusToCheck } }
            ]
        });

        if (existingProduct) {
            throw new HttpException(409, 'One or more SKUs already exist');
        }

        // Create product
        const productData = {
            tenant_id: tenantId,
            name,
            description,
            category,
            brand,
            hasVariants: hasVariants || false,
            images: images || [],
            tags: tags || [],
            status: 'active',
            createdBy: userId,
            updatedBy: userId
        };

        if (hasVariants) {
            productData.variantAttributes = variantAttributes;
            productData.variants = variants.map(v => ({
                sku: v.sku.toUpperCase(),
                attributes: v.attributes,
                price: v.price,
                costPrice: v.costPrice || 0,
                stock: v.stock || 0,
                reorderLevel: v.reorderLevel || 10,
                barcode: v.barcode,
                isActive: v.isActive !== false
            }));
        } else {
            productData.baseSku = baseSku.toUpperCase();
            productData.basePrice = basePrice;
            productData.baseCostPrice = baseCostPrice || 0;
            productData.baseStock = baseStock || 0;
            productData.baseReorderLevel = baseReorderLevel || 10;
        }

        const product = await Product.create(productData);

        // Create initial stock movements if stock > 0
        const movements = [];
        if (hasVariants) {
            for (const variant of product.variants) {
                if (variant.stock > 0) {
                    movements.push({
                        tenant_id: tenantId,
                        product_id: product._id,
                        productName: product.name,
                        variant_sku: variant.sku,
                        variantAttributes: variant.attributes,
                        type: 'initial',
                        quantity: variant.stock,
                        previousStock: 0,
                        balanceAfter: variant.stock,
                        reference: { type: 'system' },
                        reason: 'Initial stock on product creation',
                        createdBy: userId
                    });
                }
            }
        } else if (product.baseStock > 0) {
            movements.push({
                tenant_id: tenantId,
                product_id: product._id,
                productName: product.name,
                variant_sku: product.baseSku,
                type: 'initial',
                quantity: product.baseStock,
                previousStock: 0,
                balanceAfter: product.baseStock,
                reference: { type: 'system' },
                reason: 'Initial stock on product creation',
                createdBy: userId
            });
        }

        if (movements.length > 0) {
            await StockMovement.insertMany(movements);
        }

        logInfo('Product created', { productId: product._id, tenantId });

        return res.status(201).json({
            success: true,
            message: 'Product created successfully',
            status_code: 201,
            data: { product }
        });

    } catch (error) {
        logError('Create Product', error?.message);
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
 * List products with pagination and filters
 */
exports.listProducts = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const {
            page = 1, limit = 20,
            search, category, status,
            sortBy = 'createdAt', sortOrder = 'desc',
            lowStock
        } = req.query;

        const query = { tenant_id: tenantId, isDeleted: false };

        if (status) query.status = status;
        if (category) query.category = category;
        
        if (search) {
            query.$or = [
                { name: { $regex: search, $options: 'i' } },
                { description: { $regex: search, $options: 'i' } },
                { baseSku: { $regex: search, $options: 'i' } },
                { 'variants.sku': { $regex: search, $options: 'i' } }
            ];
        }

        let products = await Product.find(query)
            .sort({ [sortBy]: sortOrder === 'desc' ? -1 : 1 })
            .skip((parseInt(page) - 1) * parseInt(limit))
            .limit(parseInt(limit));

        const total = await Product.countDocuments(query);

        // Filter low stock if requested
        if (lowStock === 'true') {
            products = products.filter(p => {
                if (p.hasVariants) {
                    return p.variants.some(v => v.stock <= v.reorderLevel);
                }
                return p.baseStock <= p.baseReorderLevel;
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Products fetched successfully',
            status_code: 200,
            pagination: {
                total,
                totalPages: Math.ceil(total / limit),
                currentPage: parseInt(page),
                perPage: parseInt(limit)
            },
            data: products
        });

    } catch (error) {
        logError('List Products', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};

/**
 * Get single product by ID
 */
exports.getProduct = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;

        const product = await Product.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false
        });

        if (!product) {
            throw new HttpException(404, 'Product not found');
        }

        return res.status(200).json({
            success: true,
            message: 'Product fetched successfully',
            status_code: 200,
            data: { product }
        });

    } catch (error) {
        logError('Get Product', error?.message);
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
 * Update product
 */
exports.updateProduct = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;
        const userId = req.user.id;

        const product = await Product.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false
        });

        if (!product) {
            throw new HttpException(404, 'Product not found');
        }

        // Update allowed fields
        const allowedFields = [
            'name', 'description', 'category', 'brand',
            'images', 'tags', 'status',
            'basePrice', 'baseCostPrice', 'baseReorderLevel'
        ];

        allowedFields.forEach(field => {
            if (req.body[field] !== undefined) {
                product[field] = req.body[field];
            }
        });

        product.updatedBy = userId;
        await product.save();

        return res.status(200).json({
            success: true,
            message: 'Product updated successfully',
            status_code: 200,
            data: { product }
        });

    } catch (error) {
        logError('Update Product', error?.message);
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
 * Adjust stock (Optimistic Locking for Admin)
 * Used for inventory counts, damaged goods, etc.
 */
exports.adjustStock = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;
        const userId = req.user.id;
        const { sku, adjustment, reason, expectedStock } = req.body;

        // Validate
        if (adjustment === 0) {
            throw new HttpException(400, 'Adjustment cannot be zero');
        }

        const product = await Product.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false
        });

        if (!product) {
            throw new HttpException(404, 'Product not found');
        }

        let currentStock, newStock, updateQuery, updateData;

        if (product.hasVariants) {
            const variant = product.variants.find(v => v.sku === sku.toUpperCase());
            if (!variant) {
                throw new HttpException(404, `Variant with SKU ${sku} not found`);
            }
            currentStock = variant.stock;
            newStock = currentStock + adjustment;

            if (newStock < 0) {
                throw new HttpException(400, 'Stock cannot be negative');
            }

            // Optimistic locking: check expected stock
            if (expectedStock !== undefined && expectedStock !== currentStock) {
                throw new HttpException(409, 
                    `Stock was modified by another user. Expected: ${expectedStock}, Current: ${currentStock}. Please refresh and try again.`
                );
            }

            // Atomic update with optimistic lock
            const result = await Product.findOneAndUpdate(
                {
                    _id: id,
                    tenant_id: tenantId,
                    'variants.sku': sku.toUpperCase(),
                    'variants.stock': currentStock // Optimistic lock condition
                },
                {
                    $set: {
                        'variants.$.stock': newStock,
                        'variants.$.updatedAt': new Date(),
                        updatedBy: userId
                    }
                },
                { new: true }
            );

            if (!result) {
                throw new HttpException(409, 
                    'Stock was modified by another user. Please refresh and try again.'
                );
            }
        } else {
            currentStock = product.baseStock;
            newStock = currentStock + adjustment;

            if (newStock < 0) {
                throw new HttpException(400, 'Stock cannot be negative');
            }

            // Optimistic locking
            if (expectedStock !== undefined && expectedStock !== currentStock) {
                throw new HttpException(409, 
                    `Stock was modified by another user. Expected: ${expectedStock}, Current: ${currentStock}. Please refresh and try again.`
                );
            }

            const result = await Product.findOneAndUpdate(
                {
                    _id: id,
                    tenant_id: tenantId,
                    baseStock: currentStock // Optimistic lock
                },
                {
                    $set: {
                        baseStock: newStock,
                        updatedBy: userId
                    }
                },
                { new: true }
            );

            if (!result) {
                throw new HttpException(409, 
                    'Stock was modified by another user. Please refresh and try again.'
                );
            }
        }

        // Record stock movement
        await StockMovement.create({
            tenant_id: tenantId,
            product_id: product._id,
            productName: product.name,
            variant_sku: product.hasVariants ? sku.toUpperCase() : product.baseSku,
            type: 'adjustment',
            quantity: adjustment,
            previousStock: currentStock,
            balanceAfter: newStock,
            reference: { type: 'manual' },
            reason: reason || 'Stock adjustment',
            createdBy: userId
        });

        logInfo('Stock adjusted', { 
            productId: id, 
            sku, 
            adjustment, 
            newStock,
            tenantId 
        });

        return res.status(200).json({
            success: true,
            message: 'Stock adjusted successfully',
            status_code: 200,
            data: {
                sku: product.hasVariants ? sku.toUpperCase() : product.baseSku,
                previousStock: currentStock,
                adjustment,
                newStock
            }
        });

    } catch (error) {
        logError('Adjust Stock', error?.message);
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
 * Get stock movement history for a product
 */
exports.getStockHistory = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;
        const { sku, page = 1, limit = 50 } = req.query;

        const query = { tenant_id: tenantId, product_id: id };
        if (sku) query.variant_sku = sku.toUpperCase();

        const movements = await StockMovement.find(query)
            .sort({ createdAt: -1 })
            .skip((parseInt(page) - 1) * parseInt(limit))
            .limit(parseInt(limit))
            .populate('createdBy', 'full_name email');

        const total = await StockMovement.countDocuments(query);

        return res.status(200).json({
            success: true,
            message: 'Stock history fetched successfully',
            status_code: 200,
            pagination: {
                total,
                totalPages: Math.ceil(total / limit),
                currentPage: parseInt(page),
                perPage: parseInt(limit)
            },
            data: movements
        });

    } catch (error) {
        logError('Get Stock History', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};

/**
 * Get low stock items with smart alerts (considers pending POs)
 */
exports.getLowStockAlerts = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const { includePending = 'true' } = req.query;

        // Get all low stock items
        const lowStockProducts = await Product.getLowStockProducts(tenantId);

        let alerts = [];

        for (const product of lowStockProducts) {
            for (const item of product.lowStockItems) {
                const sku = item.sku || product.baseSku;
                
                let pendingQty = 0;
                let hasPendingPO = false;

                if (includePending === 'true') {
                    // Get pending quantity from purchase orders
                    pendingQty = await PurchaseOrder.getPendingQuantity(
                        tenantId, 
                        product._id, 
                        sku
                    );
                    hasPendingPO = pendingQty > 0;
                }

                const effectiveStock = (item.stock || 0) + pendingQty;
                const stillLow = effectiveStock <= (item.reorderLevel || 10);

                alerts.push({
                    product_id: product._id,
                    productName: product.name,
                    category: product.category,
                    sku,
                    currentStock: item.stock || 0,
                    reorderLevel: item.reorderLevel || 10,
                    pendingFromPO: pendingQty,
                    effectiveStock,
                    hasPendingPO,
                    stillLowAfterPO: stillLow,
                    deficit: Math.max(0, (item.reorderLevel || 10) - effectiveStock)
                });
            }
        }

        // Sort by deficit (most urgent first)
        alerts.sort((a, b) => b.deficit - a.deficit);

        // Separate truly low stock from those covered by POs
        const criticalAlerts = alerts.filter(a => a.stillLowAfterPO);
        const coveredByPO = alerts.filter(a => !a.stillLowAfterPO && a.hasPendingPO);

        return res.status(200).json({
            success: true,
            message: 'Low stock alerts fetched successfully',
            status_code: 200,
            data: {
                summary: {
                    totalLowStock: alerts.length,
                    criticalCount: criticalAlerts.length,
                    coveredByPOCount: coveredByPO.length
                },
                critical: criticalAlerts,
                coveredByPO
            }
        });

    } catch (error) {
        logError('Get Low Stock Alerts', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};

/**
 * Delete product (soft delete)
 */
exports.deleteProduct = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;

        const product = await Product.findOneAndUpdate(
            { _id: id, tenant_id: tenantId, isDeleted: false },
            { $set: { isDeleted: true, updatedBy: req.user.id } },
            { new: true }
        );

        if (!product) {
            throw new HttpException(404, 'Product not found');
        }

        return res.status(200).json({
            success: true,
            message: 'Product deleted successfully',
            status_code: 200
        });

    } catch (error) {
        logError('Delete Product', error?.message);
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
 * Get categories list
 */
exports.getCategories = async (req, res) => {
    try {
        const tenantId = req.tenant._id;

        const categories = await Product.distinct('category', {
            tenant_id: tenantId,
            isDeleted: false,
            category: { $ne: null, $ne: '' }
        });

        return res.status(200).json({
            success: true,
            message: 'Categories fetched successfully',
            status_code: 200,
            data: categories.sort()
        });

    } catch (error) {
        logError('Get Categories', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};
