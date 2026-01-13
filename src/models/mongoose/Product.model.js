const mongoose = require('mongoose');
const { Schema } = mongoose;

// Variant sub-schema (embedded)
const VariantSchema = new Schema({
    sku: {
        type: String,
        required: [true, 'SKU is required'],
        uppercase: true,
        trim: true
    },
    attributes: {
        type: Map,
        of: String,
        default: new Map()
    },
    price: {
        type: Number,
        required: [true, 'Price is required'],
        min: [0, 'Price cannot be negative']
    },
    costPrice: {
        type: Number,
        default: 0,
        min: [0, 'Cost price cannot be negative']
    },
    stock: {
        type: Number,
        required: true,
        default: 0,
        min: [0, 'Stock cannot be negative']
    },
    reservedStock: {
        type: Number,
        default: 0,
        min: [0, 'Reserved stock cannot be negative']
    },
    reorderLevel: {
        type: Number,
        default: 10,
        min: [0, 'Reorder level cannot be negative']
    },
    barcode: {
        type: String,
        trim: true
    },
    weight: {
        value: { type: Number, default: 0 },
        unit: { type: String, enum: ['g', 'kg', 'lb', 'oz'], default: 'g' }
    },
    isActive: {
        type: Boolean,
        default: true
    }
}, { _id: true, timestamps: true });

// Main Product schema
const ProductSchema = new Schema({
    tenant_id: {
        type: Schema.Types.ObjectId,
        ref: 'Tenant',
        required: [true, 'Tenant ID is required'],
        index: true
    },
    name: {
        type: String,
        required: [true, 'Product name is required'],
        trim: true,
        maxlength: [200, 'Product name cannot exceed 200 characters']
    },
    description: {
        type: String,
        trim: true,
        maxlength: [2000, 'Description cannot exceed 2000 characters']
    },
    category: {
        type: String,
        trim: true,
        index: true
    },
    brand: {
        type: String,
        trim: true
    },
    hasVariants: {
        type: Boolean,
        default: false
    },
    variantAttributes: [{
        name: { type: String, required: true },
        values: [{ type: String }]
    }],
    variants: [VariantSchema],
    // For non-variant products (simple products)
    baseSku: {
        type: String,
        uppercase: true,
        trim: true
    },
    basePrice: {
        type: Number,
        min: [0, 'Price cannot be negative']
    },
    baseCostPrice: {
        type: Number,
        default: 0,
        min: [0, 'Cost price cannot be negative']
    },
    baseStock: {
        type: Number,
        default: 0,
        min: [0, 'Stock cannot be negative']
    },
    baseReservedStock: {
        type: Number,
        default: 0,
        min: [0, 'Reserved stock cannot be negative']
    },
    baseReorderLevel: {
        type: Number,
        default: 10,
        min: [0, 'Reorder level cannot be negative']
    },
    // Computed fields
    totalStock: {
        type: Number,
        default: 0
    },
    totalValue: {
        type: Number,
        default: 0
    },
    // Media
    images: [{
        url: String,
        alt: String,
        isPrimary: { type: Boolean, default: false }
    }],
    // Metadata
    tags: [{ type: String, trim: true }],
    status: {
        type: String,
        enum: ['active', 'inactive', 'draft'],
        default: 'active'
    },
    isDeleted: {
        type: Boolean,
        default: false
    },
    createdBy: {
        type: Schema.Types.ObjectId,
        ref: 'User'
    },
    updatedBy: {
        type: Schema.Types.ObjectId,
        ref: 'User'
    }
}, {
    timestamps: true,
    collection: 'products'
});

// Indexes for performance
ProductSchema.index({ tenant_id: 1, 'variants.sku': 1 });
ProductSchema.index({ tenant_id: 1, baseSku: 1 });
ProductSchema.index({ tenant_id: 1, category: 1 });
ProductSchema.index({ tenant_id: 1, status: 1 });
ProductSchema.index({ tenant_id: 1, name: 'text', description: 'text' });
ProductSchema.index({ tenant_id: 1, 'variants.stock': 1 });
ProductSchema.index({ tenant_id: 1, totalStock: 1 });

// Pre-save hook to compute total stock and value
ProductSchema.pre('save', function() {
    if (this.hasVariants && this.variants.length > 0) {
        this.totalStock = this.variants.reduce((sum, v) => sum + (v.stock || 0), 0);
        this.totalValue = this.variants.reduce((sum, v) => sum + ((v.stock || 0) * (v.costPrice || v.price || 0)), 0);
    } else {
        this.totalStock = this.baseStock || 0;
        this.totalValue = (this.baseStock || 0) * (this.baseCostPrice || this.basePrice || 0);
    }
});

// Methods
ProductSchema.methods.toJSON = function() {
    const product = this.toObject();
    delete product.__v;
    return product;
};

ProductSchema.methods.getAvailableStock = function(sku) {
    if (this.hasVariants) {
        const variant = this.variants.find(v => v.sku === sku);
        if (variant) {
            return Math.max(0, (variant.stock || 0) - (variant.reservedStock || 0));
        }
        return 0;
    }
    return Math.max(0, (this.baseStock || 0) - (this.baseReservedStock || 0));
};

ProductSchema.methods.isLowStock = function(sku) {
    if (this.hasVariants) {
        const variant = this.variants.find(v => v.sku === sku);
        if (variant) {
            return variant.stock <= variant.reorderLevel;
        }
        return false;
    }
    return this.baseStock <= this.baseReorderLevel;
};

// Statics
ProductSchema.statics.findByTenant = function(tenantId, filters = {}) {
    return this.find({
        tenant_id: tenantId,
        isDeleted: false,
        ...filters
    });
};

ProductSchema.statics.findBySku = function(tenantId, sku) {
    return this.findOne({
        tenant_id: tenantId,
        isDeleted: false,
        $or: [
            { baseSku: sku },
            { 'variants.sku': sku }
        ]
    });
};

ProductSchema.statics.getLowStockProducts = function(tenantId) {
    return this.aggregate([
        { $match: { tenant_id: new mongoose.Types.ObjectId(tenantId), isDeleted: false, status: 'active' }},
        { $project: {
            name: 1,
            hasVariants: 1,
            baseSku: 1,
            baseStock: 1,
            baseReorderLevel: 1,
            variants: 1,
            category: 1
        }},
        { $addFields: {
            lowStockItems: {
                $cond: {
                    if: { $eq: ['$hasVariants', true] },
                    then: {
                        $filter: {
                            input: '$variants',
                            as: 'v',
                            cond: { $lte: ['$$v.stock', '$$v.reorderLevel'] }
                        }
                    },
                    else: {
                        $cond: {
                            if: { $lte: ['$baseStock', '$baseReorderLevel'] },
                            then: [{ sku: '$baseSku', stock: '$baseStock', reorderLevel: '$baseReorderLevel' }],
                            else: []
                        }
                    }
                }
            }
        }},
        { $match: { 'lowStockItems.0': { $exists: true } }}
    ]);
};

const Product = mongoose.model('Product', ProductSchema);

module.exports = Product;
