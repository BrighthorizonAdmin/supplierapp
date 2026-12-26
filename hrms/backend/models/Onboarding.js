const mongoose = require('mongoose');

/**
 * A joiner and their onboarding checklist. Created when a candidate accepts an offer (one per candidate) or added directly by HR.
 * When the checklist is complete, HR creates the employee record from it (once: `employee` is then set).
 * CTC and statutory details are visible to HR and Admin only.
 */
const schema = new mongoose.Schema(
  {
    obId: { type: String, required: true, unique: true }, // OB101
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'Candidate' },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    designation: { type: String, required: true, trim: true, maxlength: 80 },
    department: { type: String, required: true, trim: true, maxlength: 60 },
    reportsTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true },
    location: { type: String, required: true, trim: true, maxlength: 80 },
    joiningDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    ctc: { type: Number, min: 0, default: 0 },
    // from the accepted offer: employment type and, for an intern, the last day of the internship
    employmentType: { type: String, enum: ['Full-time', 'Part-time', 'Contract', 'Intern'], default: 'Full-time' },
    contractEnd: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    phone: String,
    email: String,
    tasks: [{ _id: false, title: String, owner: String, done: { type: Boolean, default: false }, doneBy: String, doneAt: Date }],
    status: { type: String, enum: ['In progress', 'Completed', 'Cancelled'], default: 'In progress', index: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    creating: Boolean, // set while the employee record is being created (stops a second, parallel creation)
    history: [{ _id: false, at: { type: Date, default: Date.now }, by: String, action: String }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'onboarding' }
);
// one onboarding per hired candidate, and one per created employee
schema.index({ candidate: 1 }, { unique: true, partialFilterExpression: { candidate: { $type: 'objectId' } } });
schema.index({ employee: 1 }, { unique: true, partialFilterExpression: { employee: { $type: 'objectId' } } });

module.exports = mongoose.model('Onboarding', schema);
