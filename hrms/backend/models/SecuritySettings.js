const mongoose = require('mongoose');

/** Company-wide security and data settings (one document). */
const schema = new mongoose.Schema(
  {
    _id: { type: String, default: 'security' },
    // Two-step verification at sign-in (email code). Can be turned on only after a successful test of email delivery and code check.
    mfa: { enabled: { type: Boolean, default: false }, roles: { type: [{ type: String, enum: ['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'] }], default: [] }, // HR-129: empty = every role
       testPassedAt: Date, testedBy: String, enabledAt: Date, enabledBy: String },
    retentionYears: { type: Number, default: 7, min: 3, max: 10 },       // exited employees' personal details are kept this long
    overtimeMinutes: { type: Number, default: 30, min: 0, max: 240 },
    requireLocation: { type: Boolean, default: true }, // HRM-008: check-in and check-out are refused without the device's location
    attendanceLockDate: { type: String, default: '' }, // YYYY-MM-DD: attendance up to this month is locked for payroll once the date has passed     // work after the shift end counts as overtime after this
    // HR-051: the monthly payroll cut-off day, as a history (a new day counts from `from`, the first month whose cut-off had not passed)
    attendanceCutoffDays: [{ _id: false, from: { type: String, match: /^\d{4}-\d{2}$/ }, day: { type: Number, min: 1, max: 31 }, by: String, at: Date }],
    // HR-051: one month's cut-off moved later than the day gives (never earlier)
    attendanceCutoffMonths: [{ _id: false, month: { type: String, match: /^\d{4}-\d{2}$/ }, date: String, by: String, at: Date }],
    sessionIdleMinutes: { type: Number, default: 30, min: 5, max: 480 },  // sign out after inactivity (Users & Access)
    lastBackupAt: Date, lastBackupBy: String,
    moduleOff: { type: [String], default: [] }, // 'claims:MANAGER' = Reimbursements switched off for managers (Users & access)
    updatedBy: String,
  },
  { timestamps: true, collection: 'security_settings' }
);

module.exports = mongoose.model('SecuritySettings', schema);
