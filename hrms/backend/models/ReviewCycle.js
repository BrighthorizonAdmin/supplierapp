const mongoose = require('mongoose');
/** A performance review cycle (e.g. "Q4 2026"). The newest one is the current cycle. */
const schema = new mongoose.Schema(
  { name: { type: String, required: true, unique: true, trim: true, maxlength: 20 }, people: Number, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String },
  { timestamps: true, collection: 'review_cycles' }
);
module.exports = mongoose.model('ReviewCycle', schema);
