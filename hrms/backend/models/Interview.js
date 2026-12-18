const mongoose = require('mongoose');
const { MODES } = require('../config/recruitment');

/** An interview round. Feedback (rating, recommendation, notes) is given once by the interviewer, or by HR/Admin. */
const schema = new mongoose.Schema(
  {
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'Candidate', required: true, index: true },
    round: { type: Number, required: true, min: 1 },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    time: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    interviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    interviewerName: String,
    mode: { type: String, enum: MODES, required: true },
    rating: { type: Number, min: 1, max: 5 },
    recommendation: { type: String, enum: ['next', 'hold', 'reject'] },
    feedback: { type: String, maxlength: 2000 },
    feedbackBy: String,
    feedbackAt: Date,
    scheduledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // HR-103: a round can be rescheduled or cancelled before its feedback; the calendar invite keeps one UID and counts versions
    status: { type: String, enum: ['Scheduled', 'Cancelled'], default: 'Scheduled' },
    uid: String, seq: { type: Number, default: 0 },
    changes: [{ _id: false, at: Date, by: String, from: { date: String, time: String, interviewerName: String, mode: String }, reason: String }],
    cancelledAt: Date, cancelledBy: String, cancelReason: String,
  },
  { timestamps: true, collection: 'interviews' }
);
schema.index({ candidate: 1, round: 1 }, { unique: true });

module.exports = mongoose.model('Interview', schema);
