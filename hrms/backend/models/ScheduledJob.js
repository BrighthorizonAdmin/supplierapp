const mongoose = require('mongoose');

/**
 * One row per scheduled job (services/jobs.js). The next run time lives here, so a restart neither loses nor repeats a run;
 * lockedUntil is the claim that stops two servers (or two ticks) running the same job at once.
 */
const schema = new mongoose.Schema(
  {
    _id: { type: String }, // job name
    enabled: { type: Boolean, default: true },
    time: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ }, // daily run time, server local time
    params: { type: mongoose.Schema.Types.Mixed, default: {} },
    nextRunAt: { type: Date, index: true },
    lockedUntil: Date,
    attempts: { type: Number, default: 0 }, // failed attempts of the current run
    lastRunAt: Date, lastStatus: String, lastResult: String, lastError: String,
    updatedByName: String,
  },
  { timestamps: true, collection: 'scheduled_jobs' }
);

module.exports = mongoose.model('ScheduledJob', schema);
