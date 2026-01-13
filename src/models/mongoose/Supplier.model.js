const mongoose = require('mongoose');
const { Schema } = mongoose;

// Product-Supplier link sub-schema
const SupplierProductSchema = new Schema({
    product_id: {
        type: Schema.Types.ObjectId,
        ref: 'Product',
        required: true
    },
    variant_sku: {
        type: String,
        uppercase: true,
        trim: true
    },
    costPrice: {
        type: Number,
        required: [true, 'Cost price is required'],
        min: [0, 'Cost price cannot be negative']
    },
    minOrderQty: {
        type: Number,
        default: 1,
        min: [1, 'Minimum order quantity must be at least 1']
    },
    leadTimeDays: {
        type: Number,
        default: 7,
        min: [0, 'Lead time cannot be negative']
    },
    isPreferred: {
        type: Boolean,
        default: false
    }
}, { _id: true });

const SupplierSchema = new Schema({
    tenant_id: {
        type: Schema.Types.ObjectId,
        ref: 'Tenant',
        required: [true, 'Tenant ID is required'],
        index: true
    },
    name: {
        type: String,
        required: [true, 'Supplier name is required'],
        trim: true,
        maxlength: [150, 'Supplier name cannot exceed 150 characters']
    },
    code: {
        type: String,
        uppercase: true,
        trim: true
    },
    contactPerson: {
        name: { type: String, trim: true },
        email: { type: String, lowercase: true, trim: true },
        phone: { type: String, trim: true },
        designation: { type: String, trim: true }
    },
    email: {
        type: String,
        lowercase: true,
        trim: true
    },
    phone: {
        type: String,
        trim: true
    },
    address: {
        street: String,
        city: String,
        state: String,
        postalCode: String,
        country: { type: String, default: 'India' }
    },
    bankDetails: {
        bankName: String,
        accountNumber: String,
        ifscCode: String,
        accountHolderName: String
    },
    gstNumber: {
        type: String,
        trim: true,
        uppercase: true
    },
    panNumber: {
        type: String,
        trim: true,
        uppercase: true
    },
    products: [SupplierProductSchema],
    paymentTerms: {
        type: String,
        enum: ['immediate', 'net15', 'net30', 'net45', 'net60', 'custom'],
        default: 'net30'
    },
    customPaymentDays: {
        type: Number
    },
    rating: {
        type: Number,
        min: 1,
        max: 5,
        default: 3
    },
    notes: {
        type: String,
        maxlength: [1000, 'Notes cannot exceed 1000 characters']
    },
    status: {
        type: String,
        enum: ['active', 'inactive', 'blacklisted'],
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
    collection: 'suppliers'
});

// Indexes
SupplierSchema.index({ tenant_id: 1, code: 1 }, { unique: true, sparse: true });
SupplierSchema.index({ tenant_id: 1, name: 1 });
SupplierSchema.index({ tenant_id: 1, status: 1 });
SupplierSchema.index({ tenant_id: 1, 'products.product_id': 1 });

// Pre-save hook to generate supplier code
SupplierSchema.pre('save', async function() {
    if (!this.code && this.isNew) {
        const count = await mongoose.model('Supplier').countDocuments({ tenant_id: this.tenant_id });
        this.code = `SUP${String(count + 1).padStart(5, '0')}`;
    }
});

// Methods
SupplierSchema.methods.toJSON = function() {
    const supplier = this.toObject();
    delete supplier.__v;
    return supplier;
};

SupplierSchema.methods.getProductCost = function(productId, variantSku = null) {
    const productLink = this.products.find(p => 
        p.product_id.toString() === productId.toString() && 
        (!variantSku || p.variant_sku === variantSku)
    );
    return productLink ? productLink.costPrice : null;
};

// Statics
SupplierSchema.statics.findByTenant = function(tenantId, filters = {}) {
    return this.find({
        tenant_id: tenantId,
        isDeleted: false,
        ...filters
    });
};

SupplierSchema.statics.findActiveByTenant = function(tenantId) {
    return this.find({
        tenant_id: tenantId,
        isDeleted: false,
        status: 'active'
    });
};

SupplierSchema.statics.findSuppliersForProduct = function(tenantId, productId, variantSku = null) {
    const query = {
        tenant_id: tenantId,
        isDeleted: false,
        status: 'active',
        'products.product_id': productId
    };
    
    if (variantSku) {
        query['products.variant_sku'] = variantSku;
    }
    
    return this.find(query);
};

const Supplier = mongoose.model('Supplier', SupplierSchema);

module.exports = Supplier;
