const mongoose = require('mongoose');
const { Schema } = mongoose;

const TenantSchema = new Schema({
    name: {
        type: String,
        required: [true, 'Tenant name is required'],
        trim: true,
        maxlength: [100, 'Tenant name cannot exceed 100 characters']
    },
    slug: {
        type: String,
        required: [true, 'Tenant slug is required'],
        unique: true,
        lowercase: true,
        trim: true,
        match: [/^[a-z0-9-]+$/, 'Slug can only contain lowercase letters, numbers, and hyphens']
    },
    email: {
        type: String,
        required: [true, 'Contact email is required'],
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
    settings: {
        currency: { type: String, default: 'INR' },
        timezone: { type: String, default: 'Asia/Kolkata' },
        lowStockThreshold: { type: Number, default: 10 },
        dateFormat: { type: String, default: 'DD/MM/YYYY' }
    },
    subscription: {
        plan: { 
            type: String, 
            enum: ['free', 'starter', 'professional', 'enterprise'],
            default: 'free'
        },
        status: { 
            type: String, 
            enum: ['active', 'inactive', 'suspended', 'cancelled'],
            default: 'active'
        },
        startDate: { type: Date, default: Date.now },
        endDate: Date
    },
    status: {
        type: String,
        enum: ['active', 'inactive', 'suspended'],
        default: 'active'
    },
    isDeleted: {
        type: Boolean,
        default: false
    }
}, {
    timestamps: true,
    collection: 'tenants'
});

// Indexes
// TenantSchema.index({ slug: 1 }, { unique: true }); // Already defined in schema path
TenantSchema.index({ status: 1 });
TenantSchema.index({ 'subscription.status': 1 });

// Methods
TenantSchema.methods.toJSON = function() {
    const tenant = this.toObject();
    delete tenant.__v;
    return tenant;
};

// Statics
TenantSchema.statics.findBySlug = function(slug) {
    return this.findOne({ slug, isDeleted: false, status: 'active' });
};

const Tenant = mongoose.model('Tenant', TenantSchema);

module.exports = Tenant;
