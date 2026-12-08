const mongoose = require('mongoose');

/**
 * Payroll calculation rules (one document). Changed by Admin only. Statutory items carry a `verified` flag that stays false
 * until someone responsible has checked them against current law; payroll screens show "needs statutory verification" until then.
 */
const slab = new mongoose.Schema({ upTo: { type: Number, default: null }, amount: { type: Number, required: true, min: 0 } }, { _id: false });
const schema = new mongoose.Schema(
  {
    _id: { type: String, default: 'payroll' },
    // company salary structure (policy, not law): share of monthly gross
    structure: { basicPct: { type: Number, default: 40, min: 10, max: 100 }, hraPct: { type: Number, default: 20, min: 0, max: 60 }, conveyance: { type: Number, default: 1600, min: 0 } },
    // Employees' Provident Fund, employee share
    pf: { enabled: { type: Boolean, default: true }, ratePct: { type: Number, default: 12, min: 0, max: 20 }, wageCeiling: { type: Number, default: 15000, min: 0 }, verified: { type: Boolean, default: false } },
    // Professional tax: monthly slabs per state (gross earnings up to `upTo` → amount; null = above the last limit)
    pt: { slabs: { type: Map, of: [slab], default: undefined }, verified: { type: Boolean, default: false } },
    // Loss of pay: per-day rate = monthly gross ÷ days in the month
    lopBasis: { type: String, enum: ['Days in month'], default: 'Days in month' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedByName: String,
  },
  { timestamps: true, collection: 'payroll_settings' }
);

module.exports = mongoose.model('PayrollSettings', schema);
