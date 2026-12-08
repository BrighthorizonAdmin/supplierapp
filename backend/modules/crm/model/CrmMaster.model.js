const mongoose = require('mongoose');

/**
 * CRM masters: the lists behind the dropdowns on the lead form
 * (Source, Title, Tags, Industry, Lost Reasons...). One document per list. Own collection ("crmmasters").
 */
const crmMasterSchema = new mongoose.Schema(
  {
    category: { type: String, required: true, unique: true, trim: true },
    values: [{ type: String, trim: true }],
    map: { type: mongoose.Schema.Types.Mixed, default: {} }, // e.g. salesperson id -> sales team
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CrmMaster', crmMasterSchema);
