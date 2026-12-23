const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');

const lineItemSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  productName: { type: String, required: true },
  productCode: { type: String },
  description: { type: String },
  hsnCode: { type: String },
  quantity: { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, required: true, min: 0 },
  unit: { type: String, default: 'PCS' },
  discountType: { type: String, enum: ['%', '₹'], default: '%' },
  discountValue: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },   // kept for backward compat (% value)
  taxRate: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  lineTotal: { type: Number, default: 0 },
  serialNumbers: [{ type: String, trim: true }],
  productSource: { type: String, enum: ['supplier', 'own'], default: 'supplier' },
}, { _id: false });

const bankDetailsSchema = new mongoose.Schema({
  label: { type: String },
  accountNumber: { type: String },
  ifscCode: { type: String },
  bankBranchName: { type: String },
  holderName: { type: String },
  upiId: { type: String },
  openingBalance: { type: Number, default: 0 },
}, { _id: false });

const shippingAddressSchema = new mongoose.Schema({
  label: { type: String },
  street: { type: String },
  city: { type: String },
  state: { type: String },
  pincode: { type: String },
}, { _id: false });

const invoiceSchema = new mongoose.Schema({
  invoiceId: {
    type: String,
    unique: true,
    default: () => `INV-${uuidv4().split('-')[0].toUpperCase()}`,
  },
  invoiceNumber: { type: String, unique: true, trim: true },

  invoiceType: {
    type: String,
    // b2b: supplier -> dealer. retail: dealer -> customer. b2c: supplier -> customer (Buvvas Ecommerce).
    enum: ['b2b', 'retail', 'b2c'],
    default: 'b2b',
  },

  dbeInvoiceId: {
    type: String,
    default: null,
  },

  // Set when this retail invoice originated from a dealer quote (D-BE "Convert to Invoice")
  quoteNumber: { type: String, default: '' },

  // Invoice numbering settings
  invoicePrefix: { type: String },
  invoiceSequence: { type: Number },

  // Party (Dealer)
  dealerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dealer' },
  partyName: { type: String, required: false },
  partyAddress: { type: String },
  partyGST: { type: String },
  partyPhone: { type: String },

  // Shipping address
  shippingAddress: { type: shippingAddressSchema },

  // Optional link to order
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },

  // Billing from (your company)
  billedFrom: {
    name: { type: String },
    address: { type: String },
    gstin: { type: String },
    phone: { type: String },
  },

  lineItems: [lineItemSchema],
  subtotal: { type: Number, default: 0 },
  discountAmt: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  totalAmount: { type: Number, default: 0 },
  amountPaid: { type: Number, default: 0 },
  balance: { type: Number, default: 0 },

  // Later payments received against this invoice ("Receive Payment" on a Sales
  // Invoice that is not linked to an order). Each one is already counted in
  // amountPaid; a reversed one is taken back out and kept for the record.
  receipts: {
    type: [{
      amount:         { type: Number, required: true, min: 0.01 },
      method:         { type: String, trim: true, default: 'Cash' },
      date:           { type: Date, default: Date.now },
      reference:      { type: String, trim: true, default: '' },
      note:           { type: String, trim: true, default: '' },
      receivedBy:     { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      receivedByName: { type: String, trim: true, default: '' },
      createdAt:      { type: Date, default: Date.now },
      reversedAt:     { type: Date, default: null },
      reversedByName: { type: String, trim: true, default: '' },
      reverseReason:  { type: String, trim: true, default: '' },
    }],
    default: [],
  },

  // Additional charges — additionalCharges is the pre-tax TOTAL (added on top of
  // subtotal); chargeLines itemises it when known (dealer-app retail invoices:
  // installation, delivery …), each with its own GST, which is already included
  // in taxAmount.
  additionalCharges: { type: Number, default: 0 },
  additionalLabel: { type: String, default: 'Additional Charges' },
  chargeLines: {
    type: [{
      label:     { type: String, trim: true, default: '' },
      amount:    { type: Number, default: 0 },
      taxRate:   { type: Number, default: 0 },
      taxAmount: { type: Number, default: 0 },
      _id: false,
    }],
    default: [],
  },

  // Round off
  roundOff: { type: Boolean, default: false },
  roundOffAmt: { type: Number, default: 0 },

  // Payment
  paymentMode: { type: String, default: 'Cash' },
  paymentReceivedIn: { type: String },   // bank account number used

  // Bank details attached to this invoice
  bankDetails: { type: bankDetailsSchema },

  invoiceDate: { type: Date, default: Date.now },
  dueDate: { type: Date },
  paymentTerms: { type: String },

  warrantyPeriod: { type: String, default: '' },

  salesmanName: { type: String, trim: true, default: '' },
  notes: { type: String, trim: true },
  termsAndConditions: { type: String },

  status: {
    type: String,
    enum: ['draft', 'issued', 'partial', 'paid', 'overdue', 'cancelled'],
    default: 'draft',
  },
  issuedAt: { type: Date },
  cancelledAt: { type: Date },
  // Set once a cancelled invoice's stock and serials have gone back (see applyCancelStock)
  cancelStockReturnedAt: { type: Date, default: null },

  // Set when this invoice itself took the stock (an invoice made directly in
  // Sales Invoice, not from an order). Order invoices leave it to the order.
  stockDeductedAt: { type: Date, default: null },
}, {
  timestamps: true,
  versionKey: false,
});

// Auto invoice number: INV-YYYY-MM-0001 (continuous sequence, never resets — no reuse on delete)
invoiceSchema.pre('save', async function () {
  if (this.invoiceNumber) return;
  // If prefix+sequence set, compose number from them (manual override — unchanged)
  if (this.invoicePrefix && this.invoiceSequence) {
    this.invoiceNumber = `${this.invoicePrefix}-${this.invoiceSequence}`;
    return;
  }
  const { reserveSeq, formatCode } = require('../../../utils/numberSequence');
  const seq = await reserveSeq('supplier-invoice', { reuse: false });
  this.invoiceNumber = formatCode('INV', seq);
});

// Keep balance in sync — nothing is owed on a cancelled invoice
invoiceSchema.pre('save', async function () {
  this.balance = this.status === 'cancelled' ? 0 : Math.max(0, this.totalAmount - this.amountPaid);
});

invoiceSchema.index({ dealerId: 1 });
invoiceSchema.index({ status: 1 });
invoiceSchema.index({ invoiceDate: -1 });

module.exports = mongoose.model('Invoice', invoiceSchema);