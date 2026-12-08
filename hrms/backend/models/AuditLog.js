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

module.exports = mongoose.model('AuditLog', auditSchema);
