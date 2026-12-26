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
    // decided 26 Dec 2026: the kind of employment the opening is for; its offers (and letters) follow it
    employmentType: { type: String, enum: ['Full-time', 'Part-time', 'Intern'], default: 'Full-time' },
    hiringManager: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    status: { type: String, enum: JOB_STATUSES, required: true, index: true },
    postedOn: String, // YYYY-MM-DD when it went live
    description: { type: String, trim: true, maxlength: 4000, default: '' }, // shown on the job post and the careers page
    // the job post: where it is shared; published = listed on the public careers page while the opening is Open
    post: {
      published: { type: Boolean, default: true },
      channels: { type: [String], default: ['Careers page'] },
      publishedAt: Date, unpublishedAt: Date, updatedByName: String,
      // HR-096 (decided 17 Dec 2026): each posting on another channel (LinkedIn, Naukri, …) as HR recorded it
      channelLog: [{ _id: false, channel: String, postedOn: String, link: String, by: String, at: Date, removedOn: String, removedBy: String, removedAt: Date, note: String }],
    },
    requisition: {
      raisedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, raisedByEmployee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }, raisedByName: String,
      kind: { type: String, enum: ['New position', 'Replacement'] }, justification: { type: String, maxlength: 1000 },
      // HR-094 (decided 17 Dec 2026): a replacement names the leaving / exited employee
      replaces: { employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }, employeeId: String, name: String },
      decision: { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date, outcome: String, reason: String, selfApproved: Boolean },
    },
    // HR-094 (decided 17 Dec 2026): more openings than approved wait for Admin; history of every decision
    openingsChange: { to: Number, from: Number, reason: String, requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, requestedByName: String, at: Date },
    openingsHistory: [{ _id: false, from: Number, to: Number, reason: String, requestedByName: String, outcome: String, byName: String, at: Date, selfApproved: Boolean, note: String }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'recruitment_jobs' }
);

module.exports = mongoose.model('RecruitmentJob', schema);
