const mongoose = require('mongoose');
const { STATES } = require('../config/schedule');

/** An office and the state it is in. Each office follows its state's holiday list. Offices are never deleted, only made inactive. */
const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    nameKey: { type: String, required: true, unique: true }, // lower-case name, for the duplicate check
    state: { type: String, enum: [...STATES, null], default: null }, // null: not set yet (an office HR still has to place)
    city: { type: String, trim: true, maxlength: 80, default: '' },   // HR-126
    address: { type: String, trim: true, maxlength: 300, default: '' },
    // decided 26 Dec 2026: where the office is, for 'At office' / 'Outside office' on Office check-ins (none = not checked)
    lat: { type: Number, min: -90, max: 90 }, lng: { type: Number, min: -180, max: 180 },
    radius: { type: Number, min: 20, max: 5000, default: 200 }, // metres
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'offices' }
);
schema.pre('validate', function key(next) { this.nameKey = String(this.name || '').trim().toLowerCase(); next(); });
schema.index({ state: 1, active: 1 });

module.exports = mongoose.model('Office', schema);
