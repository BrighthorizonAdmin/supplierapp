const mongoose = require('mongoose');
const { HOLIDAY_TYPES, STATES } = require('../config/schedule');

/**
 * One holiday in one state's list. Every office follows the list of its state; a national holiday is added to each list.
 * Removing a holiday keeps the record (active: false) for the audit trail.
 */
const schema = new mongoose.Schema(
  {
    holidayId: { type: String, required: true, unique: true }, // H101
    name: { type: String, required: true, trim: true, maxlength: 80 },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    type: { type: String, enum: HOLIDAY_TYPES, required: true },
    state: { type: String, enum: STATES, required: true },
    department: { type: String, trim: true, maxlength: 60, default: 'All departments' },
    // HRM-009: only these branches of the state; empty = every office in it. One record per holiday, so the list never has it twice
    offices: { type: [String], default: [] },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    active: { type: Boolean, default: true },
    removedAt: Date,
    removedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    lastNotifiedAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'holidays' }
);
// the same holiday cannot be in one state's list twice
schema.index({ state: 1, date: 1, name: 1 }, { unique: true, partialFilterExpression: { active: true } });
schema.index({ date: 1, state: 1 });

module.exports = mongoose.model('Holiday', schema);
