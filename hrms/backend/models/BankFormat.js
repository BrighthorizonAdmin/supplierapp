const mongoose = require('mongoose');

/**
 * HR-077: one document per bank format: the company's details for it, whether the bank has accepted a test upload, and, for a
 * format Admin entered from the bank's document, its columns. Built-in layouts live in services/bankFormats.js.
 */
const schema = new mongoose.Schema(
  {
    _id: String, // built-in key, or custom-<n>
    custom: { type: Boolean, default: false }, active: { type: Boolean, default: true },
    version: { type: Number, default: 1 }, template: { type: mongoose.Schema.Types.Mixed }, // custom only, checked by bankFormats.readCustom
    debitAccount: String, // encrypted
    debitIfsc: String, corporateId: String, contactEmail: String, contactMobile: String,
    validated: { at: Date, by: String, note: { type: String, maxlength: 300 }, version: Number },
    updatedBy: String,
  },
  { timestamps: true, collection: 'bank_formats' }
);
module.exports = mongoose.model('BankFormat', schema);
