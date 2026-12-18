const mongoose = require('mongoose');
const { STAGES, SOURCES } = require('../config/recruitment');

/** A candidate for one opening. Never deleted: rejected candidates stay with their history. */
const schema = new mongoose.Schema(
  {
    candId: { type: String, required: true, unique: true }, // C101
    job: { type: mongoose.Schema.Types.ObjectId, ref: 'RecruitmentJob', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    phoneKey: String, // last 10 digits, for the duplicate check
    email: { type: String, trim: true, lowercase: true, maxlength: 254, default: '' },
    source: { type: String, enum: SOURCES, required: true },
    experience: { type: Number, min: 0, max: 60, default: 0 },
    expectedCtc: { type: Number, min: 0, default: 0 },
    stage: { type: String, enum: STAGES, default: 'Applied', index: true },
    appliedOn: { type: String, required: true },
    resume: { storageName: String, originalName: String, mimeType: String, size: Number, sha256: String },
    rejectReason: String,
    readyForOffer: { type: Boolean, default: false }, readyAt: Date, readyBy: String, // HR-103: an interviewer said 'move forward'
    hiredOn: String,
    // HR-099: a stage change carries from / to, so every change of stage can be listed on its own
    history: [{ _id: false, at: { type: Date, default: Date.now }, by: String, action: String, from: String, to: String }],
    // HR-099 (decided 17 Dec 2026): notes by HR / Admin, read by the opening's hiring manager too. Never deleted: the author
    // can correct one (earlier wording kept) or withdraw it (kept, marked withdrawn).
    notes: [{ _id: false, noteId: String, text: String, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date,
      versions: [{ _id: false, text: String, at: Date }], editedAt: Date, withdrawnAt: Date, withdrawReason: String }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'candidates' }
);
// the same person cannot be in process twice for one opening
schema.index({ job: 1, phoneKey: 1 }, { unique: true, partialFilterExpression: { stage: { $in: ['Applied', 'Screening', 'Interview', 'Offer', 'Hired'] } } });

module.exports = mongoose.model('Candidate', schema);
