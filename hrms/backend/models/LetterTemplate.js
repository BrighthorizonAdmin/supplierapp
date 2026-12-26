/**
 * Editable wording of the exit documents (Employees › Documents › Templates): experience letter, relieving letter and
 * full and final settlement statement. One document per kind (_id = 'experience' | 'relieving' | 'fnf'), created from
 * config/letterTemplates.json the first time it is read. HR and Admin change it; every save is in the audit log.
 */
const mongoose = require('mongoose');

const schema = new mongoose.Schema(
  {
    _id: { type: String, enum: ['experience', 'relieving', 'fnf'] },
    title: { type: String, trim: true, maxlength: 80 },
    heading: { type: String, trim: true, maxlength: 120, default: '' },
    body: { type: String, maxlength: 8000, default: '' },
    acknowledgement: { type: String, maxlength: 2000, default: '' },
    closing: { type: String, trim: true, maxlength: 200, default: '' },
    signatoryName: { type: String, trim: true, maxlength: 100, default: '' },
    signatoryDesignation: { type: String, trim: true, maxlength: 100, default: '' },
    version: { type: Number, default: 1 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedByName: { type: String, default: '' },
  },
  { timestamps: true, collection: 'letter_templates' }
);

module.exports = mongoose.model('LetterTemplate', schema);
