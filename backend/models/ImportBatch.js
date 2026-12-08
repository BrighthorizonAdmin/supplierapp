const mongoose = require('mongoose');

/** A checked CSV waiting for confirmation. Single use; removed automatically after an hour. */
const batchSchema = new mongoose.Schema(
  {
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    fileName: String,
    rows: [{ _id: false, row: Number, data: mongoose.Schema.Types.Mixed, problems: [String] }],
    status: { type: String, enum: ['Previewed', 'Committed'], default: 'Previewed' },
    result: mongoose.Schema.Types.Mixed,
    expiresAt: { type: Date, default: () => new Date(Date.now() + 60 * 60 * 1000), index: { expires: 0 } },
  },
  { timestamps: true, collection: 'import_batches' }
);

module.exports = mongoose.model('ImportBatch', batchSchema);
