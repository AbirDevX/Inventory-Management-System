const { Supplier, Product } = require('../../models/mongoose');
const { HttpException } = require('../../utility/exception/httpException');
const { logError, logInfo } = require('../../utility/logger/logger.utility');

/**
 * Create a new supplier
 */
exports.createSupplier = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const userId = req.user.id;
        const {
            name, contactPerson, email, phone, address,
            bankDetails, gstNumber, panNumber, products,
            paymentTerms, customPaymentDays, notes
        } = req.body;

        // Check for duplicate supplier name
        const existingSupplier = await Supplier.findOne({
            tenant_id: tenantId,
            name: { $regex: new RegExp(`^${name.trim()}$`, 'i') },
            isDeleted: false
        });

        if (existingSupplier) {
            throw new HttpException(409, 'Supplier with this name already exists');
        }

        const supplier = await Supplier.create({
            tenant_id: tenantId,
            name: name.trim(),
            contactPerson,
            email: email?.toLowerCase(),
            phone,
            address,
            bankDetails,
            gstNumber: gstNumber?.toUpperCase(),
            panNumber: panNumber?.toUpperCase(),
            products: products || [],
            paymentTerms: paymentTerms || 'net30',
            customPaymentDays,
            notes,
            status: 'active',
            createdBy: userId,
            updatedBy: userId
        });

        logInfo('Supplier created', { supplierId: supplier._id, tenantId });

        return res.status(201).json({
            success: true,
            message: 'Supplier created successfully',
            status_code: 201,
            data: { supplier }
        });

    } catch (error) {
        logError('Create Supplier', error?.message);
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
 * List suppliers
 */
exports.listSuppliers = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const { 
            page = 1, limit = 20, 
            search, status,
            sortBy = 'name', sortOrder = 'asc'
        } = req.query;

        const query = { tenant_id: tenantId, isDeleted: false };
        
        if (status) query.status = status;
        if (search) {
            query.$or = [
                { name: { $regex: search, $options: 'i' } },
                { code: { $regex: search, $options: 'i' } },
                { email: { $regex: search, $options: 'i' } }
            ];
        }

        const suppliers = await Supplier.find(query)
            .sort({ [sortBy]: sortOrder === 'desc' ? -1 : 1 })
            .skip((parseInt(page) - 1) * parseInt(limit))
            .limit(parseInt(limit));

        const total = await Supplier.countDocuments(query);

        return res.status(200).json({
            success: true,
            message: 'Suppliers fetched successfully',
            status_code: 200,
            pagination: {
                total,
                totalPages: Math.ceil(total / limit),
                currentPage: parseInt(page),
                perPage: parseInt(limit)
            },
            data: suppliers
        });

    } catch (error) {
        logError('List Suppliers', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};

/**
 * Get single supplier by ID
 */
exports.getSupplier = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;

        const supplier = await Supplier.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false
        }).populate('products.product_id', 'name baseSku variants');

        if (!supplier) {
            throw new HttpException(404, 'Supplier not found');
        }

        return res.status(200).json({
            success: true,
            message: 'Supplier fetched successfully',
            status_code: 200,
            data: { supplier }
        });

    } catch (error) {
        logError('Get Supplier', error?.message);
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
 * Update supplier
 */
exports.updateSupplier = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;
        const userId = req.user.id;

        const supplier = await Supplier.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false
        });

        if (!supplier) {
            throw new HttpException(404, 'Supplier not found');
        }

        const allowedFields = [
            'name', 'contactPerson', 'email', 'phone', 'address',
            'bankDetails', 'gstNumber', 'panNumber', 'products',
            'paymentTerms', 'customPaymentDays', 'rating', 'notes', 'status'
        ];

        allowedFields.forEach(field => {
            if (req.body[field] !== undefined) {
                supplier[field] = req.body[field];
            }
        });

        supplier.updatedBy = userId;
        await supplier.save();

        return res.status(200).json({
            success: true,
            message: 'Supplier updated successfully',
            status_code: 200,
            data: { supplier }
        });

    } catch (error) {
        logError('Update Supplier', error?.message);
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
 * Add/Update product link to supplier
 */
exports.addProductToSupplier = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;
        const { product_id, variant_sku, costPrice, minOrderQty, leadTimeDays, isPreferred } = req.body;

        const supplier = await Supplier.findOne({
            _id: id,
            tenant_id: tenantId,
            isDeleted: false
        });

        if (!supplier) {
            throw new HttpException(404, 'Supplier not found');
        }

        // Verify product exists
        const product = await Product.findOne({
            _id: product_id,
            tenant_id: tenantId,
            isDeleted: false
        });

        if (!product) {
            throw new HttpException(404, 'Product not found');
        }

        // Check if product already linked
        const existingIndex = supplier.products.findIndex(
            p => p.product_id.toString() === product_id && 
                 (p.variant_sku === variant_sku || (!p.variant_sku && !variant_sku))
        );

        if (existingIndex >= 0) {
            // Update existing
            supplier.products[existingIndex] = {
                ...supplier.products[existingIndex],
                costPrice,
                minOrderQty: minOrderQty || 1,
                leadTimeDays: leadTimeDays || 7,
                isPreferred: isPreferred || false
            };
        } else {
            // Add new
            supplier.products.push({
                product_id,
                variant_sku: variant_sku?.toUpperCase(),
                costPrice,
                minOrderQty: minOrderQty || 1,
                leadTimeDays: leadTimeDays || 7,
                isPreferred: isPreferred || false
            });
        }

        supplier.updatedBy = req.user.id;
        await supplier.save();

        return res.status(200).json({
            success: true,
            message: 'Product added to supplier successfully',
            status_code: 200,
            data: { supplier }
        });

    } catch (error) {
        logError('Add Product to Supplier', error?.message);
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
 * Get suppliers for a specific product
 */
exports.getSuppliersForProduct = async (req, res) => {
    try {
        const { productId } = req.params;
        const { variant_sku } = req.query;
        const tenantId = req.tenant._id;

        const suppliers = await Supplier.findSuppliersForProduct(
            tenantId, 
            productId, 
            variant_sku?.toUpperCase()
        );

        return res.status(200).json({
            success: true,
            message: 'Suppliers fetched successfully',
            status_code: 200,
            data: suppliers
        });

    } catch (error) {
        logError('Get Suppliers for Product', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};

/**
 * Delete supplier (soft delete)
 */
exports.deleteSupplier = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.tenant._id;

        const supplier = await Supplier.findOneAndUpdate(
            { _id: id, tenant_id: tenantId, isDeleted: false },
            { $set: { isDeleted: true, updatedBy: req.user.id } },
            { new: true }
        );

        if (!supplier) {
            throw new HttpException(404, 'Supplier not found');
        }

        return res.status(200).json({
            success: true,
            message: 'Supplier deleted successfully',
            status_code: 200
        });

    } catch (error) {
        logError('Delete Supplier', error?.message);
        const status = error?.status || 500;
        const message = error?.message || 'INTERNAL_SERVER_ERROR';

        return res.status(status).json({
            success: false,
            message,
            status_code: status
        });
    }
};
