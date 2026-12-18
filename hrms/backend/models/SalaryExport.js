const mongoose = require('mongoose');

/** HR-077: a salary file made for a bank. The exact file is kept encrypted so it can be downloaded again unchanged; never deleted. */
const exportSchema = new mongoose.Schema(
  {
    exportId: { type: String, required: true, unique: true }, // BX101
    run: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollRun', required: true, index: true }, month: { type: String, required: true },
    format: { type: String, required: true }, bank: String, formatName: String, formatVersion: Number, formatValidated: Boolean,
    reference: String, seq: Number, paymentDate: String, debitLast4: String,
    count: Number, total: Number, leftOut: [{ _id: false, employeeId: String, name: String, amount: Number, reason: String }],
    fileName: String, sha256: String, content: { type: String, select: false }, // encrypted
    status: { type: String, enum: ['Preparing', 'Ready', 'Cancelled'], default: 'Preparing' },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String,
    downloads: [{ _id: false, at: Date, by: String }], cancelled: { at: Date, by: String, reason: { type: String, maxlength: 300 } },
  },
  { timestamps: true, collection: 'salary_exports' }
);
/** One payment in a file. `active` + the unique index: a salary can be in only one live file per month, whatever the bank. */
const lineSchema = new mongoose.Schema(
  {
    exportId: { type: String, required: true, index: true }, run: { type: mongoose.Schema.Types.ObjectId, required: true }, employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    employeeId: String, name: String, bankName: String, ifsc: String, accountLast4: String, amount: Number, mode: String,
    reference: { type: String, required: true, unique: true }, active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'salary_export_lines' }
);
lineSchema.index({ run: 1, employee: 1 }, { unique: true, partialFilterExpression: { active: true } });

module.exports = { SalaryExport: mongoose.model('SalaryExport', exportSchema), SalaryExportLine: mongoose.model('SalaryExportLine', lineSchema) };
