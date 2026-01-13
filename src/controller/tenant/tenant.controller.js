const { Tenant, User } = require('../../models/mongoose');
const { generateHashPassword, checkHashPassword } = require('../../service/hash/hash.service');
const { generateAccessToken, generateRefreshToken, verifyRefreshToken } = require('../../service/jwt/jwt.service');
const { HttpException } = require('../../utility/exception/httpException');
const { logError, logInfo } = require('../../utility/logger/logger.utility');

/**
 * Register a new tenant with owner account
 * This is the entry point for new businesses
 */
exports.registerTenant = async (req, res) => {
    try {
        const { 
            tenantName, 
            tenantSlug,
            ownerName, 
            email, 
            password, 
            mobile,
            username 
        } = req.body;

        // Generate slug from tenant name if not provided
        const slug = tenantSlug || tenantName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

        // Check if tenant slug already exists
        const existingTenant = await Tenant.findOne({ slug });
        if (existingTenant) {
            throw new HttpException(409, 'A business with this name already exists');
        }

        // Check if email already exists across all tenants
        const existingUser = await User.findOne({ email: email.toLowerCase() });
        if (existingUser) {
            throw new HttpException(409, 'Email is already registered');
        }

        // Create tenant
        const tenant = await Tenant.create({
            name: tenantName,
            slug,
            email: email.toLowerCase(),
            phone: mobile,
            subscription: {
                plan: 'free',
                status: 'active',
                startDate: new Date()
            },
            status: 'active'
        });

        // Hash password
        const hashedPassword = await generateHashPassword(password);

        // Create owner user
        const owner = await User.create({
            tenant_id: tenant._id,
            full_name: ownerName,
            username: username || email.split('@')[0],
            email: email.toLowerCase(),
            mobile,
            password: hashedPassword,
            role: 'owner',
            status: 'active'
        });

        // Generate tokens
        const accessToken = await generateAccessToken(owner, tenant);
        const refreshToken = await generateRefreshToken(owner);

        // Update user with refresh token
        owner.refreshToken = refreshToken;
        owner.lastLogin = new Date();
        await owner.save();

        logInfo('Tenant registered successfully', { 
            tenantId: tenant._id, 
            tenantSlug: slug,
            ownerId: owner._id 
        });

        return res.status(201).json({
            success: true,
            message: 'Business registered successfully',
            status_code: 201,
            data: {
                tenant: {
                    id: tenant._id,
                    name: tenant.name,
                    slug: tenant.slug,
                    subscription: tenant.subscription
                },
                user: {
                    id: owner._id,
                    full_name: owner.full_name,
                    email: owner.email,
                    role: owner.role
                },
                tokens: {
                    access_token: accessToken,
                    refresh_token: refreshToken,
                    token_type: 'Bearer',
                    expires_in: '24h'
                }
            }
        });

    } catch (error) {
        logError('Tenant Registration', error?.message);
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
 * Login to a tenant
 */
exports.login = async (req, res) => {
    try {
        const { email, password, tenantSlug } = req.body;

        // Build query - optionally filter by tenant
        const userQuery = { 
            email: email.toLowerCase(),
            isDeleted: false,
            status: 'active'
        };

        // If tenant slug provided, find tenant first
        let tenant = null;
        if (tenantSlug) {
            tenant = await Tenant.findBySlug(tenantSlug);
            if (!tenant) {
                throw new HttpException(404, 'Business not found');
            }
            userQuery.tenant_id = tenant._id;
        }

        // Find user with password
        const user = await User.findOne(userQuery).select('+password');

        if (!user) {
            throw new HttpException(401, 'Invalid email or password');
        }

        // Fetch tenant if not already fetched
        if (!tenant) {
            tenant = await Tenant.findOne({ 
                _id: user.tenant_id, 
                isDeleted: false 
            });
            
            if (!tenant) {
                throw new HttpException(403, 'Business account not found');
            }
        }

        // Check tenant status
        if (tenant.status !== 'active') {
            throw new HttpException(403, `Business account is ${tenant.status}`);
        }

        // Check subscription
        if (tenant.subscription.status !== 'active') {
            throw new HttpException(403, `Business subscription is ${tenant.subscription.status}`);
        }

        // Verify password
        const isPasswordValid = await checkHashPassword(password, user.password);
        if (!isPasswordValid) {
            throw new HttpException(401, 'Invalid email or password');
        }

        // Generate tokens
        const accessToken = await generateAccessToken(user, tenant);
        const refreshToken = await generateRefreshToken(user);

        // Update user
        user.refreshToken = refreshToken;
        user.lastLogin = new Date();
        await user.save();

        logInfo('User logged in', { 
            userId: user._id, 
            tenantId: tenant._id 
        });

        return res.status(200).json({
            success: true,
            message: 'Login successful',
            status_code: 200,
            data: {
                tenant: {
                    id: tenant._id,
                    name: tenant.name,
                    slug: tenant.slug,
                    settings: tenant.settings
                },
                user: {
                    id: user._id,
                    full_name: user.full_name,
                    email: user.email,
                    role: user.role,
                    permissions: user.permissions
                },
                tokens: {
                    access_token: accessToken,
                    refresh_token: refreshToken,
                    token_type: 'Bearer',
                    expires_in: '24h'
                }
            }
        });

    } catch (error) {
        logError('User Login', error?.message);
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
 * Refresh access token
 */
exports.refreshToken = async (req, res) => {
    try {
        const { refresh_token } = req.body;

        if (!refresh_token) {
            throw new HttpException(401, 'Refresh token is required');
        }

        const tokenResult = await verifyRefreshToken(refresh_token);
        if (!tokenResult.success) {
            throw new HttpException(401, 'Invalid refresh token');
        }

        // Find user
        const user = await User.findOne({
            _id: tokenResult.data.sub,
            isDeleted: false,
            status: 'active'
        }).select('+refreshToken');

        if (!user) {
            throw new HttpException(401, 'User not found');
        }

        // Verify stored refresh token matches
        if (user.refreshToken !== refresh_token) {
            throw new HttpException(401, 'Invalid refresh token');
        }

        // Find tenant
        const tenant = await Tenant.findOne({
            _id: user.tenant_id,
            isDeleted: false,
            status: 'active'
        });

        if (!tenant) {
            throw new HttpException(403, 'Tenant not found or inactive');
        }

        // Generate new tokens
        const newAccessToken = await generateAccessToken(user, tenant);
        const newRefreshToken = await generateRefreshToken(user);

        // Update stored refresh token
        user.refreshToken = newRefreshToken;
        await user.save();

        return res.status(200).json({
            success: true,
            message: 'Tokens refreshed successfully',
            status_code: 200,
            data: {
                tokens: {
                    access_token: newAccessToken,
                    refresh_token: newRefreshToken,
                    token_type: 'Bearer',
                    expires_in: '24h'
                }
            }
        });

    } catch (error) {
        logError('Token Refresh', error?.message);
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
 * Get current user profile
 */
exports.getProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user.id);
        
        if (!user) {
            throw new HttpException(404, 'User not found');
        }

        return res.status(200).json({
            success: true,
            message: 'Profile fetched successfully',
            status_code: 200,
            data: {
                user: {
                    id: user._id,
                    full_name: user.full_name,
                    username: user.username,
                    email: user.email,
                    mobile: user.mobile,
                    role: user.role,
                    permissions: user.permissions,
                    lastLogin: user.lastLogin,
                    createdAt: user.createdAt
                },
                tenant: req.tenant
            }
        });

    } catch (error) {
        logError('Get Profile', error?.message);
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
 * Invite user to tenant (Owner/Manager only)
 */
exports.inviteUser = async (req, res) => {
    try {
        const { full_name, email, mobile, role, password } = req.body;
        const tenantId = req.tenant._id;

        // Validate role
        if (!['manager', 'staff'].includes(role)) {
            throw new HttpException(400, 'Invalid role. Must be manager or staff');
        }

        // Check if user already exists in tenant
        const existingUser = await User.findOne({ 
            tenant_id: tenantId, 
            email: email.toLowerCase() 
        });
        
        if (existingUser) {
            throw new HttpException(409, 'User with this email already exists in your business');
        }

        // Hash password
        const hashedPassword = await generateHashPassword(password);

        // Create user
        const newUser = await User.create({
            tenant_id: tenantId,
            full_name,
            username: email.split('@')[0] + '_' + Date.now().toString(36),
            email: email.toLowerCase(),
            mobile,
            password: hashedPassword,
            role,
            status: 'active'
        });

        logInfo('User invited to tenant', { 
            userId: newUser._id, 
            tenantId, 
            role,
            invitedBy: req.user.id 
        });

        return res.status(201).json({
            success: true,
            message: 'User added successfully',
            status_code: 201,
            data: {
                user: {
                    id: newUser._id,
                    full_name: newUser.full_name,
                    email: newUser.email,
                    role: newUser.role,
                    permissions: newUser.permissions
                }
            }
        });

    } catch (error) {
        logError('Invite User', error?.message);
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
 * List tenant users
 */
exports.listUsers = async (req, res) => {
    try {
        const tenantId = req.tenant._id;
        const { role, status, page = 1, limit = 20 } = req.query;

        const query = { tenant_id: tenantId, isDeleted: false };
        if (role) query.role = role;
        if (status) query.status = status;

        const users = await User.find(query)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(parseInt(limit));

        const total = await User.countDocuments(query);

        return res.status(200).json({
            success: true,
            message: 'Users fetched successfully',
            status_code: 200,
            pagination: {
                total,
                totalPages: Math.ceil(total / limit),
                currentPage: parseInt(page),
                perPage: parseInt(limit)
            },
            data: users
        });

    } catch (error) {
        logError('List Users', error?.message);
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
 * Get tenant settings
 */
exports.getTenantSettings = async (req, res) => {
    try {
        const tenant = await Tenant.findById(req.tenant._id);
        
        return res.status(200).json({
            success: true,
            message: 'Settings fetched successfully',
            status_code: 200,
            data: {
                settings: tenant.settings,
                subscription: tenant.subscription
            }
        });

    } catch (error) {
        logError('Get Tenant Settings', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};

/**
 * Update tenant settings (Owner only)
 */
exports.updateTenantSettings = async (req, res) => {
    try {
        const { settings } = req.body;

        const tenant = await Tenant.findByIdAndUpdate(
            req.tenant._id,
            { $set: { settings: { ...req.tenant.settings, ...settings } } },
            { new: true }
        );

        return res.status(200).json({
            success: true,
            message: 'Settings updated successfully',
            status_code: 200,
            data: {
                settings: tenant.settings
            }
        });

    } catch (error) {
        logError('Update Tenant Settings', error?.message);
        return res.status(500).json({
            success: false,
            message: 'INTERNAL_SERVER_ERROR',
            status_code: 500
        });
    }
};
