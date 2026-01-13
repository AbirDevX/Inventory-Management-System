const mongoose = require('mongoose');
const { Product, Order, StockMovement, PurchaseOrder } = require('../../models/mongoose');
const { logError } = require('../../utility/logger/logger.utility');

/**
 * Get dashboard data
 * Optimized for <2 second load with 10,000+ products
 */
exports.getDashboard = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const tenantObjectId = new mongoose.Types.ObjectId(tenantId);
        
        const startTime = Date.now();

        // Run all queries in parallel for performance
        const [
            inventoryStats,
            lowStockCount,
            topSellers,
            recentOrders,
            dailyMovements,
            dailyRevenue,
            pendingPOs
        ] = await Promise.all([
            // 1. Inventory Statistics (aggregate for large datasets)
            Product.aggregate([
                { $match: { tenant_id: tenantObjectId, isDeleted: false, status: 'active' } },
                {
                    $group: {
                        _id: null,
                        totalProducts: { $sum: 1 },
                        totalStock: { $sum: '$totalStock' },
                        totalValue: { $sum: '$totalValue' },
                        variantProducts: { 
                            $sum: { $cond: ['$hasVariants', 1, 0] } 
                        }
                    }
                }
            ]),

            // 2. Low Stock Count (considering pending POs)
            getLowStockWithPOCount(tenantObjectId),

            // 3. Top 5 Sellers (30 days)
            Order.getTopSellers(tenantId, 30, 5),

            // 4. Recent Orders (last 7 days summary)
            Order.aggregate([
                {
                    $match: {
                        tenant_id: tenantObjectId,
                        isDeleted: false,
                        createdAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
                    }
                },
                {
                    $group: {
                        _id: '$status',
                        count: { $sum: 1 },
                        totalAmount: { $sum: '$totalAmount' }
                    }
                }
            ]),

            // 5. Daily Stock Movements (7 days)
            StockMovement.getDailyMovements(tenantId, 7),

            // 6. Daily Revenue (7 days)
            Order.getDailyRevenue(tenantId, 7),

            // 7. Pending Purchase Orders
            PurchaseOrder.aggregate([
                {
                    $match: {
                        tenant_id: tenantObjectId,
                        isDeleted: false,
                        status: { $in: ['sent', 'confirmed', 'partial'] }
                    }
                },
                {
                    $group: {
                        _id: '$status',
                        count: { $sum: 1 },
                        totalAmount: { $sum: '$totalAmount' }
                    }
                }
            ])
        ]);

        const loadTime = Date.now() - startTime;

        // Format inventory stats
        const inventory = inventoryStats[0] || {
            totalProducts: 0,
            totalStock: 0,
            totalValue: 0,
            variantProducts: 0
        };

        // Format order summary
        const orderSummary = {
            total: 0,
            totalRevenue: 0,
            byStatus: {}
        };
        recentOrders.forEach(o => {
            orderSummary.total += o.count;
            orderSummary.totalRevenue += o.totalAmount;
            orderSummary.byStatus[o._id] = { count: o.count, amount: o.totalAmount };
        });

        // Format PO summary
        const poSummary = {
            pending: 0,
            totalAmount: 0,
            byStatus: {}
        };
        pendingPOs.forEach(po => {
            poSummary.pending += po.count;
            poSummary.totalAmount += po.totalAmount;
            poSummary.byStatus[po._id] = { count: po.count, amount: po.totalAmount };
        });

        return res.status(200).json({
            success: true,
            message: 'Dashboard data fetched successfully',
            status_code: 200,
            meta: {
                loadTimeMs: loadTime,
                timestamp: new Date().toISOString()
            },
            data: {
                inventory: {
                    totalProducts: inventory.totalProducts,
                    totalStock: inventory.totalStock,
                    totalValue: Math.round(inventory.totalValue * 100) / 100,
                    variantProducts: inventory.variantProducts,
                    simpleProducts: inventory.totalProducts - inventory.variantProducts
                },
                lowStock: lowStockCount,
                orders: {
                    last7Days: orderSummary,
                    dailyRevenue
                },
                topSellers,
                stockMovements: {
                    daily: dailyMovements
                },
                purchaseOrders: poSummary
            }
        });

    } catch (error) {
        logError('Get Dashboard', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};

/**
 * Get inventory value breakdown
 */
exports.getInventoryValue = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const tenantObjectId = new mongoose.Types.ObjectId(tenantId);

        const valueByCategory = await Product.aggregate([
            { $match: { tenant_id: tenantObjectId, isDeleted: false, status: 'active' } },
            {
                $group: {
                    _id: { $ifNull: ['$category', 'Uncategorized'] },
                    productCount: { $sum: 1 },
                    totalStock: { $sum: '$totalStock' },
                    totalValue: { $sum: '$totalValue' }
                }
            },
            { $sort: { totalValue: -1 } }
        ]);

        const total = valueByCategory.reduce((sum, c) => ({
            products: sum.products + c.productCount,
            stock: sum.stock + c.totalStock,
            value: sum.value + c.totalValue
        }), { products: 0, stock: 0, value: 0 });

        return res.status(200).json({
            success: true,
            message: 'Inventory value fetched successfully',
            status_code: 200,
            data: {
                total: {
                    products: total.products,
                    stock: total.stock,
                    value: Math.round(total.value * 100) / 100
                },
                byCategory: valueByCategory.map(c => ({
                    category: c._id,
                    productCount: c.productCount,
                    totalStock: c.totalStock,
                    totalValue: Math.round(c.totalValue * 100) / 100,
                    percentage: total.value > 0 
                        ? Math.round((c.totalValue / total.value) * 10000) / 100 
                        : 0
                }))
            }
        });

    } catch (error) {
        logError('Get Inventory Value', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};

/**
 * Get sales analytics
 */
exports.getSalesAnalytics = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const tenantObjectId = new mongoose.Types.ObjectId(tenantId);
        const { days = 30 } = req.query;

        const startDate = new Date();
        startDate.setDate(startDate.getDate() - parseInt(days));

        const [salesByDay, salesByProduct, salesByCategory] = await Promise.all([
            // Daily sales
            Order.aggregate([
                {
                    $match: {
                        tenant_id: tenantObjectId,
                        isDeleted: false,
                        status: { $nin: ['cancelled', 'returned'] },
                        createdAt: { $gte: startDate }
                    }
                },
                {
                    $group: {
                        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
                        orderCount: { $sum: 1 },
                        revenue: { $sum: '$totalAmount' },
                        itemsSold: { $sum: { $reduce: {
                            input: '$items',
                            initialValue: 0,
                            in: { $add: ['$$value', '$$this.qty'] }
                        }}}
                    }
                },
                { $sort: { _id: 1 } }
            ]),

            // Top products
            Order.getTopSellers(tenantId, parseInt(days), 10),

            // Sales by category
            Order.aggregate([
                {
                    $match: {
                        tenant_id: tenantObjectId,
                        isDeleted: false,
                        status: { $nin: ['cancelled', 'returned'] },
                        createdAt: { $gte: startDate }
                    }
                },
                { $unwind: '$items' },
                {
                    $lookup: {
                        from: 'products',
                        localField: 'items.product_id',
                        foreignField: '_id',
                        as: 'product'
                    }
                },
                { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
                {
                    $group: {
                        _id: { $ifNull: ['$product.category', 'Uncategorized'] },
                        orderCount: { $sum: 1 },
                        unitsSold: { $sum: '$items.qty' },
                        revenue: { $sum: '$items.totalPrice' }
                    }
                },
                { $sort: { revenue: -1 } }
            ])
        ]);

        return res.status(200).json({
            success: true,
            message: 'Sales analytics fetched successfully',
            status_code: 200,
            data: {
                period: { days: parseInt(days), startDate },
                dailySales: salesByDay,
                topProducts: salesByProduct,
                byCategory: salesByCategory.map(c => ({
                    category: c._id,
                    orderCount: c.orderCount,
                    unitsSold: c.unitsSold,
                    revenue: Math.round(c.revenue * 100) / 100
                }))
            }
        });

    } catch (error) {
        logError('Get Sales Analytics', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};

/**
 * Helper: Get low stock count with pending PO consideration
 */
async function getLowStockWithPOCount(tenantObjectId) {
    // Get products with low stock
    const lowStockProducts = await Product.aggregate([
        { $match: { tenant_id: tenantObjectId, isDeleted: false, status: 'active' } },
        {
            $addFields: {
                lowStockItems: {
                    $cond: {
                        if: '$hasVariants',
                        then: {
                            $size: {
                                $filter: {
                                    input: '$variants',
                                    as: 'v',
                                    cond: { $lte: ['$$v.stock', '$$v.reorderLevel'] }
                                }
                            }
                        },
                        else: {
                            $cond: {
                                if: { $lte: ['$baseStock', '$baseReorderLevel'] },
                                then: 1,
                                else: 0
                            }
                        }
                    }
                }
            }
        },
        {
            $group: {
                _id: null,
                totalLowStockItems: { $sum: '$lowStockItems' },
                productsAffected: {
                    $sum: { $cond: [{ $gt: ['$lowStockItems', 0] }, 1, 0] }
                }
            }
        }
    ]);

    // Get pending PO count
    const pendingPOCount = await PurchaseOrder.countDocuments({
        tenant_id: tenantObjectId,
        isDeleted: false,
        status: { $in: ['sent', 'confirmed', 'partial'] }
    });

    const result = lowStockProducts[0] || { totalLowStockItems: 0, productsAffected: 0 };

    return {
        totalItems: result.totalLowStockItems,
        productsAffected: result.productsAffected,
        pendingPurchaseOrders: pendingPOCount,
        note: pendingPOCount > 0 
            ? `${pendingPOCount} pending PO(s) may cover some low stock items`
            : null
    };
}

/**
 * Get stock movement summary
 */
exports.getStockMovementSummary = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const { days = 7 } = req.query;

        const startDate = new Date();
        startDate.setDate(startDate.getDate() - parseInt(days));

        const summary = await StockMovement.getMovementSummary(
            tenantId,
            startDate,
            new Date()
        );

        const dailyMovements = await StockMovement.getDailyMovements(tenantId, parseInt(days));

        return res.status(200).json({
            success: true,
            message: 'Stock movement summary fetched successfully',
            status_code: 200,
            data: {
                period: { days: parseInt(days), startDate },
                summary: summary.map(s => ({
                    type: s._id,
                    count: s.count,
                    totalQuantity: s.totalQuantity,
                    totalCost: Math.round((s.totalCost || 0) * 100) / 100
                })),
                daily: dailyMovements
            }
        });

    } catch (error) {
        logError('Get Stock Movement Summary', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};
