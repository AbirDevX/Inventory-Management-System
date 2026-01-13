const mongoose = require('mongoose');
const { Schema } = mongoose;

// Purchase Order Item sub-schema
const POItemSchema = new Schema({
    product_id: {
        type: Schema.Types.ObjectId,
        ref: 'Product',
        required: true
    },
    productName: {
        type: String,
        required: true
    },
    variant_sku: {
        type: String,
        uppercase: true,
        trim: true
    },
    variantAttributes: {
        type: Map,
        of: String
    },
    orderedQty: {
        type: Number,
        required: [true, 'Ordered quantity is required'],
        min: [1, 'Ordered quantity must be at least 1']
    },
    receivedQty: {
        type: Number,
        default: 0,
        min: [0, 'Received quantity cannot be negative']
    },
    unitPrice: {
        type: Number,
        required: [true, 'Unit price is required'],
        min: [0, 'Unit price cannot be negative']
    },
    totalPrice: {
        type: Number,
        required: true
    },
    notes: {
        type: String,
        maxlength: [500, 'Notes cannot exceed 500 characters']
    }
}, { _id: true });

// Delivery record sub-schema
const DeliverySchema = new Schema({
    deliveryDate: {
        type: Date,
        required: true
    },
    receivedBy: {
        type: Schema.Types.ObjectId,
        ref: 'User'
    },
    items: [{
        variant_sku: { type: String, uppercase: true },
        qty: { type: Number, required: true, min: 1 },
        condition: { type: String, enum: ['good', 'damaged', 'partial'], default: 'good' }
    }],
    invoiceNumber: {
        type: String,
        trim: true
    },
    invoiceAmount: {
        type: Number
    },
    notes: {
        type: String,
        maxlength: [500, 'Notes cannot exceed 500 characters']
    }
}, { _id: true, timestamps: true });

const PurchaseOrderSchema = new Schema({
    tenant_id: {
        type: Schema.Types.ObjectId,
        ref: 'Tenant',
        required: [true, 'Tenant ID is required'],
        index: true
    },
    poNumber: {
        type: String,
        required: true,
        uppercase: true,
        trim: true
    },
    supplier_id: {
        type: Schema.Types.ObjectId,
        ref: 'Supplier',
        required: [true, 'Supplier is required']
    },
    supplierName: {
        type: String,
        required: true
    },
    status: {
        type: String,
        enum: {
            values: ['draft', 'sent', 'confirmed', 'partial', 'received', 'cancelled'],
            message: '{VALUE} is not a valid PO status'
        },
        default: 'draft'
    },
    items: {
        type: [POItemSchema],
        validate: {
            validator: function(items) {
                return items.length > 0;
            },
            message: 'Purchase order must have at least one item'
        }
    },
    totalAmount: {
        type: Number,
        required: true,
        min: [0, 'Total amount cannot be negative']
    },
    paidAmount: {
        type: Number,
        default: 0,
        min: [0, 'Paid amount cannot be negative']
    },
    paymentStatus: {
        type: String,
        enum: ['unpaid', 'partial', 'paid'],
        default: 'unpaid'
    },
    expectedDate: {
        type: Date
    },
    deliveries: [DeliverySchema],
    shippingAddress: {
        street: String,
        city: String,
        state: String,
        postalCode: String,
        country: { type: String, default: 'India' }
    },
    notes: {
        type: String,
        maxlength: [1000, 'Notes cannot exceed 1000 characters']
    },
    internalNotes: {
        type: String,
        maxlength: [1000, 'Internal notes cannot exceed 1000 characters']
    },
    statusHistory: [{
        status: { type: String, required: true },
        changedAt: { type: Date, default: Date.now },
        changedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        notes: String
    }],
    createdBy: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    updatedBy: {
        type: Schema.Types.ObjectId,
        ref: 'User'
    },
    isDeleted: {
        type: Boolean,
        default: false
    }
}, {
    timestamps: true,
    collection: 'purchase_orders'
});

// Indexes
PurchaseOrderSchema.index({ tenant_id: 1, poNumber: 1 }, { unique: true });
PurchaseOrderSchema.index({ tenant_id: 1, status: 1 });
PurchaseOrderSchema.index({ tenant_id: 1, supplier_id: 1 });
PurchaseOrderSchema.index({ tenant_id: 1, createdAt: -1 });
PurchaseOrderSchema.index({ tenant_id: 1, expectedDate: 1 });
PurchaseOrderSchema.index({ tenant_id: 1, 'items.product_id': 1 });
PurchaseOrderSchema.index({ tenant_id: 1, 'items.variant_sku': 1 });

// Pre-save hook to generate PO number and calculate totals
PurchaseOrderSchema.pre('save', async function() {
    // Generate PO number if new
    if (!this.poNumber && this.isNew) {
        const count = await mongoose.model('PurchaseOrder').countDocuments({ tenant_id: this.tenant_id });
        const date = new Date();
        const yearMonth = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}`;
        this.poNumber = `PO${yearMonth}${String(count + 1).padStart(5, '0')}`;
    }
    
    // Calculate total amount
    if (this.items && this.items.length > 0) {
        this.totalAmount = this.items.reduce((sum, item) => {
            item.totalPrice = item.orderedQty * item.unitPrice;
            return sum + item.totalPrice;
        }, 0);
    }
    
    // Update payment status
    if (this.paidAmount >= this.totalAmount) {
        this.paymentStatus = 'paid';
    } else if (this.paidAmount > 0) {
        this.paymentStatus = 'partial';
    } else {
        this.paymentStatus = 'unpaid';
    }
});

// Methods
PurchaseOrderSchema.methods.toJSON = function() {
    const po = this.toObject();
    delete po.__v;
    return po;
};

PurchaseOrderSchema.methods.canTransitionTo = function(newStatus) {
    const validTransitions = {
        'draft': ['sent', 'cancelled'],
        'sent': ['confirmed', 'cancelled'],
        'confirmed': ['partial', 'received', 'cancelled'],
        'partial': ['received', 'cancelled'],
        'received': [],
        'cancelled': []
    };
    
    return validTransitions[this.status]?.includes(newStatus) || false;
};

PurchaseOrderSchema.methods.getTotalReceived = function() {
    return this.items.reduce((sum, item) => sum + item.receivedQty, 0);
};

PurchaseOrderSchema.methods.getTotalOrdered = function() {
    return this.items.reduce((sum, item) => sum + item.orderedQty, 0);
};

PurchaseOrderSchema.methods.isFullyReceived = function() {
    return this.items.every(item => item.receivedQty >= item.orderedQty);
};

PurchaseOrderSchema.methods.getPendingQtyForSku = function(sku) {
    const item = this.items.find(i => i.variant_sku === sku);
    return item ? Math.max(0, item.orderedQty - item.receivedQty) : 0;
};

// Statics
PurchaseOrderSchema.statics.findByTenant = function(tenantId, filters = {}) {
    return this.find({
        tenant_id: tenantId,
        isDeleted: false,
        ...filters
    }).populate('supplier_id', 'name code').sort({ createdAt: -1 });
};

PurchaseOrderSchema.statics.getPendingForProduct = function(tenantId, productId, variantSku = null) {
    const query = {
        tenant_id: tenantId,
        isDeleted: false,
        status: { $in: ['sent', 'confirmed', 'partial'] },
        'items.product_id': productId
    };
    
    if (variantSku) {
        query['items.variant_sku'] = variantSku;
    }
    
    return this.find(query);
};

PurchaseOrderSchema.statics.getPendingQuantity = async function(tenantId, productId, variantSku) {
    const result = await this.aggregate([
        { 
            $match: { 
                tenant_id: new mongoose.Types.ObjectId(tenantId),
                isDeleted: false,
                status: { $in: ['sent', 'confirmed', 'partial'] }
            }
        },
        { $unwind: '$items' },
        { 
            $match: { 
                'items.product_id': new mongoose.Types.ObjectId(productId),
                ...(variantSku && { 'items.variant_sku': variantSku })
            }
        },
        { 
            $group: { 
                _id: null, 
                pendingQty: { 
                    $sum: { $subtract: ['$items.orderedQty', '$items.receivedQty'] }
                }
            }
        }
    ]);
    
    return result.length > 0 ? result[0].pendingQty : 0;
};

const PurchaseOrder = mongoose.model('PurchaseOrder', PurchaseOrderSchema);

module.exports = PurchaseOrder;
