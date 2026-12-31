const Order = require('./model/Order.model');
const OrderItem = require('./model/OrderItem.model');
const Invoice = require('../payments/model/Invoice.model');
const Dealer = require('../dealer/model/Dealer.model');
const Product = require('../products/model/Product.model');
const stockLevels = require('../../utils/stockLevels');
const { AppError } = require('../../middlewares/error.middleware');
const { changeStock } = require('../../utils/productStock');
const { getPagination, buildMeta } = require('../../utils/pagination');
const { withTransaction } = require('../../utils/transaction');
const inventoryService = require('../inventory/inventory.service');
const auditService = require('../audit/audit.service');
const Transaction = require('../finance/model/Transaction.model');
const { emitToAll } = require('../../websocket/socket');
const { ORDER_CONFIRMED, ORDER_CANCELLED } = require('../../websocket/events');
const { addDays } = require('date-fns');
const axios = require('axios');
const mongoose = require('mongoose');
const ReturnModel = require('../returns/model/Return.model');
const DispatchedUnit = require('../dispatchedUnits/model/DispatchedUnit.model');
 
// ── DealerInventory — shared DB, so we access it directly ─────────────────────
// Both S-BE and D-BE use the same MongoDB (dealer_app), so we can write
// to dealerinventories without any HTTP roundtrip.
const dealerInventorySchema = new mongoose.Schema({
  dealerId: { type: mongoose.Schema.Types.ObjectId },
  productId: { type: mongoose.Schema.Types.ObjectId },
  productName: String,
  sku: String,
  imageUrl: String,
  purchasePrice: { type: Number, default: 0 },
  receivedQty: { type: Number, default: 0 },
  currentQty: { type: Number, default: 0 },
  soldQty: { type: Number, default: 0 },
  threshold: { type: Number, default: 2 },
}, { strict: false, timestamps: true });
 
// Re-use existing model if already registered (hot-reload safety)
const DealerInventory = mongoose.models.DealerInventory
  || mongoose.model('DealerInventory', dealerInventorySchema, 'dealerinventories');
 
// ─────────────────────────────────────────────────────────────────────────────
// Notify the dealer backend of an order status change (fire-and-forget)
// Uses dbeOrderId (dealer's MongoDB _id) as the primary lookup key,
// falls back to dealerOrderNumber if dbeOrderId not stored yet.
// ─────────────────────────────────────────────────────────────────────────────
// Order delivery address → invoice shippingAddress (the invoice's SHIP TO)
const shipToFromOrder = (order) => {
  const a = order.deliveryAddress;
  if (!a || !(a.fullAddress || a.street || a.city)) return undefined;
  return {
    label:   a.label || '',
    street:  a.fullAddress || a.street || '',
    city:    a.city || '',
    state:   a.state || '',
    pincode: a.postalCode || a.pincode || '',
  };
};

async function notifyDealerOrderStatus(order, status, extraFields = {}) {
  const DEALER_API_URL = process.env.DEALER_API_URL;
  const WEBHOOK_SECRET = process.env.DEALER_WEBHOOK_SECRET;
  if (!DEALER_API_URL || !WEBHOOK_SECRET) {
    console.warn('[notifyDealer] DEALER_API_URL or DEALER_WEBHOOK_SECRET not set — skipping');
    return;
  }
 
  // Must have either dbeOrderId or dealerOrderNumber to identify the order on dealer side
  const dbeOrderId = order.dbeOrderId;
  const dealerOrderNumber = order.dealerOrderNumber;
  if (!dbeOrderId && !dealerOrderNumber) {
    console.warn(`[notifyDealer] Order ${order.orderNumber} has no dbeOrderId or dealerOrderNumber — cannot notify dealer`);
    return;
  }
 
  try {
    const payload = {
      ...(dbeOrderId ? { dbeOrderId } : {}),
      ...(dealerOrderNumber ? { orderNumber: dealerOrderNumber } : {}),
      status,
      ...extraFields,
    };
    await axios.post(
      `${DEALER_API_URL}/api/orders/webhook/status-update`,
      payload,
      {
        headers: { 'x-webhook-secret': WEBHOOK_SECRET, 'Content-Type': 'application/json' },
        timeout: 8000,
      }
    );
    console.log(`[notifyDealer] Order ${order.orderNumber} (dbe: ${dbeOrderId}) → status: ${status} ✓`);
  } catch (err) {
    console.error(`[notifyDealer] Failed for order ${order.orderNumber}:`, err.response?.data || err.message);
  }
}
 
async function pushStockStatusAfterConfirm(orderItems, orderNumber, dealerId) {
  try {
    const notificationService = require('../notifications/notification.service');
    const User = require('../auth/model/User.model');
    const DEALER_API_URL = process.env.DEALER_API_URL;
    const DEALER_WEBHOOK_SECRET = process.env.DEALER_WEBHOOK_SECRET;
 
    const alertItems = [];
 
    for (const item of orderItems) {
      const pid = item.productId?._id || item.productId;
      if (!pid) continue;
 
      const product = await Product.findById(pid)
        .select('name productCode currentStockQty openingStockQty')
        .lean();
 
      if (!product) continue;
 
      // Shared stock rule (utils/stockLevels.js): 0 = out of stock, 1–15 = low stock.
      const isOutOfStock = stockLevels.isOutOfStock(product.currentStockQty);
 
      const isLowStock = stockLevels.isLowStock(product.currentStockQty);
 
      if (!isOutOfStock && !isLowStock) continue;
 
      alertItems.push({
        productId: pid.toString(),
        productName: product.name,
        productCode: product.productCode || '',
        alertType: isOutOfStock ? 'out-of-stock' : 'low-stock',
        quantityAvailable: product.currentStockQty,
      });
    }
 
    if (!alertItems.length) return;
 
    const outCount = alertItems.filter(i => i.alertType === 'out-of-stock').length;
    const lowCount = alertItems.filter(i => i.alertType === 'low-stock').length;
    const parts = [];
    if (outCount) parts.push(`${outCount} out-of-stock`);
    if (lowCount) parts.push(`${lowCount} low-stock`);
    const names = alertItems.map(i => i.productName).join(', ');
 
    // 1. Notify supplier admins — omit relatedEntity to avoid ObjectId cast errors
    const admins = await User.find({ isActive: true }).lean();
    for (const admin of admins) {
      await notificationService.create({
        recipientId: admin._id,
        title: `Stock Alert after Order #${orderNumber}`,
        message: `${parts.join(' and ')} product(s) need attention: ${names}`,
        type: 'warning',
      });
    }
 
    await Promise.all(
      admins.map((admin) =>
        notificationService.create({
          recipientId: admin._id,
          title: `Stock Alert after Order #${orderNumber}`,
          message: `${alertItems.length} product(s) need attention`,
          type: 'warning',
        })
      )
    );
 
    // ✅ Send to dealer (single API call) — not applicable to b2c (no dealer) orders
    if (DEALER_API_URL && DEALER_WEBHOOK_SECRET && dealerId) {
      axios
        .post(
          `${DEALER_API_URL}/api/notifications/supplier/stock-alert`,
          {
            dealerId,
            orderNumber,
            items: alertItems,
          },
          {
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': DEALER_WEBHOOK_SECRET,
            },
            timeout: 5000,
          }
        )
        console.log(`[StockAlert] Order ${orderNumber}: ${alertItems.length} alert(s) sent to dealer backend`)
        .catch((err) =>
          console.error('[StockAlert] dealer push failed:', err.message)
        );
    }
  } catch (err) {
    console.error('[pushStockStatusAfterConfirm] error:', err.message);
  }
}
 
const createOrder = async ({ dealerId, items, notes, orderType }, userId) => {
  const dealer = await Dealer.findById(dealerId).lean({ virtuals: true });
  if (!dealer) throw new AppError('Dealer not found', 404);
  if (dealer.status !== 'active') throw new AppError('Dealer account is not active', 400);
 
  // Validate products and calculate totals
  const productIds = items.map((i) => i.productId);
  const products = await Product.find({ _id: { $in: productIds }, isActive: true }).lean();
  const productMap = Object.fromEntries(products.map((p) => [p._id.toString(), p]));
 
  let subtotal = 0;
  const enrichedItems = items.map((item) => {
    const product = productMap[item.productId];
    if (!product) throw new AppError(`Product ${item.productId} not found or inactive`, 400);
 
    const unitPrice = item.unitPrice ?? (product.pricingTiers?.[dealer.pricingTier] ?? product.basePrice);
    const discount = item.discount || 0;
    const taxRate = item.taxRate ?? product.taxRate ?? 18;
    const priceAfterDiscount = unitPrice * (1 - discount / 100);
    const taxAmount = priceAfterDiscount * item.quantity * (taxRate / 100);
    const lineTotal = priceAfterDiscount * item.quantity + taxAmount;
 
    subtotal += lineTotal;
 
    return {
      productId: item.productId,
      warehouseId: item.warehouseId,
      productName: product.name,
      productCode: product.productCode,
      quantity: item.quantity,
      unitPrice,
      discount,
      taxRate,
      taxAmount,
      lineTotal,
    };
  });
 
  const order = await Order.create({
    dealerId,
    orderType: orderType || 'b2b',
    pricingTier: dealer.pricingTier,
    subtotal,
    netAmount: subtotal,
    notes,
    status: 'draft',
  });
 
  const orderItems = enrichedItems.map((i) => ({ ...i, orderId: order._id }));
  await OrderItem.insertMany(orderItems);
 
  await auditService.log('order', order._id, 'create', userId, { after: { orderNumber: order.orderNumber, dealerId } });
  return order;
};
 
// const confirmOrder = async (orderId, userId) => {
//   const order = await withTransaction(async (session) => {
//     const order = await Order.findById(orderId)
//      .populate('dealerId').session(session);
//     if (!order) throw new AppError('Order not found', 404);
//     if (!['draft', 'pending'].includes(order.status)) throw new AppError(`Order is already ${order.status}`, 400);
 
//     // const dealer = await Dealer.findById(order.dealerId).session(session);
//     const dealer = order.dealerId;
//     if (!dealer) throw new AppError('Dealer not found', 404);
//     if (dealer.status !== 'active') throw new AppError('Dealer account is not active', 400);
 
//     // D-BE webhook orders (dbeOrderId set) already have creditUsed managed by the dealer app:
//     //   - net-30: D-BE incremented creditUsed when the dealer placed the order
//     //   - card/UPI/bank: payment was already collected; creditUsed is not involved
//     // So only run credit checks/updates for supplier-created orders (no dbeOrderId).
//     const isSupplierCreatedOrder = !order.dbeOrderId;
 
//     // Credit limit check — only for supplier-created orders
//     if (isSupplierCreatedOrder && dealer.creditUsed + order.netAmount > dealer.creditLimit) {
//       throw new AppError(
//         `Order amount (₹${order.netAmount}) exceeds available credit (₹${dealer.availableCredit})`,
//         400
//       );
//     }
 
//     // orderitems collection is empty for D-BE webhook orders — fall back to embedded items
//     const orderItemDocs = await OrderItem.find({ orderId }).session(session);
//     const items = orderItemDocs.length > 0 ? orderItemDocs : (order.items || []);
 
//     // console.log(`[confirmOrder] order=${orderId} items=${items.length}`);
 
//     // Warehouse stock allocation (only for supplier-created orders with warehouseId)
//     for (const item of items) {
//       if (item.warehouseId) {
//         await inventoryService.allocateStock(item.productId, item.warehouseId, item.quantity, session);
//       }
//     }
 
//     order.status = 'confirmed';
//     order.confirmedBy = userId;
//     order.confirmedAt = new Date();
//     order.creditUsed = order.netAmount;
//     await order.save({ session });
 
//     // Decrement supplier product catalogue currentStockQty — runs only after order is saved
//     for (const item of items) {
//       const qty = Number(item.quantity) || 0;
//       const pid = item.productId;
//       // console.log(`[confirmOrder] deducting qty=${qty} from productId=${pid}`);
//       if (pid && qty > 0) {
//         const updated = await Product.findByIdAndUpdate(
//           pid,
//           { $inc: { currentStockQty: -qty } },
//           { session, returnDocument: 'after' }
//         );
//         // console.log(`[confirmOrder] product=${pid} newStockQty=${updated?.currentStockQty ?? 'NOT FOUND'}`);
//       }
//     }
 
//     // Update dealer creditUsed — only for supplier-created orders.
//     // D-BE webhook orders already had creditUsed incremented by the dealer app at order placement.
//     if (isSupplierCreatedOrder) {
//       await Dealer.findByIdAndUpdate(
//         order.dealerId,
//         { $inc: { creditUsed: order.netAmount } },
//         { session }
//       );
//     }
 
//     // Create transaction record
//     await Transaction.create([{
//       type: 'debit',
//       dealerId: order.dealerId,
//       amount: order.netAmount,
//       ref: { refType: 'order', refId: order._id },
//       description: `Order ${order.orderNumber} confirmed`,
//       createdBy: userId,
//     }], { session });
 
//     await auditService.log('order', orderId, 'confirm', userId, {
//       before: { status: order.status },
//       after: { status: 'confirmed' },
//     });
 
//     emitToAll(ORDER_CONFIRMED, { orderId, orderNumber: order.orderNumber, dealerId: order.dealerId });
 
//     // Notify D-BE so the dealer's order status updates to 'confirmed'
//     notifyDealerOrderStatus(order, 'confirmed') 
//     //   {
//     //   invoice: {
//     //     supplierInvoiceId: invoice[0]._id.toString(),
//     //     invoiceNumber:     invoice[0].invoiceNumber,
//     //     amount:            invoice[0].totalAmount,
//     //     subtotal:          invoice[0].subtotal,
//     //     taxAmount:         invoice[0].taxAmount || 0,
//     //     status:            invoice[0].status,
//     //     dueDate:           invoice[0].dueDate,
//     //     paymentMode:       invoice[0].paymentMode || null,
//     //     lineItems: (invoice[0].lineItems || []).map(i => ({
//     //       productId:    i.productId ? i.productId.toString() : null,
//     //       productName:  i.productName  || '',
//     //       productCode:  i.productCode  || '',
//     //       quantity:     i.quantity     || 0,
//     //       unitPrice:    i.unitPrice    || 0,
//     //       taxRate:      i.taxRate      || 0,
//     //       taxAmount:    i.taxAmount    || 0,
//     //       lineTotal:    i.lineTotal    || 0,
//     //       serialNumbers: (i.serialNumbers || []).map(s => String(s).trim().toUpperCase()).filter(Boolean),
//     //     })),
//     //   },
//     // });
 
//     return order;
//   });
 
//   // After transaction commits, check stock and notify both sides (non-blocking).
//   // Supplier-created orders use the separate OrderItem collection.
//   // Dealer webhook orders embed items in order.items — use that as fallback.
//   const confirmedItems = order.items?.length
//     ? order.items
//     : await OrderItem.find({ orderId }).lean();
//   pushStockStatusAfterConfirm(confirmedItems, order.orderNumber,order.dealerId);
 
//   return order;
// };
 
const confirmOrder = async (orderId, userId) => {
  const order = await withTransaction(async (session) => {
 
    const order = await Order.findById(orderId)
      .populate('dealerId')
      .session(session);
 
    if (!order) {
      throw new AppError('Order not found', 404);
    }
 
    if (!['draft', 'pending'].includes(order.status)) {
      throw new AppError(`Order is already ${order.status}`, 400);
    }
 
    // Buvvas Ecommerce (b2c) orders have no dealer — only enforce dealer
    // checks for dealer (b2b) orders.
    const dealer = order.dealerId;

    if (order.orderType !== 'b2c') {
      if (!dealer) {
        throw new AppError('Dealer not found', 404);
      }
      if (dealer.status !== 'active') {
        throw new AppError('Dealer account is not active', 400);
      }
    }

    // Supplier-created orders only
    const isSupplierCreatedOrder = !order.dbeOrderId;

    // Credit limit validation
    if (
      isSupplierCreatedOrder &&
      dealer &&
      dealer.creditUsed + order.netAmount > dealer.creditLimit
    ) {
      throw new AppError(
        `Order amount (₹${order.netAmount}) exceeds available credit (₹${dealer.availableCredit})`,
        400
      );
    }
 
    // Fetch order items
    const orderItemDocs = await OrderItem.find({ orderId }).session(session);
 
    const items =
      orderItemDocs.length > 0
        ? orderItemDocs
        : (order.items || []);
 
    // ==========================================
    // STOCK ALLOCATION
    // ==========================================
    // IMPORTANT:
    // allocateStock() already reduces currentStockQty
    // so DO NOT reduce stock again manually
    // ==========================================
 
    for (const item of items) {
 
      if (item.warehouseId) {
 
        await inventoryService.allocateStock(
          item.productId,
          item.warehouseId,
          item.quantity,
          session
        );
      }
    }
 
    // Update order
    order.status = 'confirmed';
    order.confirmedBy = userId;
    order.confirmedAt = new Date();
    order.creditUsed = order.netAmount;
 
    await order.save({ session });
 
    // ==========================================
    // STOCK DEDUCTION — idempotency guard
    // ==========================================
    // Claim this order's stock deduction exactly once via an atomic
    // conditional update on stockDeductedAt. Any duplicate/concurrent
    // confirm call for the same order sees it already claimed and skips
    // deduction (prevents double-click / race duplicate decrements).
    const stockClaim = await Order.findOneAndUpdate(
      { _id: orderId, stockDeductedAt: null },
      { $set: { stockDeductedAt: new Date() } },
      { session }
    );

    // Website (b2c) orders are also confirmed on the dealer side via the
    // notifyDealerOrderStatus webhook below — the dealer backend reliably
    // deducts this same shared Product.currentStockQty for b2c orders, so
    // we must not deduct it again here or it gets deducted twice.
    // b2b (dealer-app) orders keep the local deduction below, matching
    // their previous working behavior — the dealer backend's own webhook
    // deduction currently fails for b2b orders before it reaches its
    // stock-deduction code (unrelated pre-existing dealer-side bug), so
    // it must not be relied on for b2b until that's fixed on their side.
    if (stockClaim && order.orderType !== 'b2c') {
      for (const item of items) {
        const qty = Number(item.quantity) || 0;
        const pid = item.productId;

        if (pid && qty > 0) {
          await changeStock(pid, -qty, { session });
        }
      }
    }
    // ==========================================
 
    // Update dealer credit usage
    if (isSupplierCreatedOrder && order.dealerId) {

      await Dealer.findByIdAndUpdate(
        order.dealerId,
        {
          $inc: {
            creditUsed: order.netAmount
          }
        },
        { session }
      );
    }

    // Create transaction — dealer credit ledger entry, not applicable to b2c orders
    if (order.dealerId) {
      await Transaction.create([
        {
          type: 'debit',
          dealerId: order.dealerId,
          amount: order.netAmount,
          ref: {
            refType: 'order',
            refId: order._id,
          },
          description: `Order ${order.orderNumber} confirmed`,
          createdBy: userId,
        }
      ], { session });
    }
 
    // Audit log
    await auditService.log(
      'order',
      orderId,
      'confirm',
      userId,
      {
        before: {
          status: order.status
        },
        after: {
          status: 'confirmed'
        },
      }
    );
 
    // Create invoice at confirmation (serial numbers added later on delivery)
    let confirmedInvoice = null;
    try {
      const isAlreadyPaid = order.paymentStatus === 'completed';
      const isSplit = order.paymentMethod === 'split';
      // For split orders: the dealer already paid splitPayNowAmount (cash/UPI) at placement.
      // Use that as amountPaid so the invoice shows correct received vs balance.
      const splitPaid = isSplit ? (Number(order.splitPayNowAmount) || 0) : 0;
      const amountPaid = isAlreadyPaid ? order.netAmount : splitPaid;
      const total = Number(order.netAmount) || 0;
      const invoiceStatus = amountPaid >= total ? 'paid' : (amountPaid > 0 ? 'partial' : 'issued');
      const invoiceLineItems = items.map((i) => ({
        productId:     i.productId,
        productName:   i.productName || i.name || '',
        productCode:   i.productCode || i.sku || '',
        hsnCode:       i.hsnCode || i.productId?.hsnCode || '',
        quantity:      Number(i.quantity) || 0,
        unitPrice:     Number(i.unitPrice || i.basePrice) || 0,
        taxRate:       Number(i.taxRate) || 0,
        taxAmount:     Number(i.taxAmount) || 0,
        lineTotal:     Number(i.lineTotal) || 0,
        serialNumbers: [],
      }));
      const inv = await Invoice.create([{
        orderId:     order._id,
        dealerId:    order.dealerId,
        // Ecommerce (Buvvas website) orders have no dealer — bill the end
        // customer directly as a b2c invoice instead of defaulting to b2b.
        invoiceType: order.orderType === 'b2c' ? 'b2c' : 'b2b',
        partyName:   order.orderType === 'b2c' ? (order.customerName || '') : undefined,
        partyPhone:  order.orderType === 'b2c' ? (order.customerPhone || '') : undefined,
        partyAddress: order.orderType === 'b2c'
          ? [order.deliveryAddress?.fullAddress, order.deliveryAddress?.city, order.deliveryAddress?.state, order.deliveryAddress?.postalCode].filter(Boolean).join(', ')
          : undefined,
        shippingAddress: shipToFromOrder(order),
        lineItems:   invoiceLineItems,
        subtotal:    order.subtotal,
        taxAmount:   order.taxAmount,
        totalAmount: total,
        amountPaid,
        status:      invoiceStatus,
        paymentMode: order.paymentMethod || undefined,
        issuedAt:    new Date(),
        dueDate:     addDays(new Date(), 30),
      }], { session });
      confirmedInvoice = inv[0];
      order.invoiceId = inv[0]._id;
      await order.save({ session });
    } catch (invoiceErr) {
      console.error('[confirmOrder] Invoice creation failed:', invoiceErr.message);
    }
 
    // Socket event
    emitToAll(ORDER_CONFIRMED, {
      orderId,
      orderNumber: order.orderNumber,
      dealerId: order.dealerId
    });
 
    // Notify Dealer Backend (with invoice if created)
    notifyDealerOrderStatus(order, 'confirmed', confirmedInvoice ? {
      invoice: {
        supplierInvoiceId: confirmedInvoice._id.toString(),
        invoiceNumber:     confirmedInvoice.invoiceNumber,
        amount:            confirmedInvoice.totalAmount,
        subtotal:          confirmedInvoice.subtotal,
        taxAmount:         confirmedInvoice.taxAmount || 0,
        status:            confirmedInvoice.status,
        dueDate:           confirmedInvoice.dueDate,
        paymentMode:       confirmedInvoice.paymentMode || null,
        lineItems: (confirmedInvoice.lineItems || []).map(i => ({
          productId:   i.productId ? i.productId.toString() : null,
          productName: i.productName || '',
          productCode: i.productCode || '',
          quantity:    i.quantity    || 0,
          unitPrice:   i.unitPrice   || 0,
          taxRate:     i.taxRate     || 0,
          taxAmount:   i.taxAmount   || 0,
          lineTotal:   i.lineTotal   || 0,
          serialNumbers: [],
        })),
      },
    } : {});
 
    return order;
  });
 
  // After transaction commits
  const confirmedItems = order.items?.length
    ? order.items
    : await OrderItem.find({ orderId }).lean();
 
  pushStockStatusAfterConfirm(
    confirmedItems,
    order.orderNumber,
    order.dealerId
  );
 
  return order;
};

const cancelOrder = async (orderId, reason, userId) => {
  return withTransaction(async (session) => {
    const order = await Order.findById(orderId)
    .populate('dealerId').session(session);
    if (!order) throw new AppError('Order not found', 404);
    if (['delivered', 'cancelled'].includes(order.status)) {
      throw new AppError(`Cannot cancel an order with status: ${order.status}`, 400);
    }
 
    // Any status past 'pending/draft' means confirmOrder already ran and created
    // a debit transaction + decremented stock. We must reverse all of that on cancel.
    const wasConfirmed = ['confirmed', 'processing', 'shipped', 'out_for_delivery'].includes(order.status);
    // D-BE webhook orders never had creditUsed incremented by S-BE (D-BE manages it).
    // Only reverse creditUsed for supplier-created orders.
    const isSupplierCreatedOrder = !order.dbeOrderId;
    // D-BE webhook orders embed items in order.items; S-BE orders use OrderItem collection.
    const orderItemDocs = await OrderItem.find({ orderId }).session(session);
    const items = orderItemDocs.length > 0 ? orderItemDocs : (order.items || []);
 
    if (wasConfirmed) {
      // Release inventory allocations and restore product-level currentStockQty
      // (b2c/Buvvas items have no warehouseId/productId — nothing was allocated at confirm, skip)
      for (const item of items) {
        if (!item.productId) continue;
        if (item.warehouseId) {
          await inventoryService.releaseAllocation(item.productId, item.warehouseId, item.quantity, session);
        }
        await changeStock(item.productId, item.quantity, { session });
      }

      // Reverse creditUsed — only for supplier-created orders
      if (isSupplierCreatedOrder) {
        // const dealer = await Dealer.findById(order.dealerId).session(session).lean();
        const dealer = order.dealerId;
        if (dealer) {
          const decrement = Math.min(dealer.creditUsed, order.netAmount);
          await Dealer.findByIdAndUpdate(
            order.dealerId,
            { $inc: { creditUsed: -decrement } },
            { session }
          );
        }
      }

      // Cancel invoice
      if (order.invoiceId) {
        await Invoice.findByIdAndUpdate(order.invoiceId, { status: 'cancelled' }, { session });
      }

      // Reverse transaction — dealer credit ledger entry, not applicable to b2c orders
      if (order.dealerId) {
        await Transaction.create([{
          type: 'credit',
          dealerId: order.dealerId,
          amount: order.netAmount,
          ref: { refType: 'order', refId: order._id },
          description: `Order ${order.orderNumber} cancelled`,
          createdBy: userId,
        }], { session });
      }
    }
 
    const newStatus = order.status === 'pending' ? 'rejected' : 'cancelled';
    const beforeStatus = order.status;
    order.status = newStatus;
    order.cancelledBy = userId;
    order.cancelledAt = new Date();
    order.cancellationReason = reason;
    await order.save({ session });
 
    await auditService.log('order', orderId, 'cancel', userId, {
      before: { status: wasConfirmed ? 'confirmed' : beforeStatus },
      after: { status: newStatus, reason },
    });
 
    emitToAll(ORDER_CANCELLED, { orderId, orderNumber: order.orderNumber });
 
    // Notify D-BE so the dealer's order status updates to 'cancelled'
    notifyDealerOrderStatus(order, newStatus);
 
    return order;
  });
};
 
const getOrderStats = async () => {
  const results = await Order.aggregate([
    // Both D-BE and S-BE share the same MongoDB `orders` collection. Only
    // S-BE-native orderNumbers look like ORD-{8-digit date}-{seq} — D-BE's
    // dealer orders (ORD-{13-digit timestamp}-{rand}) and ecommerce orders
    // (WEB-{13-digit timestamp}-{rand}) are excluded by only matching this format.
    { $match: { orderNumber: { $regex: /^ORD-\d{8}-\d+$/ } } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const counts = { draft: 0, confirmed: 0, processing: 0, shipped: 0, delivered: 0, cancelled: 0, total: 0 };
  for (const { _id, count } of results) {
    if (_id in counts) counts[_id] = count;
    counts.total += count;
  }
  return counts;
};
 
const attachReturnsToOrders = async (orders) => {
  if (!orders || orders.length === 0) return orders;
 
  const orderIds = orders.map((order) => order.dbeOrderId);
 
  try {
    const returns = await ReturnModel.find({ orderId: { $in: orderIds } })
      .select('orderId rmaNumber returnId status refundAmount refundStatus items createdAt')
      .lean();
   
    console.log(`[attachReturnsToOrders] Found ${returns.length} returns for ${orderIds.length} orders`);
   
    const returnsByOrder = {};
    returns.forEach((ret) => {
      const key = String(ret.orderId);
      if (!returnsByOrder[key]) returnsByOrder[key] = [];
      returnsByOrder[key].push(ret);
    });
   
    return orders.map((order) => ({
      ...order,
      returns: returnsByOrder[String(order.dbeOrderId)] || [],
    }));
  } catch (err) {
    console.error('[attachReturnsToOrders] Error fetching returns:', err.message);
    return orders.map((order) => ({
      ...order,
      returns: [],
    }));
  }
};
 
const getOrders = async (query = {}) => {
  const { page, limit, skip } = getPagination(query);
 
  // Both D-BE and S-BE share the same MongoDB `orders` collection.
  // D-BE orders have orderNumber like ORD-{13-digit-timestamp}-{4-digits} (dealer)
  // or WEB-{13-digit-timestamp}-{4-digits} (Buvvas Ecommerce).
  // S-BE orders (webhook-linked + manual) always look like ORD-{8-digit-date}-{seq}.
  // Only match that format so D-BE-native documents never appear twice.
  const match = {
    orderNumber: /^ORD-\d{8}-\d+$/,
  };
 
  if (query.status) match.status = query.status;
  if (query.orderType) match.orderType = query.orderType;
  if (query.dealerId) match.dealerId = query.dealerId;
 
  // Date filter
  if (query.startDate || query.endDate) {
    match.createdAt = {};
    if (query.startDate) match.createdAt.$gte = new Date(query.startDate);
    if (query.endDate) match.createdAt.$lte = new Date(query.endDate);
  }
 
  // Search functionality
  if (query.search) {
    const re = new RegExp(query.search, "i");
 
    const Dealer = require("../dealer/model/Dealer.model");
 
    const dealers = await Dealer.find({
      $or: [
        { businessName: re },
        { dealerCode: re },
        { phone: re }
      ]
    })
      .select("_id")
      .lean();
 
      const returns = await ReturnModel.find({
        $or: [
          { rmaNumber: re },
          { returnId: re },
        ],
      })
      .select("orderId")
      .lean();
      console.log(returns)
    const dealerIds = dealers.map(d => d._id);
 
    match.$or = [
      { orderNumber: re },
      ...(dealerIds.length ? [{ dealerId: { $in: dealerIds } }] : []),
      ...(returns.length ? [{ _id: { $in: returns.map(r => r.orderId) } }] : []),
    ];
  }
 
  const [data, total] = await Promise.all([
    Order.find(match)
      .populate("dealerId") // full dealer info
      .populate("confirmedBy", "name")
      .populate()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
 
    Order.countDocuments(match),
  ]);
 
  const dataWithReturns = data.length
    ? await attachReturnsToOrders(data)
    : data;
 
  return { data: dataWithReturns, pagination: buildMeta(total, page, limit) };
};
 
const getOrderById = async (id) => {
  const order = await Order.findById(id)
    .populate('dealerId')
    .populate('confirmedBy', 'name email')
    // .populate('invoiceId')
    .lean();
  if (!order) throw new AppError('Order not found', 404);
 
  // DealerApp orders embed items directly; SupplierApp orders use separate OrderItem collection
  const items = order.items?.length
    ? order.items
    : await OrderItem.find({ orderId: id })
      .populate('productId', 'name productCode unit hsnCode')
      .populate('warehouseId', 'name code')
      .lean();
 
  const returns = await ReturnModel.find({ orderId: order.dbeOrderId })
    .select('rmaNumber returnId status refundAmount refundStatus items createdAt updatedAt reason processedBy dealerId')
    .lean();
 
  console.log(`[getOrderById] Order ${id}: Found ${returns.length} returns`);
 
  return { ...order, items, returns };
};
 
const updateOrderStatus = async (orderId, status, userId, extraFields = {}) => {
  const allowed = {
    confirmed: ['pending', 'draft'],
    processing: ['confirmed'],
    shipped: ['processing', 'confirmed'],
    out_for_delivery: ['shipped', 'processing'],
    delivered: ['shipped', 'out_for_delivery', 'processing'],
  };
  const order = await Order.findById(orderId);
  if (!order) throw new AppError('Order not found', 404);
 
  const validFrom = allowed[status];
  if (!validFrom || !validFrom.includes(order.status)) {
    throw new AppError(`Cannot move order from ${order.status} to ${status}`, 400);
  }
 
  const before = { status: order.status };
  order.status = status;
  if (status === 'shipped') {
    order.shippedAt = new Date();
    // Auto-create Nimbus Post shipment if credentials are set and AWB not already assigned
    if (process.env.NIMBUSPOST_EMAIL && !order.trackingId) {
      try {
        const npService = require('../nimbuspost/nimbuspost.service');

        // Compute total shipping weight from product specifications
        const orderItems = order.items?.length
          ? order.items
          : await OrderItem.find({ orderId: order._id }).lean();
        const productIds = orderItems.map(i => i.productId).filter(Boolean);
        const products   = productIds.length
          ? await Product.find({ _id: { $in: productIds } }, 'specifications.weight').lean()
          : [];
        const weightMap  = Object.fromEntries(products.map(p => [p._id.toString(), p.specifications?.weight]));
        const totalWeightKg = orderItems.reduce((sum, i) => {
          const w = weightMap[i.productId?.toString()];
          return sum + (w > 0 ? w * (Number(i.quantity) || 1) : 0);
        }, 0);
        // Attach computed weight (in kg) to order for nimbuspost.service to pick up
        order._computedWeightKg = totalWeightKg > 0 ? totalWeightKg : null;

        const shipment = await npService.createShipment(order);
        if (shipment?.awb_number) {
          order.trackingId = String(shipment.awb_number);
          order.carrier = shipment.courier_name || 'NimbusPost';
          extraFields.trackingId = order.trackingId;
          extraFields.carrier = order.carrier;
          console.log(`[NimbusPost] Shipment created for ${order.orderNumber} — AWB: ${order.trackingId}`);
        }
      } catch (npErr) {
        console.error(`[NimbusPost] Shipment creation failed for ${order.orderNumber}:`, npErr.message, npErr.response?.data || '');
      }
    }
  }
  if (status === 'delivered') order.deliveredAt = new Date();
  if (extraFields.trackingId) order.trackingId = extraFields.trackingId;
  if (extraFields.carrier) order.carrier = extraFields.carrier;
  await order.save();
 
  await auditService.log('order', orderId, 'update', userId, { before, after: { status } });
 
  // ── On delivered: write directly to DealerInventory (shared DB — no HTTP needed) ──
  if (status === 'delivered') {
    try {
      // Resolve embedded items or separate OrderItems
      const items = order.items?.length
        ? order.items
        : await OrderItem.find({ orderId: order._id }).lean();
 
      for (const item of items) {
        const pid = item.productId;
        if (!pid) continue;
 
        const product = await Product.findById(pid).lean();
        const purchasePrice = item.basePrice || item.unitPrice || product?.basePrice || product?.price || 0;
        const imageUrl = item.image || product?.images?.find(i => i.isPrimary)?.url || product?.images?.[0]?.url || '';
        const qty = Number(item.quantity) || 0;
        const threshold = Math.max(2, Math.ceil(qty * 0.2));
 
        await DealerInventory.findOneAndUpdate(
          { dealerId: order.dealerId, productId: pid },
          {
            // $inc: { receivedQty: qty, currentQty: qty },
            $setOnInsert: {
              productName: item.name || item.productName || product?.name || '',
              sku: item.sku || item.productCode || product?.sku || '',
              imageUrl,
              purchasePrice,
              soldQty: 0,
              threshold,
            },
          },
          { upsert: true, new: true }
        );
      }
      console.log(`[updateOrderStatus] Inventory credited for order ${order.orderNumber} (${items.length} item(s))`);
    } catch (invErr) {
      // Never block the status update if inventory write fails — log and continue
      console.error(`[updateOrderStatus] Inventory write failed for order ${order.orderNumber}:`, invErr.message);
    }
 
    // Mark all dispatched units for this order as 'delivered' so the dealer can use them in retail sales
    try {
      await DispatchedUnit.updateMany(
        { orderId: order._id, status: 'dispatched' },
        { $set: { status: 'delivered', dealerId: order.dealerId } }
      );
    } catch (duErr) {
      console.error(`[updateOrderStatus] DispatchedUnit status update failed for order ${order.orderNumber}:`, duErr.message);
    }
  }
 
  // On delivery: attach serial numbers to the invoice created at confirmation
  if (status === 'delivered') {
    try {
      // Fetch delivered units to get serial numbers per product
      const orderDispatchedUnits = await DispatchedUnit.find(
        { orderId: order._id, status: 'delivered' },
        'serialNumber productId'
      ).lean().catch(() => []);

      const serialsByProduct = {};
      orderDispatchedUnits.forEach(du => {
        const pid = du.productId?.toString();
        if (pid) {
          if (!serialsByProduct[pid]) serialsByProduct[pid] = [];
          serialsByProduct[pid].push(du.serialNumber);
        }
      });

      let deliveredInvoice;

      if (order.invoiceId) {
        // Normal path: invoice was created at confirmation — update line items with serial numbers
        deliveredInvoice = await Invoice.findById(order.invoiceId);
        if (deliveredInvoice) {
          deliveredInvoice.lineItems = (deliveredInvoice.lineItems || []).map(li => ({
            ...li.toObject ? li.toObject() : li,
            serialNumbers: serialsByProduct[li.productId?.toString()] || li.serialNumbers || [],
          }));
          await deliveredInvoice.save();
        }
      } else {
        // Fallback: invoice was not created at confirmation — create it now with serial numbers
        const items = order.items?.length
          ? order.items
          : await OrderItem.find({ orderId: order._id }).lean();

        const invoiceLineItems = (items || []).map((i) => ({
          productId:     i.productId,
          productName:   i.productName || i.name || '',
          productCode:   i.productCode || i.sku || '',
          hsnCode:       i.hsnCode || i.productId?.hsnCode || '',
          quantity:      Number(i.quantity) || 0,
          unitPrice:     Number(i.unitPrice || i.basePrice) || 0,
          taxRate:       Number(i.taxRate) || 0,
          taxAmount:     Number(i.taxAmount) || 0,
          lineTotal:     Number(i.lineTotal) || 0,
          serialNumbers: serialsByProduct[i.productId?.toString()] || [],
        }));

        const isAlreadyPaid = order.paymentStatus === 'completed';
        const isSplit = order.paymentMethod === 'split';
        const splitPaid = isSplit ? (Number(order.splitPayNowAmount) || 0) : 0;
        const amountPaid = isAlreadyPaid ? order.netAmount : splitPaid;
        const total = Number(order.netAmount) || 0;
        const invoiceStatus = amountPaid >= total ? 'paid' : (amountPaid > 0 ? 'partial' : 'issued');
        deliveredInvoice = await Invoice.create({
          orderId:      order._id,
          dealerId:     order.dealerId,
          invoiceType:  order.orderType === 'b2c' ? 'b2c' : 'b2b',
          partyName:    order.orderType === 'b2c' ? (order.customerName || '') : undefined,
          partyPhone:   order.orderType === 'b2c' ? (order.customerPhone || '') : undefined,
          partyAddress: order.orderType === 'b2c'
            ? [order.deliveryAddress?.fullAddress, order.deliveryAddress?.city, order.deliveryAddress?.state, order.deliveryAddress?.postalCode].filter(Boolean).join(', ')
            : undefined,
          shippingAddress: shipToFromOrder(order),
          lineItems:    invoiceLineItems,
          subtotal:     order.subtotal,
          taxAmount:    order.taxAmount,
          totalAmount:  total,
          amountPaid,
          status:       invoiceStatus,
          paymentMode:  order.paymentMethod || undefined,
          issuedAt:     new Date(),
          dueDate:      addDays(new Date(), 30),
        });
        order.invoiceId = deliveredInvoice._id;
        await order.save();
      }

      // Link dispatched units to the invoice for warranty tracking
      if (deliveredInvoice && orderDispatchedUnits.length > 0) {
        const serialNums = orderDispatchedUnits.map(du => du.serialNumber);
        await DispatchedUnit.updateMany(
          { serialNumber: { $in: serialNums } },
          { $set: { invoiceId: deliveredInvoice._id } }
        ).catch(() => {});
      }

      await auditService.log('order', orderId, 'invoice:serial-update', userId, {
        before: { status: 'delivered' },
        after: { invoiceId: deliveredInvoice?._id },
      });

      // Notify dealer with updated invoice data
      if (deliveredInvoice) {
        try {
          notifyDealerOrderStatus(order, 'delivered', {
            invoice: {
              supplierInvoiceId: deliveredInvoice._id.toString(),
              invoiceNumber:     deliveredInvoice.invoiceNumber,
              amount:            deliveredInvoice.totalAmount,
              subtotal:          deliveredInvoice.subtotal,
              taxAmount:         deliveredInvoice.taxAmount || 0,
              status:            deliveredInvoice.status,
              dueDate:           deliveredInvoice.dueDate,
              paymentMode:       deliveredInvoice.paymentMode || null,
              lineItems: (deliveredInvoice.lineItems || []).map(i => ({
                productId:    i.productId ? i.productId.toString() : null,
                productName:  i.productName  || '',
                productCode:  i.productCode  || '',
                quantity:     i.quantity     || 0,
                unitPrice:    i.unitPrice    || 0,
                taxRate:      i.taxRate      || 0,
                taxAmount:    i.taxAmount    || 0,
                lineTotal:    i.lineTotal    || 0,
                serialNumbers: (i.serialNumbers || []).map(s => String(s).trim().toUpperCase()).filter(Boolean),
              })),
            },
          });
        } catch (notifyErr) {
          console.error('[updateOrderStatus] notifyDealerOrderStatus (invoice) failed:', notifyErr.message);
        }
      }
    } catch (err) {
      console.error('[updateOrderStatus] Invoice serial update failed for order', order.orderNumber, err.message);
    }
  }

  // Keep the HTTP notify as a best-effort fallback (updates timeline/notifications on dealer side)
  notifyDealerOrderStatus(order, status, extraFields);
 
  // After confirming a webhook/dealer order, check stock levels and notify both sides
  if (status === 'confirmed') {
    const items = order.items?.length
      ? order.items
      : await OrderItem.find({ orderId: order._id }).lean();
 
    console.log(`[updateOrderStatus] confirmed order=${orderId} items=${items.length}`);

    // Idempotency guard — same as confirmOrder(): claim the deduction
    // exactly once per order (shared stockDeductedAt field), and skip
    // entirely for website (b2c) orders since the dealer backend reliably
    // deducts this same shared Product.currentStockQty via webhook for
    // those. b2b (dealer-app) orders keep the local deduction — see the
    // matching comment in confirmOrder() for why.
    const stockClaim = await Order.findOneAndUpdate(
      { _id: orderId, stockDeductedAt: null },
      { $set: { stockDeductedAt: new Date() } }
    );

    if (stockClaim && order.orderType !== 'b2c') {
      for (const item of items) {
        const pid = item.productId;
        const qty = Number(item.quantity) || 0;
        if (!pid || qty <= 0) continue;
        console.log(`[updateOrderStatus] deducting qty=${qty} from productId=${pid}`);
        try {
          const updated = await changeStock(pid, -qty);
          console.log(`[updateOrderStatus] product=${pid} newStockQty=${updated?.currentStockQty ?? 'NOT FOUND'}`);
        } catch (stockErr) {
          console.error(`[updateOrderStatus] stock deduction failed for product ${pid}:`, stockErr.message);
        }
      }
    }

    pushStockStatusAfterConfirm(items, order.orderNumber);
  }
 
  return order;
};
 
// Serials per line, read from the order's invoice when there is one (null when not invoiced yet)
const getOrderSerials = async (orderId) => {
  const order = await Order.findById(orderId).select('invoiceId').lean();
  if (!order) throw new AppError('Order not found', 404);
  if (!order.invoiceId) return null;
  const invoice = await require('../payments/model/Invoice.model').findById(order.invoiceId)
    .select('lineItems.quantity lineItems.serialNumbers').lean();
  return (invoice?.lineItems || []).map((li) => ({ quantity: li.quantity, serialNumbers: li.serialNumbers || [] }));
};

const saveOrderSerials = async (orderId, lineSerials, user) => {
  const order = await Order.findById(orderId);
  if (!order) throw new AppError('Order not found', 404);

  // Already invoiced: the invoice holds the serials (replacing ones already on it is refused there)
  if (order.invoiceId) {
    await require('../payments/invoice.service').saveSerialNumbers(order.invoiceId, lineSerials || [], user);
    return { orderId, savedCount: (lineSerials || []).flatMap((ls) => ls.serialNumbers || []).length };
  }

  const allowed = ['confirmed', 'processing', 'shipped', 'out_for_delivery'];
  if (!allowed.includes(order.status)) {
    throw new AppError(`Cannot save serials for order in ${order.status} status`, 400);
  }

  // Serials already on an invoice are changed on the invoice, by the Serial Manager
  if (await DispatchedUnit.exists({ orderId: order._id, invoiceId: { $ne: null } })) {
    throw new AppError('These serial numbers are already on an invoice — the Serial Manager can change them there', 400);
  }

  // Release any previously assigned serials back to in_stock
  await DispatchedUnit.updateMany(
    { orderId: order._id, status: 'dispatched' },
    { $set: { status: 'in_stock' }, $unset: { orderId: '' } }
  );

  // Assign selected serials to this order
  const allSerials = (lineSerials || []).flatMap(ls => ls.serialNumbers || []);
  if (allSerials.length > 0) {
    await DispatchedUnit.updateMany(
      { serialNumber: { $in: allSerials }, status: 'in_stock' },
      { $set: { orderId: order._id, status: 'dispatched', dealerId: order.dealerId } }
    );
  }

  return { orderId, savedCount: allSerials.length };
};

const getOrderTracking = async (orderId) => {
  const order = await Order.findById(orderId).select('orderNumber trackingId carrier status shippedAt deliveredAt timeline').lean();
  if (!order) throw new AppError('Order not found', 404);

  const result = {
    orderNumber:  order.orderNumber,
    status:       order.status,
    trackingId:   order.trackingId  || null,
    carrier:      order.carrier     || null,
    shippedAt:    order.shippedAt   || null,
    deliveredAt:  order.deliveredAt || null,
    timeline:     order.timeline    || [],
    liveTracking: null,
  };

  if (order.trackingId && process.env.NIMBUSPOST_EMAIL) {
    try {
      const npService = require('../nimbuspost/nimbuspost.service');
      result.liveTracking = await npService.trackShipment(order.trackingId);
    } catch (err) {
      console.error(`[NimbusPost] Track failed for AWB ${order.trackingId}:`, err.message);
    }
  }

  return result;
};

module.exports = { createOrder, confirmOrder, cancelOrder, getOrders, getOrderStats, getOrderById, updateOrderStatus, getOrderSerials, saveOrderSerials, getOrderTracking };
 