const mongoose = require('mongoose');
const { JOB_STATUSES } = require('../config/recruitment');

/**
 * A job opening. A manpower requisition is an opening raised for approval (status "Pending approval", `requisition` set):
 * Admin approves it (it becomes Open) or rejects it with a reason.
 */
const schema = new mongoose.Schema(
  {
    jobId: { type: String, required: true, unique: true }, // J101
    title: { type: String, required: true, trim: true, maxlength: 120 },
    department: { type: String, required: true, trim: true, maxlength: 60 },
    location: { type: String, required: true, trim: true, maxlength: 80 },
    openings: { type: Number, required: true, min: 0, max: 500 },
    band: { type: String, trim: true, maxlength: 40, default: '' },
    hiringManager: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    status: { type: String, enum: JOB_STATUSES, required: true, index: true },
    postedOn: String, // YYYY-MM-DD when it went live
    description: { type: String, trim: true, maxlength: 4000, default: '' }, // shown on the job post and the careers page
    // the job post: where it is shared; published = listed on the public careers page while the opening is Open
    post: {
      published: { type: Boolean, default: true },
      channels: { type: [String], default: ['Careers page'] },
      publishedAt: Date, unpublishedAt: Date, updatedByName: String,
    },
    requisition: {
      raisedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, raisedByEmployee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }, raisedByName: String,
      kind: { type: String, enum: ['New position', 'Replacement'] }, justification: { type: String, maxlength: 1000 },
      decision: { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date, outcome: String, reason: String },
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'recruitment_jobs' }
);

module.exports = mongoose.model('RecruitmentJob', schema);
