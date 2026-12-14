const mongoose = require('mongoose');

/**
 * CRM reminders already sent (one row per activity + kind), so a follow-up reminder is never sent twice.
 * key examples: "soon:<activityId>", "late:<activityId>". Own collection ("crmreminders").
 */
const crmReminderSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    at: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

module.exports = mongoose.model('CrmReminder', crmReminderSchema);
