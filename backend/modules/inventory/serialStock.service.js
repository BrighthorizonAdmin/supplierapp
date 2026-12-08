const mongoose = require('mongoose');
const Product = require('../products/model/Product.model');
const DispatchedUnit = require('../dispatchedUnits/model/DispatchedUnit.model');
const logger = require('../../utils/logger');

/**
 * Raises a product's stock when it is lower than the serials registered in stock — left
 * over from when stock could go below zero (-1, plus one serial, gave 0).
 *
 * Stock is only ever raised: many products have stock without serials, so a higher count
 * is normal. Units that left, or are promised, without a serial picked are taken off
 * first, because their serial is still listed as in stock:
 *   - confirmed orders not shipped yet
 *   - orders shipped, and invoices or retail sales made, since the serials were registered
 * Runs at server start; does nothing once stock and serials agree.
 */

const OPEN = ['confirmed', 'processing'];
const SHIPPED = ['shipped', 'out_for_delivery', 'delivered'];
const coll = (name) => mongoose.connection.collection(name);

const unitsWithoutSerial = async (productId, since) => {
  const product = { $in: [productId, String(productId)] };
  const qtyOf = (lines = []) => lines
    .filter((l) => String(l.productId) === String(productId))
    .reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);

  const itemDocs = await coll('orderitems').find({ productId: product }).toArray();
  const orders = await coll('orders').find({
    $or: [{ 'items.productId': product }, { _id: { $in: itemDocs.map((i) => i.orderId) } }],
    status: { $in: [...OPEN, ...SHIPPED] },
  }).toArray();
  // Dealer-app orders are stored twice (theirs and our copy, linked by dbeOrderId) — use ours
  const copied = new Set(orders.map((o) => o.dbeOrderId).filter(Boolean).map(String));

  let units = 0;
  for (const order of orders) {
    if (copied.has(String(order._id))) continue;
    if (SHIPPED.includes(order.status) && new Date(order.confirmedAt || order.createdAt) < since) continue;
    const own = itemDocs.filter((i) => String(i.orderId) === String(order._id));
    const picked = await DispatchedUnit.countDocuments({ orderId: order._id, productId, status: { $ne: 'in_stock' } });
    units += Math.max(0, qtyOf(own.length ? own : order.items) - picked);
  }

  const invoices = await coll('invoices').find({
    'lineItems.productId': product, stockDeductedAt: { $gte: since }, status: { $ne: 'cancelled' },
  }).toArray();
  invoices.forEach((inv) => { units += qtyOf(inv.lineItems.filter((l) => !l.serialNumbers?.length)); });

  const retail = await coll('retailorders').find({
    'items.productId': product, createdAt: { $gte: since }, status: { $ne: 'cancelled' },
  }).toArray();
  retail.forEach((order) => { units += qtyOf(order.items); });
  return units;
};

const raiseStockToSerials = async () => {
  const registered = await DispatchedUnit.aggregate([
    { $match: { status: 'in_stock', isDeleted: { $ne: true }, productId: { $ne: null } } },
    { $group: { _id: '$productId', serials: { $sum: 1 }, since: { $min: '$createdAt' } } },
  ]);
  let raised = 0;
  for (const { _id, serials, since } of registered) {
    const product = await Product.findById(_id).select('name currentStockQty').lean();
    const current = product?.currentStockQty ?? 0;
    if (!product || serials <= current) continue;
    const stock = serials - await unitsWithoutSerial(_id, since || new Date(0));
    if (stock <= current) continue;
    // Skipped if the stock changed meanwhile; the next start looks again
    const { modifiedCount } = await Product.updateOne({ _id, currentStockQty: product.currentStockQty }, { $set: { currentStockQty: stock } });
    if (!modifiedCount) continue;
    raised += 1;
    logger.info(`Stock of "${product.name}" raised from ${current} to ${stock} to match its ${serials} registered serial(s)`);
  }
  return raised;
};

module.exports = { raiseStockToSerials };
