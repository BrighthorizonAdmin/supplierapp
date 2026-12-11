const mongoose = require('mongoose');
/** A report emailed as CSV on a schedule. Sent only when NOTIFY_EMAIL_ENABLED=true and SMTP is set; each run is recorded. */
const schema = new mongoose.Schema(
  {
    scheduleId: { type: String, required: true, unique: true }, // RS101
    report: { type: String, required: true },
    frequency: { type: String, enum: ['Daily, 9 AM', 'Weekly, Monday 9 AM', 'Monthly, 1st'], required: true },
    recipients: { type: String, required: true, maxlength: 500 }, // HR team | Admin team | All managers | emails of active logins, comma-separated
    active: { type: Boolean, default: true },
    nextRunAt: { type: Date, required: true, index: true },
    lastRunAt: Date, lastResult: String,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, createdByName: String,
  },
  { timestamps: true, collection: 'report_schedules' }
);
module.exports = mongoose.model('ReportSchedule', schema);
