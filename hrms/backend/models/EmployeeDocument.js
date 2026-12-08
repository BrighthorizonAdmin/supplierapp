const mongoose = require('mongoose');

/**
 * Employee document metadata. The file itself is on disk (DOCUMENT_STORAGE_DIR); only its stored name is kept here.
 * Replacing a file moves the current version into `versions`.
 */
const fileSchema = new mongoose.Schema(
  {
    storageName: { type: String, required: true }, // random name on disk, never the uploaded file name
    originalName: { type: String, maxlength: 200 },
    mimeType: String,
    size: Number,
    sha256: String,
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    uploadedByName: String,
    uploadedAt: { type: Date, default: Date.now },
    note: { type: String, maxlength: 300 },
    version: Number,
  },
  { _id: false }
);

const docSchema = new mongoose.Schema(
  {
    docId: { type: String, required: true, unique: true }, // D101
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    category: { type: String, required: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    restricted: { type: Boolean, default: false }, // identity and tax papers: HR, Admin and the employee only
    expiryDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    current: { type: fileSchema, required: true },
    versions: { type: [fileSchema], default: [] },
    isDeleted: { type: Boolean, default: false },
    deletedAt: Date,
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'employee_documents' }
);

module.exports = mongoose.model('EmployeeDocument', docSchema);
