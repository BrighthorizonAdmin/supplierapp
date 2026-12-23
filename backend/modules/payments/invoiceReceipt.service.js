/**
 * Receive Payment on a Sales Invoice (payment adjustment).
 *
 * For invoices made directly in Sales Invoice (no order, not a dealer-app copy):
 * a customer pays part now and the rest later — each later payment is recorded
 * here and adjusted against the same invoice (amountPaid up, balance down,
 * status partial → paid).
 *
 * Order invoices keep using Finance → Ledger (it also moves the order, the
 * dealer's credit and the dealer app), so they are refused here.
 * Nothing in the existing invoice / payment / ledger flows calls this file.
 */
const Invoice = require('./model/Invoice.model');
const { AppError } = require('../../middlewares/error.middleware');
const auditService = require('../audit/audit.service');

const METHODS = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'NEFT', 'RTGS', 'Card', 'Other'];
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());

const activeReceiptsTotal = (invoice) => r2((invoice.receipts || [])
  .filter((r) => !r.reversedAt)
  .reduce((s, r) => s + (Number(r.amount) || 0), 0));

const statusFor = (total, paid, current) => {
  if (total > 0 && paid >= total - 0.01) return 'paid';
  if (paid > 0) return 'partial';
  return current === 'overdue' ? 'overdue' : 'issued';
};

const loadOpen = async (id) => {
  const invoice = await Invoice.findById(id);
  if (!invoice) throw new AppError('Invoice not found', 404);
  if (invoice.status === 'draft') throw new AppError('Issue the invoice first, then record payments against it', 400);
  if (invoice.status === 'cancelled') throw new AppError('This invoice is cancelled', 400);
  if (invoice.dbeInvoiceId || invoice.invoiceType === 'retail') {
    throw new AppError('This invoice was created in the dealer app — payments are recorded there', 400);
  }
  if (invoice.orderId) {
    throw new AppError('This invoice belongs to an order — record the payment in Finance → Ledger', 400);
  }
  return invoice;
};

const receivePayment = async (id, body = {}, user = {}) => {
  const invoice = await loadOpen(id);

  const amount = r2(body.amount);
  if (!(amount > 0)) throw new AppError('Enter the amount received', 400);
  const total = r2(invoice.totalAmount);
  const balance = r2(total - (Number(invoice.amountPaid) || 0));
  if (balance <= 0.009) throw new AppError('This invoice is already fully paid', 400);
  if (amount > balance + 0.01) throw new AppError(`Amount is more than the balance due (₹${balance})`, 400);

  const method = METHODS.includes(str(body.method)) ? str(body.method) : null;
  if (!method) throw new AppError(`Payment method must be one of: ${METHODS.join(', ')}`, 400);

  // A plain YYYY-MM-DD is that day at noon (server time), so it sorts after the same day's invoice
  const ymd = /^\d{4}-\d{2}-\d{2}$/.test(str(body.date));
  let date = !body.date ? new Date() : ymd ? new Date(`${str(body.date)}T12:00:00`) : new Date(body.date);
  if (Number.isNaN(date.getTime())) throw new AppError('Payment date is not valid', 400);
  const endOfToday = new Date(); endOfToday.setHours(23, 59, 59, 999);
  if (date > endOfToday) throw new AppError('Payment date cannot be in the future', 400);
  if (invoice.invoiceDate && date < new Date(new Date(invoice.invoiceDate).setHours(0, 0, 0, 0))) {
    throw new AppError('Payment date cannot be before the invoice date', 400);
  }

  const receipt = {
    amount, method, date,
    reference: str(body.reference).slice(0, 100),
    note: str(body.note).slice(0, 300),
    receivedBy: user.id || undefined,
    receivedByName: str(user.name),
    createdAt: new Date(),
  };

  // Atomic: only applies if the invoice still has room for this amount (two people at once)
  const updated = await Invoice.findOneAndUpdate(
    {
      _id: invoice._id,
      status: { $nin: ['draft', 'cancelled'] },
      $expr: { $lte: [{ $add: ['$amountPaid', amount] }, { $add: ['$totalAmount', 0.01] }] },
    },
    { $inc: { amountPaid: amount }, $push: { receipts: receipt } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new AppError('This payment would exceed the invoice total — refresh and check the balance', 409);

  const paid = r2(Math.min(updated.amountPaid, updated.totalAmount));
  await Invoice.updateOne({ _id: updated._id }, {
    $set: { amountPaid: paid, balance: r2(Math.max(0, updated.totalAmount - paid)), status: statusFor(r2(updated.totalAmount), paid, updated.status) },
  });

  await auditService.log('invoice', invoice._id, 'receive-payment', user.id, {
    after: { invoiceNumber: invoice.invoiceNumber, amount, method, reference: receipt.reference },
  }).catch(() => {});

  return Invoice.findById(invoice._id).lean();
};

// Super Admin: take back a payment recorded by mistake (kept on the invoice, marked reversed)
const reversePayment = async (id, receiptId, body = {}, user = {}) => {
  const invoice = await loadOpen(id);
  const receipt = (invoice.receipts || []).find((r) => String(r._id) === String(receiptId));
  if (!receipt) throw new AppError('Payment not found on this invoice', 404);
  if (receipt.reversedAt) throw new AppError('This payment is already reversed', 400);
  const reason = str(body.reason);
  if (!reason) throw new AppError('Give a reason for reversing this payment', 400);

  const amount = r2(receipt.amount);
  const res = await Invoice.updateOne(
    { _id: invoice._id, receipts: { $elemMatch: { _id: receipt._id, reversedAt: null } } },
    {
      $inc: { amountPaid: -amount },
      $set: {
        'receipts.$.reversedAt': new Date(),
        'receipts.$.reversedByName': str(user.name),
        'receipts.$.reverseReason': reason.slice(0, 300),
      },
    },
  );
  if (!res.modifiedCount) throw new AppError('This payment is already reversed', 409);

  const fresh = await Invoice.findById(invoice._id);
  const paid = r2(Math.max(0, Math.min(fresh.amountPaid, fresh.totalAmount)));
  await Invoice.updateOne({ _id: fresh._id }, {
    $set: { amountPaid: paid, balance: r2(Math.max(0, fresh.totalAmount - paid)), status: statusFor(r2(fresh.totalAmount), paid, fresh.status) },
  });

  await auditService.log('invoice', invoice._id, 'reverse-payment', user.id, {
    before: { amount, method: receipt.method }, after: { reason },
  }).catch(() => {});

  return Invoice.findById(invoice._id).lean();
};

module.exports = { receivePayment, reversePayment, activeReceiptsTotal, METHODS };
