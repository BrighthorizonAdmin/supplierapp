const mongoose = require('mongoose');

/**
 * HR-084: one income-tax year (financial year / "tax year" under the Income-tax Act, 2025): the tax rules used for the
 * calculation and the declaration window. Rules are DATA, edited by Admin and kept as versions; they stay "Draft" until Admin
 * records that the company's CA / payroll consultant confirmed them. Draft rules are never used for anyone's tax figure.
 */
const histSchema = new mongoose.Schema({ version: Number, rules: mongoose.Schema.Types.Mixed, status: String, note: String, by: String, at: Date }, { _id: false });
const winHistSchema = new mongoose.Schema({ open: Boolean, opensOn: String, closesOn: String, proofOpensOn: String, proofClosesOn: String, by: String, at: Date }, { _id: false });

const schema = new mongoose.Schema(
  {
    fy: { type: String, required: true, unique: true, match: /^\d{4}-\d{2}$/ }, // 2026-27
    act: { type: String, enum: ['1961', '2025'], required: true }, // Income-tax Act 1961 (up to FY 2025-26) or 2025 (from 1 April 2026)
    rules: { type: mongoose.Schema.Types.Mixed, required: true },
    version: { type: Number, default: 1 },
    status: { type: String, enum: ['Draft', 'Verified'], default: 'Draft' },
    source: String, // where the draft figures came from
    verified: { by: String, confirmedBy: String, at: Date, note: String, version: Number }, // by: the Admin; confirmedBy: the CA / consultant named
    history: [histSchema],
    window: { open: { type: Boolean, default: false }, opensOn: String, closesOn: String, proofOpensOn: String, proofClosesOn: String, by: String, at: Date },
    windowHistory: [winHistSchema],
    // HR-085: payroll suggests each month's TDS from the projection only when Admin switches it on (and the rules are Verified)
    payrollTds: { enabled: { type: Boolean, default: false }, by: String, at: Date, note: String },
    payrollTdsHistory: [{ _id: false, enabled: Boolean, by: String, at: Date, note: String }],
  },
  { timestamps: true, collection: 'tax_years' }
);

module.exports = mongoose.model('TaxYear', schema);
