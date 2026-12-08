const mongoose = require('mongoose');
const { WORK_DAYS, SHIFT_COLORS } = require('../config/schedule');

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** A work shift. Its id (S1, S2 …) is what employees.shift and hr_masters.shifts refer to. Shifts are never deleted, only retired. */
const schema = new mongoose.Schema(
  {
    shiftId: { type: String, required: true, unique: true, match: /^S\d{1,4}$/ },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    nameKey: { type: String, required: true, unique: true },
    start: { type: String, required: true, match: HM },
    end: { type: String, required: true, match: HM },
    days: { type: String, enum: WORK_DAYS, default: 'Mon–Sat' },
    grace: { type: Number, min: 0, max: 120, default: 10 },
    color: { type: String, enum: SHIFT_COLORS, default: 'blue' },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'shifts' }
);
schema.pre('validate', function key(next) { this.nameKey = String(this.name || '').trim().toLowerCase(); next(); });

module.exports = mongoose.model('Shift', schema);
module.exports.HM = HM;
