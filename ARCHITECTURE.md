# Architecture Documentation

## Multi-Tenant Inventory Management System

This document outlines the architectural decisions, data modeling approach, and technical strategies for our multi-tenant SaaS platform.

---

## Table of Contents
1. [Multi-Tenancy Approach](#multi-tenancy-approach)
2. [Data Modeling Decisions](#data-modeling-decisions)
3. [Concurrency Handling](#concurrency-handling)
4. [Performance Optimization](#performance-optimization)
5. [Scalability Considerations](#scalability-considerations)
6. [Trade-offs & Limitations](#trade-offs--limitations)

---

## Multi-Tenancy Approach

### Chosen Strategy: Row-Level Tenancy (Single Database)

Every document in MongoDB includes a `tenant_id` field, ensuring complete data isolation through application-level filtering.

### Alternatives Considered

| Approach | Pros | Cons | Decision |
|----------|------|------|----------|
| **Separate Databases** | Complete isolation, easy backup/restore per tenant, no query mistakes | Complex connection pooling, expensive at scale, harder migrations | ❌ Rejected |
| **Schema-based** | Good isolation, single connection pool | MongoDB doesn't support PostgreSQL-style schemas | ❌ Not Applicable |
| **Row-level** ✅ | Simple queries, cost-effective, easy maintenance, single connection pool | Must ensure ALL queries include tenant_id filter | ✅ **Selected** |

### Why Row-Level?

1. **Simplicity**: Single database, single connection pool, straightforward deployment
2. **Cost-Effective**: Perfect for MVP/early-stage SaaS with many small tenants
3. **Easy Maintenance**: One codebase, one database to maintain
4. **Scalability Path**: Can migrate to sharded cluster with tenant-based sharding key later

### Implementation

```javascript
// Every model includes tenant_id
const ProductSchema = new Schema({
  tenant_id: { 
    type: Schema.Types.ObjectId, 
    ref: 'Tenant', 
    required: true,
    index: true 
  },
  // ... other fields
});

// Middleware ensures tenant isolation
app.use('/api/v1/*', tenantIsolationMiddleware);

// All queries automatically scoped
const products = await Product.find({ 
  tenant_id: req.tenant._id,  // Injected by middleware
  ...otherFilters 
});
```

---

## Data Modeling Decisions

### 1. Product Variants (Embedded Array Pattern)

**Decision**: Store variants as an embedded array within the parent product document.

**Schema Design**:
```javascript
{
  _id: ObjectId,
  tenant_id: ObjectId,
  name: "Classic T-Shirt",
  hasVariants: true,
  variantAttributes: [
    { name: "Size", values: ["S", "M", "L", "XL"] },
    { name: "Color", values: ["Red", "Blue", "Black"] }
  ],
  variants: [
    { sku: "TSH-RED-S", attributes: { Size: "S", Color: "Red" }, stock: 50, price: 29.99 },
    { sku: "TSH-RED-M", attributes: { Size: "M", Color: "Red" }, stock: 45, price: 29.99 },
    // ... 12 total variants (4 sizes × 3 colors)
  ],
  totalStock: 540  // Computed field
}
```

**Why Embedded?**
- ✅ Atomic stock updates (single document update)
- ✅ Fewer database queries (one read gets all variants)
- ✅ Better performance for typical use case (<100 variants per product)
- ✅ Easier aggregation for inventory reports

**Trade-off**: Document size limited to 16MB. For products with >500 variants, consider separate collection.

### 2. Stock Movements (Audit Trail)

**Decision**: Separate collection for complete audit trail.

```javascript
{
  tenant_id: ObjectId,
  product_id: ObjectId,
  variant_sku: "TSH-RED-M",
  type: "sale",  // purchase, sale, return, adjustment
  quantity: -5,
  balanceAfter: 40,
  reference: { type: "order", id: ObjectId("order_123") },
  createdBy: ObjectId,
  createdAt: ISODate
}
```

**Why Separate Collection?**
- ✅ Unlimited history without bloating product documents
- ✅ Efficient time-range queries for analytics
- ✅ Can archive old movements without affecting active data

### 3. Purchase Orders (Status Workflow)

**Status Flow**:
```
Draft → Sent → Confirmed → Partial → Received
                    ↓
                Cancelled
```

**Partial Delivery Support**:
```javascript
{
  items: [
    { sku: "TSH-RED-M", orderedQty: 100, receivedQty: 60 },
    { sku: "TSH-BLUE-L", orderedQty: 50, receivedQty: 50 }
  ],
  deliveries: [
    { date: ISODate, items: [{ sku: "TSH-RED-M", qty: 60 }, ...], notes: "First shipment" },
    { date: ISODate, items: [{ sku: "TSH-RED-M", qty: 40 }], notes: "Final shipment" }
  ]
}
```

---

## Concurrency Handling

### Problem: Two Users Ordering the Last Item

When multiple users attempt to purchase the same low-stock item simultaneously, we must prevent overselling.

### Solution: Dual Locking Strategy

#### 1. Pessimistic Locking (Order Processing - Customer Side)

Used for customer order creation where stock must be reserved immediately.

```javascript
const session = await mongoose.startSession();
session.startTransaction();

try {
  // LOCK: Reserve stock atomically with session
  const product = await Product.findOneAndUpdate(
    { 
      _id: productId,
      tenant_id,
      'variants.sku': sku,
      'variants.stock': { $gte: requestedQty }  // Check availability
    },
    { 
      $inc: { 'variants.$.reservedStock': requestedQty }  // Reserve first
    },
    { session, new: true }
  );
  
  if (!product) {
    throw new HttpException(409, 'Insufficient stock');
  }
  
  // Create order
  const order = await Order.create([orderData], { session });
  
  // Finalize: Convert reservation to actual decrement
  await Product.updateOne(
    { _id: productId, 'variants.sku': sku },
    { 
      $inc: { 
        'variants.$.stock': -requestedQty,
        'variants.$.reservedStock': -requestedQty 
      }
    },
    { session }
  );
  
  await session.commitTransaction();
  return order;
} catch (error) {
  await session.abortTransaction();
  throw error;
} finally {
  session.endSession();
}
```

**Why Pessimistic for Orders?**
- High-frequency operations
- Customer experience requires immediate feedback
- Prevents double-booking

#### 2. Optimistic Locking (Admin Inventory Management)

Used for admin stock adjustments where conflicts are rare.

```javascript
// Admin adjusts stock (e.g., inventory count, damaged goods)
const result = await Product.findOneAndUpdate(
  { 
    _id: productId,
    tenant_id,
    'variants.sku': sku,
    'variants.stock': expectedCurrentStock  // Version check
  },
  { 
    $set: { 
      'variants.$.stock': newStock,
      'variants.$.updatedAt': new Date()
    }
  },
  { new: true }
);

if (!result) {
  throw new HttpException(409, 
    'Stock was modified by another user. Please refresh and try again.'
  );
}
```

**Why Optimistic for Admin?**
- Less frequent operations
- Acceptable to retry on conflict
- Simpler implementation

---

## Performance Optimization

### Target: Dashboard < 2 seconds with 10,000+ Products

### 1. Strategic Indexing

```javascript
// Compound indexes for common queries
ProductSchema.index({ tenant_id: 1, 'variants.sku': 1 });
ProductSchema.index({ tenant_id: 1, category: 1 });
ProductSchema.index({ tenant_id: 1, 'variants.stock': 1 });  // Low-stock queries

OrderSchema.index({ tenant_id: 1, createdAt: -1 });
OrderSchema.index({ tenant_id: 1, 'items.product_id': 1 });

StockMovementSchema.index({ tenant_id: 1, createdAt: -1 });
StockMovementSchema.index({ tenant_id: 1, product_id: 1, createdAt: -1 });
```

### 2. Aggregation Pipeline Optimization

```javascript
// Top 5 sellers (30 days) - uses covered index
db.orders.aggregate([
  { $match: { 
    tenant_id: ObjectId("..."),
    createdAt: { $gte: thirtyDaysAgo },
    status: { $ne: 'cancelled' }
  }},
  { $unwind: "$items" },
  { $group: { 
    _id: "$items.product_id",
    totalQty: { $sum: "$items.qty" },
    totalRevenue: { $sum: "$items.totalPrice" }
  }},
  { $sort: { totalQty: -1 }},
  { $limit: 5 },
  { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "product" }}
]);
```

### 3. Smart Low-Stock Alert Query

```javascript
// Low stock excluding items with sufficient pending POs
const lowStockItems = await Product.aggregate([
  { $match: { tenant_id, hasVariants: true }},
  { $unwind: "$variants" },
  { $match: { "variants.stock": { $lte: "$variants.reorderLevel" }}},
  { $lookup: {
    from: "purchaseorders",
    let: { sku: "$variants.sku" },
    pipeline: [
      { $match: { 
        tenant_id, 
        status: { $in: ['sent', 'confirmed', 'partial'] }
      }},
      { $unwind: "$items" },
      { $match: { $expr: { $eq: ["$items.variant_sku", "$$sku"] }}},
      { $group: { _id: null, pendingQty: { $sum: { $subtract: ["$items.orderedQty", "$items.receivedQty"] }}}}
    ],
    as: "pendingPO"
  }},
  { $match: {
    $expr: {
      $gt: [
        "$variants.reorderLevel",
        { $add: ["$variants.stock", { $ifNull: [{ $first: "$pendingPO.pendingQty" }, 0] }]}
      ]
    }
  }}
]);
```

### 4. Caching Strategy (Future Enhancement)

- Redis for frequently accessed tenant settings
- In-memory cache for product lists with 30-second TTL
- Real-time invalidation via Socket.io

---

## Scalability Considerations

### Current Architecture (MVP)
- Single MongoDB instance (or Atlas M10+)
- Handles ~50-100 concurrent tenants comfortably
- Vertical scaling as needed

### Growth Path

| Stage | Users | Strategy |
|-------|-------|----------|
| MVP | <100 tenants | Single MongoDB instance |
| Growth | 100-1000 tenants | MongoDB Atlas M30+, read replicas |
| Scale | 1000+ tenants | Sharded cluster with tenant_id as shard key |

### Sharding-Ready Design
- All collections include `tenant_id` as first field in compound indexes
- Queries always include `tenant_id` for efficient shard routing
- No cross-tenant queries required

---

## Trade-offs & Limitations

### 1. Row-Level vs Database-per-Tenant
| Aspect | Our Choice | Trade-off |
|--------|------------|-----------|
| Isolation | Application-level | Risk of query bugs exposing data |
| Performance | Shared resources | Noisy neighbor possible |
| Cost | Lower | - |
| Migration | Easier | - |

**Mitigation**: Comprehensive middleware testing, query logging, tenant-scoped indexes.

### 2. Embedded Variants vs Separate Collection
| Aspect | Our Choice (Embedded) | Trade-off |
|--------|----------------------|-----------|
| Query Performance | Faster | - |
| Update Atomicity | Guaranteed | - |
| Max Variants | ~500 per product | Limited by 16MB doc size |
| Schema Flexibility | Less flexible | Adding variant fields requires migration |

**Mitigation**: For products with >500 variants (rare), use a hybrid approach.

### 3. MongoDB vs PostgreSQL
| Aspect | MongoDB | Trade-off |
|--------|---------|-----------|
| Flexible Schema | ✅ | Less strict validation |
| Transactions | ✅ (4.0+) | Slightly higher latency than PG |
| Variant Modeling | Better | - |
| Reporting | Good | Complex analytics may need PG |

### Known Limitations

1. **No Full-Text Search**: Requires MongoDB Atlas Search or Elasticsearch for advanced product search
2. **No Built-in Workflow Engine**: PO status transitions are manual code
3. **Real-time Limits**: Socket.io scales to ~10K concurrent connections per server

---

## Security Measures

1. **Tenant Isolation Middleware**: Every route validates tenant_id from JWT
2. **Role-Based Access**: Hierarchical permissions (Owner > Manager > Staff)
3. **Audit Logging**: All stock movements tracked with user ID
4. **Input Validation**: Joi schemas for all inputs
5. **Rate Limiting**: Recommended for production deployment

---

## Conclusion

This architecture prioritizes:
1. **Developer Experience**: Clean patterns, easy to understand
2. **Time to Market**: MVP-ready in 16-20 hours
3. **Scalability Path**: Clear upgrade path as the product grows
4. **Data Integrity**: Strong concurrency controls prevent stock issues

The trade-offs made favor simplicity and speed while maintaining a clear path to scale when needed.
