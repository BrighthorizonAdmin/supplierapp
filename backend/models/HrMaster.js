const mongoose = require('mongoose');

/** Lists the employee form chooses from. Employee data is checked against these on the server. */
const masterSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'employees' },
    departments: [String],
    designations: [String],
    offices: [String],
    shifts: [{ _id: false, id: String, name: String }],
  },
  { timestamps: true, collection: 'hr_masters' }
);

module.exports = mongoose.model('HrMaster', masterSchema);
