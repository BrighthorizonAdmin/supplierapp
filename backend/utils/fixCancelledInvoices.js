/**
 * One-time fix for invoices cancelled before cancelling put stock back.
 *
 * For each cancelled invoice not yet handled (no cancelStockReturnedAt) it does what
 * cancelling an invoice does now (see planCancelStock / applyCancelStock):
 *   - invoice made directly in Sales Invoice: its serials go back to in_stock
 *     (and its quantity, if it was never put back)
 *   - invoice on a delivered order: serials back to in_stock, supplier stock up,
 *     the units come out of the dealer's stock — like a return
 *   - order not delivered / dealer-app invoice: no stock moves, only marked as handled
 * It also sets the balance of every cancelled invoice to 0.
 *
 * An invoice that can't be returned (serial sold by the dealer, dealer no longer has
 * the units, a return on the order) is skipped and listed — nothing changes for it.
 *
 * Usage (from backend/):
 *   node utils/fixCancelledInvoices.js            dry run: lists what would change
 *   node utils/fixCancelledInvoices.js --apply    makes the changes
 * Safe to run again: handled invoices are skipped.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Invoice = require('../modules/payments/model/Invoice.model');
const DispatchedUnit = require('../modules/dispatchedUnits/model/DispatchedUnit.model');
const { planCancelStock, applyCancelStock } = require('../modules/payments/invoice.service');

const APPLY = process.argv.includes('--apply');
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/supplierDB';

const qtyText = (lineItems = []) => lineItems
  .filter((li) => li.productId && Number(li.quantity))
  .map((li) => `${li.productName || li.productId} × ${li.quantity}`)
  .join(', ');

// Serials of this invoice that are still out of stock (what releaseSerials will move)
const serialsToRelease = async (invoice, serials) => {
  if (!serials.length) return [];
  const owner = [{ invoiceId: invoice._id }];
  if (invoice.orderId) owner.push({ orderId: invoice.orderId, invoiceId: { $in: [null] } });
  const units = await DispatchedUnit.find({ serialNumber: { $in: serials }, $or: owner, status: { $ne: 'in_stock' } })
    .select('serialNumber').lean();
  return units.map((u) => u.serialNumber);
};

const run = async () => {
  await mongoose.connect(MONGODB_URI);
  console.log(`Connected to ${mongoose.connection.name} — ${APPLY ? 'APPLYING changes' : 'DRY RUN (nothing is changed; add --apply)'}\n`);

  const invoices = await Invoice.find({ status: 'cancelled', cancelStockReturnedAt: null }).sort({ cancelledAt: 1 });
  console.log(`${invoices.length} cancelled invoice(s) not handled yet\n`);

  let returned = 0, marked = 0;
  const skipped = [];
  for (const invoice of invoices) {
    const label = `${invoice.invoiceNumber || invoice._id}`;
    let plan;
    try {
      plan = await planCancelStock(invoice);
    } catch (err) {
      skipped.push(`${label}: ${err.message}`);
      continue;
    }

    const serials = await serialsToRelease(invoice, plan.serials);
    const directQty = invoice.stockDeductedAt; // a direct invoice whose quantity never went back
    const orderQty = plan.returnsOrderStock && plan.order.stockDeductedAt;
    const moves = [];
    if (directQty) moves.push(`supplier stock + (${qtyText(invoice.lineItems)}), less serials typed new`);
    if (orderQty) moves.push(`supplier stock + (${qtyText(invoice.lineItems)})`);
    if (serials.length) moves.push(`serials back in stock: ${serials.join(', ')}`);
    if (plan.returnsOrderStock && plan.order.dealerId) moves.push(`dealer stock − (${qtyText(invoice.lineItems)})`);

    if (moves.length) {
      returned += 1;
      console.log(`${label}${plan.order ? ` (order ${plan.order.orderNumber || plan.order._id}, ${plan.order.status})` : ''}`);
      moves.forEach((m) => console.log(`   ${m}`));
    } else {
      marked += 1;
    }
    if (APPLY) await applyCancelStock(invoice, plan);
  }

  const balances = await Invoice.countDocuments({ status: 'cancelled', balance: { $ne: 0 } });
  if (APPLY && balances) await Invoice.updateMany({ status: 'cancelled', balance: { $ne: 0 } }, { $set: { balance: 0 } });

  console.log(`\n${APPLY ? 'Done' : 'Would do'}:`);
  console.log(`  ${returned} invoice(s) with stock/serials put back`);
  console.log(`  ${marked} invoice(s) with nothing to move (marked as handled)`);
  console.log(`  ${balances} cancelled invoice(s) with balance set to 0`);
  if (skipped.length) {
    console.log(`  ${skipped.length} skipped — fix by hand:`);
    skipped.forEach((s) => console.log(`    ${s}`));
  }
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect();
  process.exit(1);
});
