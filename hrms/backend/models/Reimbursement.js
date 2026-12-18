const mongoose = require('mongoose');
const { LIMITS } = require('../config/claims');

/**
 * An expense claim. Workflow: Manager approval → Finance approval (HR/Admin) → Approved → Paid (with salary).
 * Someone without a reporting manager goes straight to Finance approval. Claims are never deleted:
 * withdrawing or rejecting only changes the status, and every step is in `history`.
 */
// HR-089 (decided 16 Dec 2026): 'Added to salary' until that month's payroll is marked paid (or the F&F is paid); then 'Paid'
const STATUSES = ['Manager approval', 'Finance approval', 'Approved', 'Added to salary', 'Paid', 'Rejected', 'Withdrawn'];
const LIVE = ['Manager approval', 'Finance approval', 'Approved', 'Added to salary', 'Paid'];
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
    payment: { method: String, payrollMonth: String, exitId: String, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date, paidAt: Date },
    history: [{ _id: false, at: { type: Date, default: Date.now }, by: String, action: String }],
  },
  { timestamps: true, collection: 'reimbursements' }
);
schema.index({ status: 1, createdAt: -1 });
// the same bill cannot be claimed twice while a claim for it is open or done
// HR-089: named apart from the older index (Manager approval … Paid, without 'Added to salary'), so both can exist while it is replaced
const BILL_INDEX = 'bill_once_live', OLD_BILL_INDEX = 'employee_1_receipt.sha256_1';
schema.index({ employee: 1, 'receipt.sha256': 1 }, { name: BILL_INDEX, unique: true, partialFilterExpression: { status: { $in: LIVE } } });

module.exports = mongoose.model('Reimbursement', schema);
module.exports.STATUSES = STATUSES;
module.exports.LIVE = LIVE;
// HR-089: the duplicate-bill index also covers 'Added to salary'. The new index is built first; the older one is dropped only
// once the new one exists, so a bill is never unprotected. If the new index cannot be built (claims already sharing a bill),
// the older index stays, the error is logged and the next call tries again. Claims themselves are never changed here.
let billIndexReady = false;
module.exports.BILL_INDEX = BILL_INDEX;
module.exports.ensureBillIndex = async function ensureBillIndex() {
  if (billIndexReady) return true;
  const M = module.exports, has = async n => (await M.collection.indexes().catch(() => [])).some(x => x.name === n);
  if (!(await has(BILL_INDEX))) {
    try { await M.collection.createIndex({ employee: 1, 'receipt.sha256': 1 }, { name: BILL_INDEX, unique: true, partialFilterExpression: { status: { $in: LIVE } } }); }
    catch (e) { console.error(`[claims] duplicate-bill index ${BILL_INDEX} not built (older index kept): ${e.message}`); return false; }
  }
  if (await has(OLD_BILL_INDEX)) await M.collection.dropIndex(OLD_BILL_INDEX).catch(e => console.error(`[claims] could not drop ${OLD_BILL_INDEX}: ${e.message}`));
  billIndexReady = true;
  return true;
};
