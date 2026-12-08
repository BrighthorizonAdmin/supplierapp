const mongoose = require('mongoose');
const CrmQuotation = require('./CrmQuotation.model');

/**
 * CRM invoice. Created only from a CRM quotation that is a Sales Order. Own collection ("crminvoices"),
 * separate from the supplier app's invoices.
 * Status: Draft > Posted (or Cancelled). Payment: Not Paid > Partially Paid > Paid (Register Payment).
 * A Sales Order can be billed in parts (several invoices) until its balance is zero.
 */
const INVOICE_STATUS = ['Draft', 'Posted', 'Cancelled', 'Paid']; // 'Paid' only on old records (now Posted + paymentStatus Paid)
const PAYMENT_STATUS = ['Not Paid', 'Partially Paid', 'Paid'];
const s = { type: String, trim: true, default: '' };

const paymentSchema = new mongoose.Schema(
  {
    amount: { type: Number, min: 0, default: 0 },
    date: { type: Date, default: Date.now },
    ref: s,
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: s,
  },
  { _id: true, timestamps: true }
);

const crmInvoiceSchema = new mongoose.Schema(
  {
    number: { type: String, unique: true, uppercase: true, trim: true },
    status: { type: String, enum: INVOICE_STATUS, default: 'Draft' },
    paymentStatus: { type: String, enum: PAYMENT_STATUS, default: 'Not Paid' },
    quotation: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmQuotation', required: true },
    quotationNumber: s,
    opportunity: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmOpportunity' },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmProspect' },
    customerName: s,
    address: s,
    gstin: s,
    state: s,
    city: s,
    grade: s,
    gstTreatment: s,
    attention: s,
    customerRef: s,
    salesperson: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    taxType: { type: String, enum: CrmQuotation.TAX_TYPES, default: 'Local' },
    invoiceBranch: s,
    paymentTerms: s,
    invoiceDate: { type: Date, default: Date.now },
    dueDate: { type: Date },
    share: { type: Number, default: 100 }, // % of the Sales Order billed on this invoice
    narration: s,
    lines: [CrmQuotation.lineSchema],
    terms: { type: String, default: '' },
    untaxed: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    amountPaid: { type: Number, default: 0 },
    payments: [paymentSchema],
    postedAt: { type: Date },
    paidAt: { type: Date },
    paymentRef: s,
    followers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    activities: [CrmQuotation.activitySchema],
    timeline: [CrmQuotation.timelineSchema],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

crmInvoiceSchema.index({ quotation: 1 });

const model = mongoose.model('CrmInvoice', crmInvoiceSchema);
model.INVOICE_STATUS = INVOICE_STATUS;
model.PAYMENT_STATUS = PAYMENT_STATUS;
module.exports = model;
