const mongoose = require('mongoose');

/**
 * CRM quotation template: terms and conditions, validity and default lines put on a new quotation.
 * Own collection ("crmquotetemplates").
 */
const crmQuoteTemplateSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Template name is required'], trim: true, maxlength: 120 },
    validityDays: { type: Number, min: 0, default: 30 },
    terms: { type: String, default: '' },
    lines: [{
      kind: { type: String, enum: ['product', 'section', 'note'], default: 'product' },
      product: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmProduct' },
      description: { type: String, default: '' },
      qty: { type: Number, default: 1 },
    }],
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CrmQuoteTemplate', crmQuoteTemplateSchema);
