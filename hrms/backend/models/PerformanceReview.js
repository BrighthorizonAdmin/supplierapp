const mongoose = require('mongoose');

/** One review per employee per cycle (for example "Q3 2026"): the employee's self-assessment and the manager's review. */
const schema = new mongoose.Schema(
  {
    reviewId: { type: String, required: true, unique: true }, // R101
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    cycle: { type: String, required: true, trim: true, maxlength: 20 },
    status: { type: String, enum: ['Self-assessment', 'Manager review', 'Completed'], default: 'Self-assessment', index: true },
    selfRating: { type: Number, min: 0, max: 5, default: 0 },
    selfText: { type: String, trim: true, maxlength: 3000, default: '' },
    managerRating: { type: Number, min: 0, max: 5, default: 0 },
    managerText: { type: String, trim: true, maxlength: 3000, default: '' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    reviewedAt: Date,
    reviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }, // expected reviewer (nearest approver), set when the cycle starts
    history: [{ _id: false, at: { type: Date, default: Date.now }, by: String, action: String }],
  },
  { timestamps: true, collection: 'performance_reviews' }
);
schema.index({ employee: 1, cycle: 1 }, { unique: true });

module.exports = mongoose.model('PerformanceReview', schema);
