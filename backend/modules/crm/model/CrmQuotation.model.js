const mongoose = require('mongoose');

/**
 * CRM quotation (requirement document, Chapter 3). Own collection ("crmquotations").
 * Stages: Draft > Quotation > Quotation Sent > Sales Order (or Cancelled).
 * Only a Sales Order can be invoiced (CrmInvoice).
 */
const QUOTE_STAGES = ['Draft', 'Quotation', 'Quotation Sent', 'Sales Order', 'Cancelled'];
const TAX_TYPES = ['Local', 'Interstate'];

const lineSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['product', 'section', 'note'], default: 'product' },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmProduct' },
    name: { type: String, trim: true, default: '' }, // product name at the time of quoting
    description: { type: String, default: '' },
    qty: { type: Number, min: 0, default: 1 },
    uom: { type: String, trim: true, default: 'Unit(s)' },
    price: { type: Number, min: 0, default: 0 },
    disc: { type: Number, min: 0, max: 100, default: 0 },
    gst: { type: Number, min: 0, max: 100, default: 18 },
  },
  { _id: true }
);

const timelineSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['mail', 'note', 'change', 'sys'], required: true },
    text: { type: String, default: '' }, // server-escaped HTML
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, default: '' },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

// a planned activity on a quotation / invoice (same fields as the lead's Schedule Activity window)
const activitySchema = new mongoose.Schema(
  {
    type: { type: String, trim: true, required: true },
    due: { type: Date, required: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    summary: { type: String, trim: true, default: '' },
    note: { type: String, trim: true, default: '' },
    done: { type: Boolean, default: false },
    doneAt: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: true, timestamps: true }
);

// a contact the quotation is addressed to (Attention can hold several contacts of the customer)
const attentionSchema = new mongoose.Schema({ name: { type: String, trim: true, default: '' }, email: { type: String, trim: true, default: '' } }, { _id: false });

// manager approval: a discount above the limit, or cancelling a confirmed Sales Order (sales reps only)
const approvalSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['', 'discount', 'cancel'], default: '' },
    status: { type: String, enum: ['', 'Pending', 'Approved', 'Rejected'], default: '' },
    reason: { type: String, trim: true, default: '' },
    maxDisc: { type: Number, default: 0 }, // highest line discount asked for
    limit: { type: Number, default: 0 },   // the limit at the time of asking
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, default: '' },
    at: { type: Date },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    decidedByName: { type: String, default: '' },
    decidedAt: { type: Date },
    note: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

// the version that was sent to the customer, kept when the quotation is revised
const revisionSchema = new mongoose.Schema(
  {
    rev: { type: Number, default: 0 },
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, default: '' },
    sentAt: { type: Date },
    taxType: { type: String, default: '' },
    untaxed: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    lines: [lineSchema],
  },
  { _id: true }
);

const GST_TREATMENTS = ['Registered Business - Regular', 'Registered Business - Composition', 'Unregistered Business', 'Consumer', 'Overseas', 'Special Economic Zone'];

const s = { type: String, trim: true, default: '' };

const crmQuotationSchema = new mongoose.Schema(
  {
    number: { type: String, unique: true, uppercase: true, trim: true },
    stage: { type: String, enum: QUOTE_STAGES, default: 'Draft' },
    opportunity: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmOpportunity' },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmProspect' },
    customerName: s,
    address: s, // printed address (flows from the prospect / company)
    gstin: s,
    state: s,
    attention: s, // names of the contacts the quotation is addressed to (joined, for lists and print)
    attentionEmail: s,
    attentions: [attentionSchema], // the contacts themselves
    contactSalesperson: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // the customer's own salesperson (prospect master)
    grade: s, // grade of customer (prospect master)
    gstTreatment: s,
    orderDate: { type: Date },
    parentContract: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmQuotation' }, // an earlier quotation this one was built from
    followers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    activities: [activitySchema],
    confirmRemark: s, // why it moved to Sales Order (mandatory)
    salesperson: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // required on new quotations (checked in the service, so older ones without one still work)
    template: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmQuoteTemplate' },
    priceList: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmPriceList' },
    taxType: { type: String, enum: TAX_TYPES, default: 'Local' },
    invoiceBranch: s,
    paymentTerms: s,
    customerRef: s,
    expiry: { type: Date },
    lines: [lineSchema],
    terms: { type: String, default: '' },
    untaxed: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    sentAt: { type: Date },
    confirmedAt: { type: Date },
    revision: { type: Number, default: 0 }, // 0 = original; each revise after sending adds 1
    revisions: [revisionSchema],
    approval: { type: approvalSchema, default: () => ({}) },
    approvedDisc: { type: Number, default: 0 }, // highest line discount a manager has approved
    timeline: [timelineSchema],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

crmQuotationSchema.index({ opportunity: 1 });
crmQuotationSchema.index({ stage: 1, createdAt: -1 });

const model = mongoose.model('CrmQuotation', crmQuotationSchema);
model.QUOTE_STAGES = QUOTE_STAGES;
model.TAX_TYPES = TAX_TYPES;
model.lineSchema = lineSchema;
model.timelineSchema = timelineSchema;
model.activitySchema = activitySchema;
model.GST_TREATMENTS = GST_TREATMENTS;
module.exports = model;
