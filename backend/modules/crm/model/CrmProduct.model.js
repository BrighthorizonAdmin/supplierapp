const mongoose = require('mongoose');

/**
 * CRM product master (used on CRM quotation lines). Own collection ("crmproducts"),
 * separate from the supplier app's products.
 */
const crmProductSchema = new mongoose.Schema(
  {
    code: { type: String, trim: true, default: '' },
    name: { type: String, required: [true, 'Product name is required'], trim: true, maxlength: 200 },
    description: { type: String, trim: true, default: '' },
    category: { type: String, trim: true, default: '' },
    uom: { type: String, trim: true, default: 'Unit(s)' },
    price: { type: Number, min: 0, default: 0 }, // list price, excluding GST
    gst: { type: Number, min: 0, max: 100, default: 18 },
    hsn: { type: String, trim: true, default: '' },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CrmProduct', crmProductSchema);
