const mongoose = require('mongoose');

/**
 * HR-060: every credit and debit of an employee's leave, so a balance can be explained line by line.
 * Append-only: a change (leave cancelled, quota changed) is a new line for the difference, never an edit.
 * `key` names what the line is about (a credit period, a carry-forward, one leave request); `seq` numbers the lines of one key,
 * and the unique index makes posting the same change twice impossible.
 */
const schema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    year: { type: Number, required: true },
    type: { type: String, required: true, maxlength: 60 },
    kind: { type: String, enum: ['Credit', 'Carried forward', 'Opening usage', 'Leave taken', 'Expired', 'Year-end'], required: true },
    key: { type: String, required: true },
    seq: { type: Number, required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // the day it counts for
    days: { type: Number, required: true }, // + credit, − debit
    text: { type: String, maxlength: 200 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'leave_ledger' }
);
schema.index({ employee: 1, key: 1, seq: 1 }, { unique: true });
schema.index({ employee: 1, year: 1, type: 1, date: 1 });

const refuse = function () { throw Object.assign(new Error('Leave ledger lines cannot be changed or removed.'), { status: 403 }); };
schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete'], { document: false, query: true }, refuse);
schema.pre('deleteOne', { document: true, query: false }, refuse);
schema.pre('save', function () { if (!this.isNew) refuse(); });

module.exports = mongoose.model('LeaveLedger', schema);
