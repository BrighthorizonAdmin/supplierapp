const mongoose = require('mongoose');

/** Someone confirming they have read a version of a policy. One row per policy, version and employee. */
const schema = new mongoose.Schema(
  {
    policy: { type: mongoose.Schema.Types.ObjectId, ref: 'PolicyDocument', required: true },
    version: { type: Number, required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    at: { type: Date, default: Date.now },
  },
  { collection: 'policy_acknowledgements', versionKey: false }
);
schema.index({ policy: 1, version: 1, employee: 1 }, { unique: true });
module.exports = mongoose.model('PolicyAck', schema);
