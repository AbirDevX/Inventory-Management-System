const mongoose = require('mongoose');
const { Schema } = mongoose;

// Order Item sub-schema
const OrderItemSchema = new Schema({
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
    qty: {
        type: Number,
        required: [true, 'Quantity is required'],
        min: [1, 'Quantity must be at least 1']
    },
    fulfilledQty: {
        type: Number,
        default: 0,
        min: [0, 'Fulfilled quantity cannot be negative']
    },
    unitPrice: {
        type: Number,
        required: [true, 'Unit price is required'],
        min: [0, 'Unit price cannot be negative']
    },
    discount: {
        type: Number,
        default: 0,
        min: [0, 'Discount cannot be negative']
    },
    totalPrice: {
        type: Number,
        required: true
    },
    status: {
        type: String,
        enum: ['pending', 'reserved', 'fulfilled', 'cancelled', 'returned'],
        default: 'pending'
    }
}, { _id: true });

const OrderSchema = new Schema({
    tenant_id: {
        type: Schema.Types.ObjectId,
        ref: 'Tenant',
        required: [true, 'Tenant ID is required'],
        index: true
    },
    orderNumber: {
        type: String,
        required: true,
        uppercase: true,
        trim: true
    },
    customer: {
        name: { type: String, required: [true, 'Customer name is required'], trim: true },
        email: { type: String, lowercase: true, trim: true },
        phone: { type: String, trim: true },
        address: {
            street: String,
            city: String,
            state: String,
            postalCode: String,
            country: { type: String, default: 'India' }
        }
    },
    items: {
        type: [OrderItemSchema],
        validate: {
            validator: function(items) {
                return items.length > 0;
            },
            message: 'Order must have at least one item'
        }
    },
    status: {
        type: String,
        enum: {
            values: ['pending', 'confirmed', 'processing', 'partial', 'shipped', 'delivered', 'cancelled', 'returned'],
            message: '{VALUE} is not a valid order status'
        },
        default: 'pending'
    },
    paymentStatus: {
        type: String,
        enum: ['pending', 'paid', 'failed', 'refunded', 'partial'],
        default: 'pending'
    },
    paymentMethod: {
        type: String,
        enum: ['cash', 'card', 'upi', 'bank_transfer', 'credit', 'other'],
        default: 'cash'
    },
    subtotal: {
        type: Number,
        required: true,
        min: [0, 'Subtotal cannot be negative']
    },
    discount: {
        type: Number,
        default: 0,
        min: [0, 'Discount cannot be negative']
    },
    tax: {
        type: Number,
        default: 0,
        min: [0, 'Tax cannot be negative']
    },
    shippingCharge: {
        type: Number,
        default: 0,
        min: [0, 'Shipping charge cannot be negative']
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
    shippingInfo: {
        carrier: String,
        trackingNumber: String,
        shippedAt: Date,
        estimatedDelivery: Date,
        deliveredAt: Date
    },
    source: {
        type: String,
        enum: ['pos', 'web', 'mobile', 'phone', 'other'],
        default: 'pos'
    },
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
    collection: 'orders'
});

// Indexes
OrderSchema.index({ tenant_id: 1, orderNumber: 1 }, { unique: true });
OrderSchema.index({ tenant_id: 1, status: 1 });
OrderSchema.index({ tenant_id: 1, createdAt: -1 });
OrderSchema.index({ tenant_id: 1, 'customer.email': 1 });
OrderSchema.index({ tenant_id: 1, 'customer.phone': 1 });
OrderSchema.index({ tenant_id: 1, 'items.product_id': 1 });
OrderSchema.index({ tenant_id: 1, 'items.variant_sku': 1 });
OrderSchema.index({ tenant_id: 1, paymentStatus: 1 });

// Pre-save hook to generate order number
OrderSchema.pre('save', async function() {
    // Generate order number if new
    if (!this.orderNumber && this.isNew) {
        const count = await mongoose.model('Order').countDocuments({ tenant_id: this.tenant_id });
        const date = new Date();
        const yearMonth = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}`;
        this.orderNumber = `ORD${yearMonth}${String(count + 1).padStart(6, '0')}`;
    }
    
    // Calculate totals
    if (this.items && this.items.length > 0) {
        this.subtotal = this.items.reduce((sum, item) => {
            item.totalPrice = (item.qty * item.unitPrice) - (item.discount || 0);
            return sum + item.totalPrice;
        }, 0);
        
        this.totalAmount = this.subtotal - (this.discount || 0) + (this.tax || 0) + (this.shippingCharge || 0);
    }
});

// Methods
OrderSchema.methods.toJSON = function() {
    const order = this.toObject();
    delete order.__v;
    return order;
};

OrderSchema.methods.canTransitionTo = function(newStatus) {
    const validTransitions = {
        'pending': ['confirmed', 'cancelled'],
        'confirmed': ['processing', 'cancelled'],
        'processing': ['partial', 'shipped', 'cancelled'],
        'partial': ['shipped', 'cancelled'],
        'shipped': ['delivered', 'returned'],
        'delivered': ['returned'],
        'cancelled': [],
        'returned': []
    };
    
    return validTransitions[this.status]?.includes(newStatus) || false;
};

OrderSchema.methods.isFullyFulfilled = function() {
    return this.items.every(item => item.fulfilledQty >= item.qty);
};

OrderSchema.methods.getTotalFulfilledQty = function() {
    return this.items.reduce((sum, item) => sum + item.fulfilledQty, 0);
};

OrderSchema.methods.getTotalOrderedQty = function() {
    return this.items.reduce((sum, item) => sum + item.qty, 0);
};

// Statics
OrderSchema.statics.findByTenant = function(tenantId, filters = {}, options = {}) {
    const { page = 1, limit = 20, sortBy = 'createdAt', sortOrder = -1 } = options;
    
    return this.find({
        tenant_id: tenantId,
        isDeleted: false,
        ...filters
    })
    .sort({ [sortBy]: sortOrder })
    .skip((page - 1) * limit)
    .limit(limit)
    .populate('createdBy', 'full_name email');
};

OrderSchema.statics.getTopSellers = async function(tenantId, days = 30, limit = 5) {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    
    return this.aggregate([
        { 
            $match: { 
                tenant_id: new mongoose.Types.ObjectId(tenantId),
                isDeleted: false,
                status: { $nin: ['cancelled', 'returned'] },
                createdAt: { $gte: startDate }
            }
        },
        { $unwind: '$items' },
        { 
            $group: { 
                _id: {
                    product_id: '$items.product_id',
                    variant_sku: '$items.variant_sku'
                },
                productName: { $first: '$items.productName' },
                variantAttributes: { $first: '$items.variantAttributes' },
                totalQty: { $sum: '$items.qty' },
                totalRevenue: { $sum: '$items.totalPrice' },
                orderCount: { $sum: 1 }
            }
        },
        { $sort: { totalQty: -1 } },
        { $limit: limit },
        { 
            $project: {
                _id: 0,
                product_id: '$_id.product_id',
                variant_sku: '$_id.variant_sku',
                productName: 1,
                variantAttributes: 1,
                totalQty: 1,
                totalRevenue: { $round: ['$totalRevenue', 2] },
                orderCount: 1
            }
        }
    ]);
};

OrderSchema.statics.getDailyRevenue = async function(tenantId, days = 7) {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    startDate.setHours(0, 0, 0, 0);
    
    return this.aggregate([
        { 
            $match: { 
                tenant_id: new mongoose.Types.ObjectId(tenantId),
                isDeleted: false,
                status: { $nin: ['cancelled', 'returned'] },
                createdAt: { $gte: startDate }
            }
        },
        { 
            $group: { 
                _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
                orderCount: { $sum: 1 },
                totalRevenue: { $sum: '$totalAmount' },
                itemsSold: { $sum: { $size: '$items' } }
            }
        },
        { $sort: { _id: 1 } },
        {
            $project: {
                _id: 0,
                date: '$_id',
                orderCount: 1,
                totalRevenue: { $round: ['$totalRevenue', 2] },
                itemsSold: 1
            }
        }
    ]);
};

const Order = mongoose.model('Order', OrderSchema);

module.exports = Order;
