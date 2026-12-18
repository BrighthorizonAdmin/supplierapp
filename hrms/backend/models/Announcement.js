const mongoose = require('mongoose');

const CATEGORIES = ['Policy', 'Holiday', 'Event', 'Payroll', 'General'];
const ALL = 'All company';
/** A company or department announcement. Deleting keeps the record (active: false) for the audit trail. */
const schema = new mongoose.Schema(
  {
    annId: { type: String, required: true, unique: true }, // A101
    title: { type: String, required: true, trim: true, maxlength: 150 },
    category: { type: String, enum: CATEGORIES, required: true },
    audience: { type: String, required: true, trim: true, maxlength: 60 }, // 'All company', a department name or 'Office: <office name>'
    body: { type: String, required: true, trim: true, maxlength: 4000 },
    pinned: { type: Boolean, default: false },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    authorName: String,
    active: { type: Boolean, default: true },
    editedAt: Date,
    deletedAt: Date,
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'announcements' }
);
schema.index({ active: 1, audience: 1, pinned: -1, createdAt: -1 });

module.exports = mongoose.model('Announcement', schema);
module.exports.CATEGORIES = CATEGORIES;
module.exports.ALL = ALL;
