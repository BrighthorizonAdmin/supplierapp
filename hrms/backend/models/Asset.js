const mongoose = require('mongoose');

const TYPES = ['Laptop', 'Mobile phone', 'Monitor', 'POS demo unit', 'Printer demo unit', 'ID card', 'Other'];
const CONDITIONS = ['Good', 'Fair', 'Needs repair', 'Damaged'];
const STATUSES = ['In stock', 'Assigned', 'Under repair', 'Retired'];
/** A piece of company equipment. Never deleted: retired assets stay with their history (AssetHistory). */
const schema = new mongoose.Schema(
  {
    tag: { type: String, required: true, unique: true, trim: true, uppercase: true, maxlength: 30, match: /^[A-Z0-9][A-Z0-9-]{1,29}$/ },
    type: { type: String, enum: TYPES, required: true },
    model: { type: String, required: true, trim: true, maxlength: 120 },
    serial: { type: String, required: true, trim: true, maxlength: 60 },
    serialKey: { type: String, required: true, unique: true }, // upper-case serial: the same device cannot be added twice
    condition: { type: String, enum: CONDITIONS, default: 'Good' },
    status: { type: String, enum: STATUSES, default: 'In stock', index: true },
    holder: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
    since: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    value: { type: Number, min: 0, default: 0 }, // replacement value (₹): deducted in the full and final settlement if not returned
    // HR-087: not returned and recovered through the leaver's settlement (the asset is then retired)
    recoveredInFnf: { exitId: String, employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }, amount: Number, note: String, by: String, at: Date },
    warrantyUntil: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'assets' }
);
schema.pre('validate', function key(next) { this.serialKey = String(this.serial || '').trim().toUpperCase(); next(); });

module.exports = mongoose.model('Asset', schema);
Object.assign(module.exports, { TYPES, CONDITIONS, STATUSES });
