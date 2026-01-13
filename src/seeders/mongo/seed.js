/**
 * Seed Script for Multi-Tenant Inventory Management System
 * Creates 2 tenants with sample data for testing
 * 
 * Usage: npm run seed
 */

require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const { connectMongoDB, disconnectMongoDB } = require('../../config/mongoose.config');
const { Tenant, User, Product, Supplier, PurchaseOrder, Order, StockMovement } = require('../../models/mongoose');

const SALT_ROUNDS = 10;

// Sample data
const tenants = [
    {
        name: 'Fashion Hub Store',
        slug: 'fashion-hub',
        email: 'admin@fashionhub.com',
        phone: '+91 9876543210',
        address: {
            street: '123 Fashion Street',
            city: 'Mumbai',
            state: 'Maharashtra',
            postalCode: '400001',
            country: 'India'
        },
        settings: {
            currency: 'INR',
            timezone: 'Asia/Kolkata',
            lowStockThreshold: 10
        },
        users: [
            { full_name: 'Raj Patel', username: 'raj.owner', email: 'raj@fashionhub.com', role: 'owner', password: 'owner123' },
            { full_name: 'Priya Sharma', username: 'priya.manager', email: 'priya@fashionhub.com', role: 'manager', password: 'manager123' },
            { full_name: 'Arun Kumar', username: 'arun.staff', email: 'arun@fashionhub.com', role: 'staff', password: 'staff123' }
        ],
        products: [
            {
                name: 'Classic Cotton T-Shirt',
                description: 'Comfortable 100% cotton t-shirt for everyday wear',
                category: 'Apparel',
                brand: 'FashionHub',
                hasVariants: true,
                variantAttributes: [
                    { name: 'Size', values: ['S', 'M', 'L', 'XL'] },
                    { name: 'Color', values: ['White', 'Black', 'Navy'] }
                ],
                variants: [
                    { sku: 'TSH-WHT-S', attributes: { Size: 'S', Color: 'White' }, price: 499, costPrice: 250, stock: 50, reorderLevel: 10 },
                    { sku: 'TSH-WHT-M', attributes: { Size: 'M', Color: 'White' }, price: 499, costPrice: 250, stock: 75, reorderLevel: 15 },
                    { sku: 'TSH-WHT-L', attributes: { Size: 'L', Color: 'White' }, price: 499, costPrice: 250, stock: 60, reorderLevel: 15 },
                    { sku: 'TSH-WHT-XL', attributes: { Size: 'XL', Color: 'White' }, price: 549, costPrice: 280, stock: 40, reorderLevel: 10 },
                    { sku: 'TSH-BLK-S', attributes: { Size: 'S', Color: 'Black' }, price: 499, costPrice: 250, stock: 45, reorderLevel: 10 },
                    { sku: 'TSH-BLK-M', attributes: { Size: 'M', Color: 'Black' }, price: 499, costPrice: 250, stock: 80, reorderLevel: 15 },
                    { sku: 'TSH-BLK-L', attributes: { Size: 'L', Color: 'Black' }, price: 499, costPrice: 250, stock: 55, reorderLevel: 15 },
                    { sku: 'TSH-BLK-XL', attributes: { Size: 'XL', Color: 'Black' }, price: 549, costPrice: 280, stock: 35, reorderLevel: 10 },
                    { sku: 'TSH-NVY-S', attributes: { Size: 'S', Color: 'Navy' }, price: 499, costPrice: 250, stock: 30, reorderLevel: 10 },
                    { sku: 'TSH-NVY-M', attributes: { Size: 'M', Color: 'Navy' }, price: 499, costPrice: 250, stock: 8, reorderLevel: 15 }, // Low stock
                    { sku: 'TSH-NVY-L', attributes: { Size: 'L', Color: 'Navy' }, price: 499, costPrice: 250, stock: 40, reorderLevel: 15 },
                    { sku: 'TSH-NVY-XL', attributes: { Size: 'XL', Color: 'Navy' }, price: 549, costPrice: 280, stock: 25, reorderLevel: 10 }
                ]
            },
            {
                name: 'Slim Fit Denim Jeans',
                description: 'Premium quality slim fit denim jeans',
                category: 'Apparel',
                brand: 'DenimCo',
                hasVariants: true,
                variantAttributes: [
                    { name: 'Size', values: ['30', '32', '34', '36'] },
                    { name: 'Wash', values: ['Light', 'Dark'] }
                ],
                variants: [
                    { sku: 'JNS-LT-30', attributes: { Size: '30', Wash: 'Light' }, price: 1299, costPrice: 700, stock: 25, reorderLevel: 8 },
                    { sku: 'JNS-LT-32', attributes: { Size: '32', Wash: 'Light' }, price: 1299, costPrice: 700, stock: 35, reorderLevel: 10 },
                    { sku: 'JNS-LT-34', attributes: { Size: '34', Wash: 'Light' }, price: 1299, costPrice: 700, stock: 30, reorderLevel: 10 },
                    { sku: 'JNS-LT-36', attributes: { Size: '36', Wash: 'Light' }, price: 1349, costPrice: 750, stock: 20, reorderLevel: 8 },
                    { sku: 'JNS-DK-30', attributes: { Size: '30', Wash: 'Dark' }, price: 1299, costPrice: 700, stock: 5, reorderLevel: 8 }, // Low stock
                    { sku: 'JNS-DK-32', attributes: { Size: '32', Wash: 'Dark' }, price: 1299, costPrice: 700, stock: 40, reorderLevel: 10 },
                    { sku: 'JNS-DK-34', attributes: { Size: '34', Wash: 'Dark' }, price: 1299, costPrice: 700, stock: 35, reorderLevel: 10 },
                    { sku: 'JNS-DK-36', attributes: { Size: '36', Wash: 'Dark' }, price: 1349, costPrice: 750, stock: 18, reorderLevel: 8 }
                ]
            },
            {
                name: 'Leather Wallet',
                description: 'Genuine leather bifold wallet',
                category: 'Accessories',
                brand: 'LeatherCraft',
                hasVariants: false,
                baseSku: 'WAL-BRN-001',
                basePrice: 799,
                baseCostPrice: 400,
                baseStock: 100,
                baseReorderLevel: 20
            },
            {
                name: 'Canvas Sneakers',
                description: 'Comfortable canvas sneakers for casual wear',
                category: 'Footwear',
                brand: 'StepUp',
                hasVariants: true,
                variantAttributes: [
                    { name: 'Size', values: ['7', '8', '9', '10', '11'] },
                    { name: 'Color', values: ['White', 'Black'] }
                ],
                variants: [
                    { sku: 'SNK-WHT-7', attributes: { Size: '7', Color: 'White' }, price: 1499, costPrice: 800, stock: 15, reorderLevel: 5 },
                    { sku: 'SNK-WHT-8', attributes: { Size: '8', Color: 'White' }, price: 1499, costPrice: 800, stock: 20, reorderLevel: 8 },
                    { sku: 'SNK-WHT-9', attributes: { Size: '9', Color: 'White' }, price: 1499, costPrice: 800, stock: 25, reorderLevel: 8 },
                    { sku: 'SNK-WHT-10', attributes: { Size: '10', Color: 'White' }, price: 1499, costPrice: 800, stock: 18, reorderLevel: 8 },
                    { sku: 'SNK-WHT-11', attributes: { Size: '11', Color: 'White' }, price: 1499, costPrice: 800, stock: 12, reorderLevel: 5 },
                    { sku: 'SNK-BLK-7', attributes: { Size: '7', Color: 'Black' }, price: 1499, costPrice: 800, stock: 18, reorderLevel: 5 },
                    { sku: 'SNK-BLK-8', attributes: { Size: '8', Color: 'Black' }, price: 1499, costPrice: 800, stock: 22, reorderLevel: 8 },
                    { sku: 'SNK-BLK-9', attributes: { Size: '9', Color: 'Black' }, price: 1499, costPrice: 800, stock: 28, reorderLevel: 8 },
                    { sku: 'SNK-BLK-10', attributes: { Size: '10', Color: 'Black' }, price: 1499, costPrice: 800, stock: 20, reorderLevel: 8 },
                    { sku: 'SNK-BLK-11', attributes: { Size: '11', Color: 'Black' }, price: 1499, costPrice: 800, stock: 10, reorderLevel: 5 }
                ]
            }
        ],
        suppliers: [
            {
                name: 'Mumbai Textiles Ltd',
                contactPerson: { name: 'Suresh Mehta', email: 'suresh@mumbaitextiles.com', phone: '+91 9812345678' },
                email: 'orders@mumbaitextiles.com',
                phone: '+91 22 12345678',
                address: { street: '456 Textile Lane', city: 'Mumbai', state: 'Maharashtra', postalCode: '400002' },
                paymentTerms: 'net30',
                gstNumber: '27AABCT1234F1ZP'
            },
            {
                name: 'Delhi Fashion Supplies',
                contactPerson: { name: 'Amit Gupta', email: 'amit@delhifashion.com', phone: '+91 9887654321' },
                email: 'sales@delhifashion.com',
                phone: '+91 11 98765432',
                address: { street: '789 Fashion Mall', city: 'Delhi', state: 'Delhi', postalCode: '110001' },
                paymentTerms: 'net15',
                gstNumber: '07AABCD5678G1ZQ'
            }
        ]
    },
    {
        name: 'TechGadgets Pro',
        slug: 'techgadgets-pro',
        email: 'admin@techgadgets.com',
        phone: '+91 9123456780',
        address: {
            street: '456 Tech Park',
            city: 'Bangalore',
            state: 'Karnataka',
            postalCode: '560001',
            country: 'India'
        },
        settings: {
            currency: 'INR',
            timezone: 'Asia/Kolkata',
            lowStockThreshold: 5
        },
        users: [
            { full_name: 'Vikram Singh', username: 'vikram.owner', email: 'vikram@techgadgets.com', role: 'owner', password: 'owner456' },
            { full_name: 'Anita Reddy', username: 'anita.manager', email: 'anita@techgadgets.com', role: 'manager', password: 'manager456' },
            { full_name: 'Kiran Rao', username: 'kiran.staff', email: 'kiran@techgadgets.com', role: 'staff', password: 'staff456' }
        ],
        products: [
            {
                name: 'Wireless Bluetooth Earbuds',
                description: 'Premium wireless earbuds with noise cancellation',
                category: 'Audio',
                brand: 'SoundMax',
                hasVariants: true,
                variantAttributes: [
                    { name: 'Color', values: ['Black', 'White', 'Blue'] }
                ],
                variants: [
                    { sku: 'EBD-BLK', attributes: { Color: 'Black' }, price: 2999, costPrice: 1500, stock: 45, reorderLevel: 10 },
                    { sku: 'EBD-WHT', attributes: { Color: 'White' }, price: 2999, costPrice: 1500, stock: 38, reorderLevel: 10 },
                    { sku: 'EBD-BLU', attributes: { Color: 'Blue' }, price: 2999, costPrice: 1500, stock: 3, reorderLevel: 10 } // Low stock
                ]
            },
            {
                name: 'Smart Watch Pro',
                description: 'Feature-rich smartwatch with health monitoring',
                category: 'Wearables',
                brand: 'TechTime',
                hasVariants: true,
                variantAttributes: [
                    { name: 'Size', values: ['40mm', '44mm'] },
                    { name: 'Band', values: ['Silicon', 'Metal'] }
                ],
                variants: [
                    { sku: 'SWT-40-SIL', attributes: { Size: '40mm', Band: 'Silicon' }, price: 5999, costPrice: 3200, stock: 20, reorderLevel: 5 },
                    { sku: 'SWT-40-MTL', attributes: { Size: '40mm', Band: 'Metal' }, price: 6999, costPrice: 3800, stock: 15, reorderLevel: 5 },
                    { sku: 'SWT-44-SIL', attributes: { Size: '44mm', Band: 'Silicon' }, price: 6499, costPrice: 3500, stock: 25, reorderLevel: 5 },
                    { sku: 'SWT-44-MTL', attributes: { Size: '44mm', Band: 'Metal' }, price: 7499, costPrice: 4100, stock: 12, reorderLevel: 5 }
                ]
            },
            {
                name: 'USB-C Hub 7-in-1',
                description: 'Multi-port USB-C hub with HDMI, USB 3.0, and SD card reader',
                category: 'Accessories',
                brand: 'ConnectPro',
                hasVariants: false,
                baseSku: 'HUB-7IN1-SLV',
                basePrice: 1999,
                baseCostPrice: 1000,
                baseStock: 60,
                baseReorderLevel: 15
            },
            {
                name: 'Portable Power Bank 20000mAh',
                description: 'High capacity power bank with fast charging',
                category: 'Power',
                brand: 'PowerMax',
                hasVariants: true,
                variantAttributes: [
                    { name: 'Color', values: ['Black', 'White'] }
                ],
                variants: [
                    { sku: 'PWB-20K-BLK', attributes: { Color: 'Black' }, price: 1499, costPrice: 750, stock: 80, reorderLevel: 20 },
                    { sku: 'PWB-20K-WHT', attributes: { Color: 'White' }, price: 1499, costPrice: 750, stock: 65, reorderLevel: 20 }
                ]
            },
            {
                name: 'Mechanical Gaming Keyboard',
                description: 'RGB mechanical keyboard with Cherry MX switches',
                category: 'Gaming',
                brand: 'GamePro',
                hasVariants: true,
                variantAttributes: [
                    { name: 'Switch', values: ['Red', 'Blue', 'Brown'] }
                ],
                variants: [
                    { sku: 'KBD-MX-RED', attributes: { Switch: 'Red' }, price: 4999, costPrice: 2800, stock: 18, reorderLevel: 5 },
                    { sku: 'KBD-MX-BLU', attributes: { Switch: 'Blue' }, price: 4999, costPrice: 2800, stock: 22, reorderLevel: 5 },
                    { sku: 'KBD-MX-BRN', attributes: { Switch: 'Brown' }, price: 4999, costPrice: 2800, stock: 15, reorderLevel: 5 }
                ]
            }
        ],
        suppliers: [
            {
                name: 'Shenzhen Electronics Co',
                contactPerson: { name: 'Li Wei', email: 'li.wei@szelectronics.com', phone: '+86 755 12345678' },
                email: 'sales@szelectronics.com',
                phone: '+86 755 87654321',
                address: { street: '123 Tech Zone', city: 'Shenzhen', state: 'Guangdong', country: 'China' },
                paymentTerms: 'net45'
            },
            {
                name: 'Bangalore Tech Distributors',
                contactPerson: { name: 'Ramesh Kumar', email: 'ramesh@blrtech.com', phone: '+91 9845123456' },
                email: 'orders@blrtech.com',
                phone: '+91 80 23456789',
                address: { street: '789 Electronic City', city: 'Bangalore', state: 'Karnataka', postalCode: '560100' },
                paymentTerms: 'net30',
                gstNumber: '29AABCB9876H1ZR'
            }
        ]
    }
];

async function seedDatabase() {
    console.log('🌱 Starting database seed...\n');

    try {
        // Connect to MongoDB
        await connectMongoDB();
        console.log('✅ Connected to MongoDB\n');

        // Clear existing data
        console.log('🧹 Clearing existing data...');
        await Promise.all([
            Tenant.deleteMany({}),
            User.deleteMany({}),
            Product.deleteMany({}),
            Supplier.deleteMany({}),
            PurchaseOrder.deleteMany({}),
            Order.deleteMany({}),
            StockMovement.deleteMany({})
        ]);
        console.log('✅ Cleared all collections\n');

        for (const tenantData of tenants) {
            console.log(`📦 Creating tenant: ${tenantData.name}`);

            // Create tenant
            const tenant = await Tenant.create({
                name: tenantData.name,
                slug: tenantData.slug,
                email: tenantData.email,
                phone: tenantData.phone,
                address: tenantData.address,
                settings: tenantData.settings,
                subscription: { plan: 'professional', status: 'active', startDate: new Date() },
                status: 'active'
            });
            console.log(`   ✅ Tenant created: ${tenant.slug}`);

            // Create users
            let ownerId;
            for (const userData of tenantData.users) {
                const hashedPassword = await bcrypt.hash(userData.password, SALT_ROUNDS);
                const user = await User.create({
                    tenant_id: tenant._id,
                    full_name: userData.full_name,
                    username: userData.username,
                    email: userData.email,
                    password: hashedPassword,
                    role: userData.role,
                    status: 'active'
                });
                if (userData.role === 'owner') ownerId = user._id;
                console.log(`   ✅ User created: ${userData.email} (${userData.role})`);
            }

            // Create products
            for (const productData of tenantData.products) {
                const product = await Product.create({
                    tenant_id: tenant._id,
                    ...productData,
                    status: 'active',
                    createdBy: ownerId
                });
                console.log(`   ✅ Product created: ${product.name}`);

                // Create initial stock movements
                if (productData.hasVariants) {
                    for (const variant of productData.variants) {
                        if (variant.stock > 0) {
                            await StockMovement.create({
                                tenant_id: tenant._id,
                                product_id: product._id,
                                productName: product.name,
                                variant_sku: variant.sku,
                                type: 'initial',
                                quantity: variant.stock,
                                previousStock: 0,
                                balanceAfter: variant.stock,
                                reference: { type: 'system' },
                                reason: 'Initial stock from seed',
                                createdBy: ownerId
                            });
                        }
                    }
                } else if (productData.baseStock > 0) {
                    await StockMovement.create({
                        tenant_id: tenant._id,
                        product_id: product._id,
                        productName: product.name,
                        variant_sku: productData.baseSku,
                        type: 'initial',
                        quantity: productData.baseStock,
                        previousStock: 0,
                        balanceAfter: productData.baseStock,
                        reference: { type: 'system' },
                        reason: 'Initial stock from seed',
                        createdBy: ownerId
                    });
                }
            }

            // Create suppliers
            for (const supplierData of tenantData.suppliers) {
                const supplier = await Supplier.create({
                    tenant_id: tenant._id,
                    ...supplierData,
                    status: 'active',
                    createdBy: ownerId
                });
                console.log(`   ✅ Supplier created: ${supplier.name}`);
            }

            console.log(`\n`);
        }

        console.log('=' .repeat(60));
        console.log('🎉 Seed completed successfully!\n');
        console.log('Test Credentials:\n');
        
        console.log('Tenant 1: Fashion Hub Store');
        console.log('  Slug: fashion-hub');
        console.log('  Owner:   raj@fashionhub.com / owner123');
        console.log('  Manager: priya@fashionhub.com / manager123');
        console.log('  Staff:   arun@fashionhub.com / staff123\n');

        console.log('Tenant 2: TechGadgets Pro');
        console.log('  Slug: techgadgets-pro');
        console.log('  Owner:   vikram@techgadgets.com / owner456');
        console.log('  Manager: anita@techgadgets.com / manager456');
        console.log('  Staff:   kiran@techgadgets.com / staff456\n');

        console.log('=' .repeat(60));

    } catch (error) {
        console.error('❌ Seed failed:', error);
        throw error;
    } finally {
        await disconnectMongoDB();
        process.exit(0);
    }
}

// Run seed
seedDatabase();
