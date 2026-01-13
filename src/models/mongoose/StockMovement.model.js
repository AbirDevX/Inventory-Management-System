const mongoose = require('mongoose');
const { Schema } = mongoose;

const StockMovementSchema = new Schema({
    tenant_id: {
        type: Schema.Types.ObjectId,
        ref: 'Tenant',
        required: [true, 'Tenant ID is required'],
        index: true
    },
    product_id: {
        type: Schema.Types.ObjectId,
        ref: 'Product',
        required: [true, 'Product ID is required']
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
    type: {
        type: String,
        enum: {
            values: ['purchase', 'sale', 'return', 'adjustment', 'transfer', 'damage', 'initial'],
            message: '{VALUE} is not a valid movement type'
        },
        required: [true, 'Movement type is required']
    },
    quantity: {
        type: Number,
        required: [true, 'Quantity is required']
        // Can be positive (in) or negative (out)
    },
    previousStock: {
        type: Number,
        required: true
    },
    balanceAfter: {
        type: Number,
        required: true
    },
    reference: {
        type: {
            type: String,
            enum: ['order', 'purchase_order', 'return', 'manual', 'system']
        },
        id: {
            type: Schema.Types.ObjectId
        },
        number: {
            type: String
        }
    },
    unitCost: {
        type: Number,
        min: 0
    },
    totalCost: {
        type: Number,
        min: 0
    },
    reason: {
        type: String,
        maxlength: [500, 'Reason cannot exceed 500 characters']
    },
    notes: {
        type: String,
        maxlength: [1000, 'Notes cannot exceed 1000 characters']
    },
    createdBy: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    createdByName: {
        type: String
    }
}, {
    timestamps: true,
    collection: 'stock_movements'
});

// Indexes for efficient queries
StockMovementSchema.index({ tenant_id: 1, createdAt: -1 });
StockMovementSchema.index({ tenant_id: 1, product_id: 1, createdAt: -1 });
StockMovementSchema.index({ tenant_id: 1, variant_sku: 1, createdAt: -1 });
StockMovementSchema.index({ tenant_id: 1, type: 1, createdAt: -1 });
StockMovementSchema.index({ tenant_id: 1, 'reference.type': 1, 'reference.id': 1 });

// Read-only - no updates allowed
StockMovementSchema.pre('findOneAndUpdate', function() {
    throw new Error('Stock movements cannot be updated. Create a new adjustment instead.');
});

// Methods
StockMovementSchema.methods.toJSON = function() {
    const movement = this.toObject();
    delete movement.__v;
    return movement;
};

// Statics
StockMovementSchema.statics.recordMovement = async function(data) {
    return this.create(data);
};

StockMovementSchema.statics.findByTenant = function(tenantId, filters = {}, options = {}) {
    const { page = 1, limit = 50, sortBy = 'createdAt', sortOrder = -1 } = options;
    
    return this.find({
        tenant_id: tenantId,
        ...filters
    })
    .sort({ [sortBy]: sortOrder })
    .skip((page - 1) * limit)
    .limit(limit)
    .populate('createdBy', 'full_name email');
};

StockMovementSchema.statics.getProductHistory = function(tenantId, productId, variantSku = null, options = {}) {
    const { page = 1, limit = 50 } = options;
    
    const query = {
        tenant_id: tenantId,
        product_id: productId
    };
    
    if (variantSku) {
        query.variant_sku = variantSku;
    }
    
    return this.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('createdBy', 'full_name email');
};

StockMovementSchema.statics.getMovementSummary = async function(tenantId, startDate, endDate) {
    return this.aggregate([
        { 
            $match: { 
                tenant_id: new mongoose.Types.ObjectId(tenantId),
                createdAt: { 
                    $gte: new Date(startDate), 
                    $lte: new Date(endDate) 
                }
            }
        },
        { 
            $group: { 
                _id: '$type',
                count: { $sum: 1 },
                totalQuantity: { $sum: '$quantity' },
                totalCost: { $sum: '$totalCost' }
            }
        },
        { $sort: { _id: 1 } }
    ]);
};

StockMovementSchema.statics.getDailyMovements = async function(tenantId, days = 7) {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    startDate.setHours(0, 0, 0, 0);
    
    return this.aggregate([
        { 
            $match: { 
                tenant_id: new mongoose.Types.ObjectId(tenantId),
                createdAt: { $gte: startDate }
            }
        },
        { 
            $group: { 
                _id: { 
                    date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
                    type: '$type'
                },
                count: { $sum: 1 },
                totalQuantity: { $sum: { $abs: '$quantity' } }
            }
        },
        { 
            $group: {
                _id: '$_id.date',
                movements: {
                    $push: {
                        type: '$_id.type',
                        count: '$count',
                        quantity: '$totalQuantity'
                    }
                },
                totalCount: { $sum: '$count' }
            }
        },
        { $sort: { _id: 1 } }
    ]);
};

const StockMovement = mongoose.model('StockMovement', StockMovementSchema);

module.exports = StockMovement;
