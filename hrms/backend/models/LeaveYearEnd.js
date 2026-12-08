const mongoose = require('mongoose');

/** The leave year-end close for one year (once): per employee, earned leave carried forward, encashed (paid in January payroll) and lapsed. */
const schema = new mongoose.Schema(
  {
    year: { type: Number, required: true, unique: true },
    rows: [{ _id: false, employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }, employeeId: String, name: String, earnedLeft: Number, carry: Number, encash: Number, lapse: Number }],
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String,
  },
  { timestamps: true, collection: 'leave_year_ends' }
);
module.exports = mongoose.model('LeaveYearEnd', schema);
