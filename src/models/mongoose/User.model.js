const mongoose = require('mongoose');
const { Schema } = mongoose;

const UserSchema = new Schema({
    tenant_id: {
        type: Schema.Types.ObjectId,
        ref: 'Tenant',
        required: [true, 'Tenant ID is required'],
        index: true
    },
    full_name: {
        type: String,
        required: [true, 'Full name is required'],
        trim: true,
        maxlength: [100, 'Full name cannot exceed 100 characters']
    },
    username: {
        type: String,
        required: [true, 'Username is required'],
        trim: true,
        lowercase: true,
        minlength: [3, 'Username must be at least 3 characters'],
        maxlength: [50, 'Username cannot exceed 50 characters']
    },
    email: {
        type: String,
        required: [true, 'Email is required'],
        lowercase: true,
        trim: true
    },
    mobile: {
        type: String,
        trim: true
    },
    password: {
        type: String,
        required: [true, 'Password is required'],
        minlength: [6, 'Password must be at least 6 characters'],
        select: false
    },
    role: {
        type: String,
        enum: {
            values: ['owner', 'manager', 'staff'],
            message: '{VALUE} is not a valid role'
        },
        default: 'staff'
    },
    permissions: {
        canManageUsers: { type: Boolean, default: false },
        canManageProducts: { type: Boolean, default: true },
        canManageOrders: { type: Boolean, default: true },
        canManageSuppliers: { type: Boolean, default: false },
        canManagePurchaseOrders: { type: Boolean, default: false },
        canViewReports: { type: Boolean, default: false },
        canManageSettings: { type: Boolean, default: false }
    },
    status: {
        type: String,
        enum: ['active', 'inactive', 'suspended'],
        default: 'active'
    },
    lastLogin: {
        type: Date
    },
    refreshToken: {
        type: String,
        select: false
    },
    isDeleted: {
        type: Boolean,
        default: false
    }
}, {
    timestamps: true,
    collection: 'users'
});

// Compound unique indexes
UserSchema.index({ tenant_id: 1, email: 1 }, { unique: true });
UserSchema.index({ tenant_id: 1, username: 1 }, { unique: true });
UserSchema.index({ tenant_id: 1, role: 1 });
UserSchema.index({ tenant_id: 1, status: 1 });

// Pre-save hook to set role-based permissions
UserSchema.pre('save', function() {
    if (this.isModified('role')) {
        const rolePermissions = {
            owner: {
                canManageUsers: true,
                canManageProducts: true,
                canManageOrders: true,
                canManageSuppliers: true,
                canManagePurchaseOrders: true,
                canViewReports: true,
                canManageSettings: true
            },
            manager: {
                canManageUsers: false,
                canManageProducts: true,
                canManageOrders: true,
                canManageSuppliers: true,
                canManagePurchaseOrders: true,
                canViewReports: true,
                canManageSettings: false
            },
            staff: {
                canManageUsers: false,
                canManageProducts: true,
                canManageOrders: true,
                canManageSuppliers: false,
                canManagePurchaseOrders: false,
                canViewReports: false,
                canManageSettings: false
            }
        };
        
        this.permissions = rolePermissions[this.role] || rolePermissions.staff;
    }
});

// Methods
UserSchema.methods.toJSON = function() {
    const user = this.toObject();
    delete user.password;
    delete user.refreshToken;
    delete user.__v;
    return user;
};

UserSchema.methods.hasPermission = function(permission) {
    return this.permissions[permission] === true;
};

// Statics
UserSchema.statics.findByEmailWithinTenant = function(tenantId, email) {
    return this.findOne({ 
        tenant_id: tenantId, 
        email, 
        isDeleted: false 
    }).select('+password');
};

UserSchema.statics.findActiveByTenant = function(tenantId) {
    return this.find({ 
        tenant_id: tenantId, 
        isDeleted: false, 
        status: 'active' 
    });
};

const User = mongoose.model('User', UserSchema);

module.exports = User;
