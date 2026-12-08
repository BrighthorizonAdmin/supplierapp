const mongoose = require('mongoose');

/** Company-wide security and data settings (one document). */
const schema = new mongoose.Schema(
  {
    _id: { type: String, default: 'security' },
    // Two-step verification at sign-in (email code). Can be turned on only after a successful test of email delivery and code check.
    mfa: { enabled: { type: Boolean, default: false }, testPassedAt: Date, testedBy: String, enabledAt: Date, enabledBy: String },
    retentionYears: { type: Number, default: 7, min: 3, max: 10 },       // exited employees' personal details are kept this long
    overtimeMinutes: { type: Number, default: 30, min: 0, max: 240 },
    attendanceLockDate: { type: String, default: '' }, // YYYY-MM-DD: attendance up to this month is locked for payroll once the date has passed     // work after the shift end counts as overtime after this
    sessionIdleMinutes: { type: Number, default: 30, min: 5, max: 480 },  // sign out after inactivity (Users & Access)
    lastBackupAt: Date, lastBackupBy: String,
    moduleOff: { type: [String], default: [] }, // 'claims:MANAGER' = Reimbursements switched off for managers (Users & access)
    updatedBy: String,
  },
  { timestamps: true, collection: 'security_settings' }
);

module.exports = mongoose.model('SecuritySettings', schema);
