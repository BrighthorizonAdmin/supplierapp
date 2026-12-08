const mongoose = require('mongoose');
const { LIMITS } = require('../config/claims');

/**
 * An expense claim. Workflow: Manager approval → Finance approval (HR/Admin) → Approved → Paid (with salary).
 * Someone without a reporting manager goes straight to Finance approval. Claims are never deleted:
 * withdrawing or rejecting only changes the status, and every step is in `history`.
 */
const STATUSES = ['Manager approval', 'Finance approval', 'Approved', 'Paid', 'Rejected', 'Withdrawn'];
const decision = { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, role: String, at: Date, outcome: { type: String, enum: ['Approved', 'Rejected'] }, comment: { type: String, maxlength: 500 } };
const schema = new mongoose.Schema(
  {
    claimId: { type: String, required: true, unique: true }, // EXP-101
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    category: { type: String, enum: Object.keys(LIMITS), required: true },
    expenseDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    amount: { type: Number, required: true, min: 1 },
    description: { type: String, required: true, trim: true, maxlength: 300 },
    receipt: { storageName: String, originalName: String, mimeType: String, size: Number, sha256: String },
    status: { type: String, enum: STATUSES, required: true, index: true },
    managerDecision: decision,
    financeDecision: decision,
    rejectReason: { type: String, maxlength: 500 },
    payment: { method: String, payrollMonth: String, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date },
    history: [{ _id: false, at: { type: Date, default: Date.now }, by: String, action: String }],
  },
  { timestamps: true, collection: 'reimbursements' }
);
schema.index({ status: 1, createdAt: -1 });
// the same bill cannot be claimed twice while a claim for it is open or done
schema.index({ employee: 1, 'receipt.sha256': 1 }, { unique: true, partialFilterExpression: { status: { $in: ['Manager approval', 'Finance approval', 'Approved', 'Paid'] } } });

module.exports = mongoose.model('Reimbursement', schema);
module.exports.STATUSES = STATUSES;
