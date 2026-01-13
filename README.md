# Multi-Tenant Inventory Management System

A SaaS platform where multiple businesses (tenants) can manage inventory, suppliers, and orders independently with complete data isolation.

## 🎯 Features Implemented

### Core Multi-Tenancy
- ✅ Row-level tenant isolation with `tenant_id` in all collections
- ✅ Role-based access control (Owner / Manager / Staff)
- ✅ Permission-based route protection
- ✅ Tenant registration and user management

### Inventory Management
- ✅ Products with variants (e.g., T-shirt: 4 sizes × 3 colors = 12 SKUs)
- ✅ Each variant tracks independent stock, price, and reorder level
- ✅ Stock movement audit trail (purchase/sale/return/adjustment)
- ✅ Smart low-stock alerts (considers pending Purchase Orders)
- ✅ **Optimistic Locking** for admin stock adjustments

### Orders
- ✅ Order creation with **Pessimistic Locking** (atomic stock reservation)
- ✅ Partial fulfillment support
- ✅ Order cancellation with automatic stock restoration
- ✅ Status workflow (pending → confirmed → processing → shipped → delivered)
- ✅ Payment status tracking

### Suppliers & Purchase Orders
- ✅ Supplier management with product-supplier links
- ✅ Purchase Order workflow (Draft → Sent → Confirmed → Partial → Received)
- ✅ Partial delivery support
- ✅ Automatic stock update on receipt

### Dashboard & Analytics
- ✅ Inventory value calculation
- ✅ Low-stock items (considering pending POs)
- ✅ Top 5 sellers (30 days)
- ✅ Stock movement graph (7 days)
- ✅ Optimized for <2 seconds with 10,000+ products

---

## 🛠️ Tech Stack

- **Backend**: Node.js + Express.js
- **Database**: MongoDB + Mongoose
- **Authentication**: JWT (Access + Refresh tokens)
- **Validation**: Joi
- **Documentation**: Swagger
- **Logging**: Winston

---

## 🚀 Setup Instructions

### Prerequisites
- Node.js v18+
- MongoDB (local or Atlas)

### Installation

```bash
# Clone the repository
git clone <repository-url>
cd Server

# Install dependencies
npm install

# Copy environment file
cp .env.example .env
```

### Configure Environment

Edit `.env` file:

```env
PORT=8080
NODE_ENV=development

# MongoDB (Required)
MONGODB_CONNECT_URL=mongodb://localhost:27017/inventory_saas

# JWT Secrets (Change in production!)
JWT_ACCESS_TOKEN_SECRET=your_secure_access_secret
JWT_REFRESH_TOKEN_SECRET=your_secure_refresh_secret
```

### Seed Database

```bash
npm run seed
```

This creates 2 tenants with sample data.

### Start Server

```bash
# Development
npm run dev

# Production
npm start
```

Server runs at: `http://localhost:8080`  
API Docs: `http://localhost:8080/api-docs`

---

## 🔐 Test Credentials

### Tenant 1: Fashion Hub Store
| Role    | Email                    | Password    |
|---------|--------------------------|-------------|
| Owner   | raj@fashionhub.com       | owner123    |
| Manager | priya@fashionhub.com     | manager123  |
| Staff   | arun@fashionhub.com      | staff123    |

### Tenant 2: TechGadgets Pro
| Role    | Email                    | Password    |
|---------|--------------------------|-------------|
| Owner   | vikram@techgadgets.com   | owner456    |
| Manager | anita@techgadgets.com    | manager456  |
| Staff   | kiran@techgadgets.com    | staff456    |

---

## 📚 API Endpoints

### Authentication
```
POST /api/v1/tenant/register     # Register new business
POST /api/v1/tenant/login        # Login
POST /api/v1/tenant/refresh-token
GET  /api/v1/tenant/profile
```

### Inventory
```
GET    /api/v1/inventory/products
POST   /api/v1/inventory/products
GET    /api/v1/inventory/products/:id
PUT    /api/v1/inventory/products/:id
DELETE /api/v1/inventory/products/:id
POST   /api/v1/inventory/products/:id/adjust-stock
GET    /api/v1/inventory/products/:id/stock-history
GET    /api/v1/inventory/low-stock-alerts
```

### Suppliers
```
GET    /api/v1/suppliers
POST   /api/v1/suppliers
GET    /api/v1/suppliers/:id
PUT    /api/v1/suppliers/:id
DELETE /api/v1/suppliers/:id
POST   /api/v1/suppliers/:id/products
```

### Purchase Orders
```
GET    /api/v1/purchase-orders
POST   /api/v1/purchase-orders
GET    /api/v1/purchase-orders/:id
PUT    /api/v1/purchase-orders/:id
PATCH  /api/v1/purchase-orders/:id/status
POST   /api/v1/purchase-orders/:id/receive   # Record delivery
```

### Orders
```
GET    /api/v1/orders
POST   /api/v1/orders
GET    /api/v1/orders/:id
PATCH  /api/v1/orders/:id/status
PATCH  /api/v1/orders/:id/payment
POST   /api/v1/orders/:id/cancel
```

### Dashboard
```
GET /api/v1/dashboard
GET /api/v1/dashboard/inventory-value
GET /api/v1/dashboard/sales-analytics
GET /api/v1/dashboard/stock-movements
```

---

## 🏗️ Architecture Decisions

See [ARCHITECTURE.md](./ARCHITECTURE.md) for detailed explanations of:

1. **Multi-Tenancy**: Row-level isolation (why not separate DBs)
2. **Variant Modeling**: Embedded arrays (why not separate collection)
3. **Concurrency**: Optimistic vs Pessimistic locking strategies
4. **Performance**: Indexing and aggregation optimization

---

## 👥 Role Permissions

| Permission | Owner | Manager | Staff |
|------------|-------|---------|-------|
| Manage Users | ✅ | ❌ | ❌ |
| Manage Products | ✅ | ✅ | Read Only |
| Adjust Stock | ✅ | ✅ | ❌ |
| Manage Orders | ✅ | ✅ | ✅ |
| Manage Suppliers | ✅ | ✅ | ❌ |
| Manage POs | ✅ | ✅ | ❌ |
| View Reports | ✅ | ✅ | ❌ |
| Manage Settings | ✅ | ❌ | ❌ |

---

## ⏱️ Time Breakdown

| Task | Time |
|------|------|
| Codebase Analysis & Planning | 2 hours |
| Data Models (MongoDB/Mongoose) | 3 hours |
| Authentication & Middleware | 2 hours |
| Inventory Controller | 3 hours |
| Supplier & PO Controllers | 2.5 hours |
| Order Controller (with locking) | 2.5 hours |
| Dashboard & Analytics | 2 hours |
| Seed Script & Documentation | 2 hours |
| **Total** | **~19 hours** |

---

## 🔮 Known Limitations & Future Improvements

### Known Limitations
1. No frontend implementation (API-only)
2. Socket.io integrated but real-time events not emitted from controllers
3. No automated tests
4. No rate limiting (recommended for production)
5. No email notifications for low stock alerts

### Future Improvements
1. Add Socket.io events for real-time updates
2. Implement comprehensive test suite
3. Add Redis caching for dashboard
4. Add export functionality (CSV/Excel)
5. Add barcode scanning support
6. Implement advanced search with MongoDB Atlas Search

---

## 📝 Assumptions

1. Each user belongs to exactly one tenant
2. Email must be unique across the entire system
3. Products with variants always have at least one variant
4. Stock cannot go negative (enforced at database level)
5. Only draft Purchase Orders can be deleted
6. Cancelled orders restore stock immediately

---

## 🤝 Contributing

Contributions are welcome! Please read the contributing guidelines before submitting PRs.

---

## 📄 License

Apache-2.0 License
