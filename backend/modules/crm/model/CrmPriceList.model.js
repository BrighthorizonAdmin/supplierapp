const mongoose = require('mongoose');

/**
 * CRM price list master. A price list gives a special price per product, or a % discount
 * on the list price for every other product. Own collection ("crmpricelists").
 */
const crmPriceListSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Price list name is required'], trim: true, maxlength: 120 },
    currency: { type: String, trim: true, default: 'INR' },
    discount: { type: Number, min: 0, max: 100, default: 0 }, // % off the list price when no special price
    items: [{
      product: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmProduct', required: true },
      price: { type: Number, min: 0, default: 0 },
    }],
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CrmPriceList', crmPriceListSchema);
