/**
 * Party ledger (customer-wise statement) built from Sales Invoices — READ ONLY.
 *
 * Each party (a dealer, or a customer billed by name) gets one statement:
 *   Invoice              → debit  (invoice total)
 *   Received on invoice  → credit (amount received when the invoice was made / through
 *                          the order flow — everything in amountPaid that is not a later receipt)
 *   Payment received     → credit (each "Receive Payment" adjustment, on its own date)
 * with a running balance. Draft, cancelled and dealer-app retail copies are left out.
 * It never writes anything, so the existing order ledger and invoices are unaffected.
 */
const mongoose = require('mongoose');
const Invoice = require('./model/Invoice.model');
const { AppError } = require('../../middlewares/error.middleware');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const BASE = { status: { $nin: ['draft', 'cancelled'] }, invoiceType: { $ne: 'retail' }, dbeInvoiceId: { $in: [null, ''] } };
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const keyOf = (inv) => (inv.dealerId ? `d:${inv.dealerId}` : `n:${str(inv.partyName).toLowerCase()}`);

const receiptsTotal = (inv) => r2((inv.receipts || []).filter((r) => !r.reversedAt).reduce((s, r) => s + (Number(r.amount) || 0), 0));

// One row per party with totals (for the party list)
const getParties = async (query = {}) => {
  const match = { ...BASE };
  const q = str(query.q);
  if (q) match.partyName = { $regex: escRe(q), $options: 'i' };
  const invoices = await Invoice.find(match)
    .select('dealerId partyName partyPhone partyGST invoiceType totalAmount amountPaid invoiceDate')
    .populate('dealerId', 'businessName ownerName phone')
    .lean();

  const map = new Map();
  for (const inv of invoices) {
    const dealer = inv.dealerId && typeof inv.dealerId === 'object' ? inv.dealerId : null;
    const key = dealer ? `d:${dealer._id}` : `n:${str(inv.partyName).toLowerCase()}`;
    if (key === 'n:') continue;
    const g = map.get(key) || {
      key,
      dealerId: dealer ? String(dealer._id) : '',
      partyName: str(dealer?.businessName) || str(inv.partyName) || str(dealer?.ownerName),
      partyPhone: str(inv.partyPhone) || str(dealer?.phone),
      type: dealer ? 'Dealer' : (inv.invoiceType === 'b2c' ? 'Customer' : 'Party'),
      invoices: 0, total: 0, paid: 0, balance: 0, lastDate: null,
    };
    g.invoices += 1;
    g.total = r2(g.total + (Number(inv.totalAmount) || 0));
    g.paid = r2(g.paid + Math.min(Number(inv.amountPaid) || 0, Number(inv.totalAmount) || 0));
    g.balance = r2(g.total - g.paid);
    if (!g.lastDate || new Date(inv.invoiceDate) > new Date(g.lastDate)) g.lastDate = inv.invoiceDate;
    map.set(key, g);
  }
  const rows = [...map.values()];
  if (query.due === 'true') return rows.filter((r) => r.balance > 0.009).sort((a, b) => b.balance - a.balance);
  return rows.sort((a, b) => b.balance - a.balance || String(a.partyName).localeCompare(String(b.partyName)));
};

// Statement for one party: ?key=d:<dealerId> or ?key=n:<party name>, optional from / to (YYYY-MM-DD)
const getStatement = async (query = {}) => {
  const key = str(query.key);
  const match = { ...BASE };
  if (key.startsWith('d:') && mongoose.isValidObjectId(key.slice(2))) {
    match.dealerId = new mongoose.Types.ObjectId(key.slice(2));
  } else if (key.startsWith('n:') && key.length > 2) {
    match.dealerId = { $in: [null] };
    match.partyName = { $regex: `^${escRe(key.slice(2))}$`, $options: 'i' };
  } else {
    throw new AppError('Choose a party', 400);
  }

  const invoices = await Invoice.find(match)
    .select('invoiceNumber invoiceDate dueDate totalAmount amountPaid paymentMode orderId receipts status partyName partyPhone partyGST dealerId')
    .populate('dealerId', 'businessName ownerName phone gstNumber gstin')
    .sort({ invoiceDate: 1, createdAt: 1 })
    .lean();
  if (!invoices.length) throw new AppError('No invoices found for this party', 404);

  const entries = [];
  for (const inv of invoices) {
    const total = r2(inv.totalAmount);
    const paid = r2(Math.min(Number(inv.amountPaid) || 0, total));
    const later = receiptsTotal(inv);
    const atInvoice = r2(Math.max(0, paid - later));
    const ref = { invoiceId: String(inv._id), invoiceNumber: inv.invoiceNumber };
    entries.push({ date: inv.invoiceDate, kind: 'invoice', label: 'Invoice', ...ref, details: inv.orderId ? 'Order invoice' : '', debit: total, credit: 0, order: 0 });
    if (atInvoice > 0) {
      entries.push({
        date: inv.invoiceDate, kind: 'paid', label: inv.orderId ? 'Received (order payments)' : 'Received on invoice', ...ref,
        details: inv.orderId ? '' : str(inv.paymentMode), debit: 0, credit: atInvoice, order: 1,
      });
    }
    for (const r of (inv.receipts || []).filter((x) => !x.reversedAt)) {
      entries.push({
        date: r.date, kind: 'receipt', label: 'Payment received', ...ref,
        details: [r.method, r.reference].filter(Boolean).join(' · '), debit: 0, credit: r2(r.amount), order: 2,
      });
    }
  }
  // Day first, then invoice → received with it → later payments, then time
  const day = (d) => { const x = new Date(d); return x.getFullYear() * 10000 + (x.getMonth() + 1) * 100 + x.getDate(); };
  entries.sort((a, b) => day(a.date) - day(b.date) || a.order - b.order || new Date(a.date) - new Date(b.date));

  const from = query.from ? new Date(`${query.from}T00:00:00`) : null;
  const to = query.to ? new Date(`${query.to}T23:59:59.999`) : null;
  let opening = 0;
  const rows = [];
  let running = 0;
  for (const e of entries) {
    const d = new Date(e.date);
    if (from && d < from) { opening = r2(opening + e.debit - e.credit); running = opening; continue; }
    if (to && d > to) continue;
    running = r2(running + e.debit - e.credit);
    const { order, ...row } = e;
    rows.push({ ...row, balance: running });
  }

  const first = invoices[0];
  const dealer = first.dealerId && typeof first.dealerId === 'object' ? first.dealerId : null;
  const totals = rows.reduce((t, r) => ({ debit: r2(t.debit + r.debit), credit: r2(t.credit + r.credit) }), { debit: 0, credit: 0 });
  return {
    party: {
      key,
      name: str(dealer?.businessName) || str(first.partyName) || str(dealer?.ownerName),
      phone: str(first.partyPhone) || str(dealer?.phone),
      gstin: str(first.partyGST) || str(dealer?.gstNumber) || str(dealer?.gstin),
    },
    opening,
    rows,
    totals,
    closing: r2(opening + totals.debit - totals.credit),
  };
};

module.exports = { getParties, getStatement, keyOf };
