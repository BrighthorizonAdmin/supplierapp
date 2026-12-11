const mongoose = require('mongoose');

/** One event in an asset's life. Rows are only ever added, never changed or removed. */
const schema = new mongoose.Schema(
  {
    asset: { type: mongoose.Schema.Types.ObjectId, ref: 'Asset', required: true, index: true },
    tag: String,
    action: { type: String, enum: ['Added', 'Edited', 'Assigned', 'Returned', 'Condition', 'Repaired', 'Retired'], required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    employeeName: String,
    condition: String,
    date: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    note: { type: String, maxlength: 300 },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: String,
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'asset_history' }
);

module.exports = mongoose.model('AssetHistory', schema);
