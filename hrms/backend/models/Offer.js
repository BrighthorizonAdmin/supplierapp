const mongoose = require('mongoose');

/** An offer to a candidate. Confidential: only HR and Admin can read it. One open offer per candidate. */
const schema = new mongoose.Schema(
  {
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'Candidate', required: true },
    ctc: { type: Number, required: true, min: 1 }, // annual; for part-time and interns the monthly pay or stipend × 12 (payroll)
    // the kind of offer and its terms (decided 26 Dec 2026): part-time = monthly pay and hours a week; intern = 3 or 6 months,
    // monthly stipend and an optional monthly pay after confirmation
    type: { type: String, enum: ['Full-time', 'Part-time', 'Intern'], default: 'Full-time' },
    monthlyPay: Number, hoursPerWeek: Number, months: Number, endDate: String, stipend: Number, confirmedPay: Number,
    joiningDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    status: { type: String, enum: ['Sent', 'Accepted', 'Declined'], default: 'Sent' },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: String,
    decidedAt: Date,
    decidedVia: { type: String, enum: ['HR', 'Candidate link'] },
    // candidate accept link: only the SHA-256 of the token is stored; the link works until it expires or the offer is decided
    link: { hash: { type: String, index: true }, expiresAt: Date, createdAt: Date, openedAt: Date },
    // HR-105 (decided 17 Dec 2026): earlier terms when HR revises an open offer (a new accept link replaces the old one)
    revisions: [{ _id: false, at: Date, by: String, ctc: Number, joiningDate: String, reason: String, terms: String }],
  },
  { timestamps: true, collection: 'offers' }
);
schema.index({ candidate: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['Sent', 'Accepted'] } } });
schema.index({ candidate: 1, createdAt: -1 });

module.exports = mongoose.model('Offer', schema);
