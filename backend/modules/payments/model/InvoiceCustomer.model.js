const mongoose = require('mongoose');

// Customers invoiced directly in Sales Invoice who are not dealers. Added with the
// "Add Party" button, or saved the first time a typed name is invoiced; then offered
// in the "Bill To" list. ownerName / phone / gstNumber are named as on Dealer.
const invoiceCustomerSchema = new mongoose.Schema({
  name:    { type: String, required: true, trim: true, maxlength: 200 },
  nameKey: { type: String, required: true, unique: true }, // same name in any case/spacing = same customer
  ownerName: { type: String, trim: true, default: '', maxlength: 100 },
  phone:     { type: String, trim: true, default: '', match: [/^([6-9]\d{9})?$/, 'Enter a valid 10-digit mobile number'] },
  gstNumber: {
    type: String, trim: true, uppercase: true, default: '',
    match: [/^([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])?$/, 'Enter a valid 15-character GSTIN'],
  },
  address: {
    street:  { type: String, trim: true, default: '' },
    city:    { type: String, trim: true, default: '' },
    state:   { type: String, trim: true, default: '' },
    pincode: { type: String, trim: true, default: '' },
  },
}, { timestamps: true, versionKey: false });

module.exports = mongoose.model('InvoiceCustomer', invoiceCustomerSchema);
