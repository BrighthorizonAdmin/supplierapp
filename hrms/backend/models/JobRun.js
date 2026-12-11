const mongoose = require('mongoose');

/** Execution log of scheduled jobs: one row per attempt. Kept 180 days. */
const schema = new mongoose.Schema(
  {
    job: { type: String, required: true, index: true },
    trigger: { type: String, enum: ['Schedule', 'Retry', 'Manual'], default: 'Schedule' },
    attempt: { type: Number, default: 1 },
    startedAt: { type: Date, default: Date.now },
    finishedAt: Date,
    status: { type: String, enum: ['Running', 'Succeeded', 'Failed'], default: 'Running' },
    result: String,
    error: String,
    by: String,
  },
  { collection: 'job_runs' }
);
schema.index({ startedAt: 1 }, { expireAfterSeconds: 180 * 86400 });

module.exports = mongoose.model('JobRun', schema);
