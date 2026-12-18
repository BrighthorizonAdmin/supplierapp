const mongoose = require('mongoose');

/** Who did what, when. Sensitive values are never written here, only which fields changed. */
const auditSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    actorName: String,
    actorRole: String,
    area: { type: String, required: true }, // People, Documents, Exit, Data, Leave, Payroll
    action: { type: String, required: true, maxlength: 600 },
    target: { type: String, index: true }, // employee ID, document ID, exit ID
    fields: [String],
    ip: String,
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'audit_logs' }
);
auditSchema.index({ createdAt: -1 });

// HR-133: append-only. Entries are only ever created; any update, replace or delete through the model is refused.
// (Direct database access is controlled by the MongoDB user's permissions, outside the app.)
const refuse = function () { throw Object.assign(new Error('Audit log entries cannot be changed or removed.'), { status: 403 }); };
auditSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete'], { document: false, query: true }, refuse);
auditSchema.pre('deleteOne', { document: true, query: false }, refuse);
auditSchema.pre('save', function () { if (!this.isNew) refuse(); });

const AuditLog = mongoose.model('AuditLog', auditSchema);
AuditLog.bulkWrite = async () => refuse();
module.exports = AuditLog;
