const mongoose = require('mongoose');

/**
 * HR-084: an employee's tax regime choice and investment declarations for one financial year, with the proofs they uploaded.
 * Every save keeps the previous version in `history`; proofs keep their review (who, when, why).
 */
const fileSchema = new mongoose.Schema({ storageName: String, originalName: String, mimeType: String, size: Number, sha256: String }, { _id: false });
const proofSchema = new mongoose.Schema({
  status: { type: String, enum: ['Submitted', 'Verified', 'Rejected'], default: 'Submitted' },
  file: fileSchema, uploadedAt: Date,
  review: { by: String, byId: mongoose.Schema.Types.ObjectId, at: Date, note: String },
  previous: [{ _id: false, status: String, file: fileSchema, uploadedAt: Date, review: { by: String, at: Date, note: String } }],
}, { _id: false });

const schema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    fy: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    regime: { type: String, enum: ['old', 'new'] },
    declarations: { type: mongoose.Schema.Types.Mixed, default: {} }, // { s80c: 150000, rent: 180000, metro: true, landlordName, landlordPan, ... }
    proofs: { type: Map, of: proofSchema, default: {} },
    submittedAt: Date,
    history: [{ _id: false, regime: String, declarations: mongoose.Schema.Types.Mixed, by: String, at: Date }],
    // HR-085: Form 16 for this year. Part B / Form 130 statement: figures frozen when HR issues it (re-issue keeps the old one);
    // Part A: the TRACES file HR uploads.
    form16: {
      issuedAt: Date, issuedBy: String, rulesVersion: Number, statement: mongoose.Schema.Types.Mixed,
      partA: fileSchema, partAAt: Date, partABy: String,
      previous: [{ _id: false, issuedAt: Date, issuedBy: String, rulesVersion: Number, statement: mongoose.Schema.Types.Mixed, partA: fileSchema, replacedAt: Date }],
    },
  },
  { timestamps: true, collection: 'tax_declarations' }
);
schema.index({ employee: 1, fy: 1 }, { unique: true });

module.exports = mongoose.model('TaxDeclaration', schema);
