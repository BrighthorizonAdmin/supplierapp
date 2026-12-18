const mongoose = require('mongoose');

/** HR-032: HR asks an employee for a document; the employee uploads against the request. */
const docRequestSchema = new mongoose.Schema(
  {
    requestId: { type: String, required: true, unique: true }, // DR101
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    category: { type: String, required: true },
    title: { type: String, required: true, maxlength: 160 },
    note: { type: String, maxlength: 500, default: '' },
    due: { type: String, default: '' }, // YYYY-MM-DD
    status: { type: String, enum: ['Open', 'Submitted', 'Cancelled'], default: 'Open', index: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    requestedByName: String,
    docId: String, // the uploaded document
    submittedAt: Date,
    cancelledBy: String,
    cancelReason: { type: String, maxlength: 300 },
    remindedAt: Date,
  },
  { timestamps: true, collection: 'document_requests' }
);

module.exports = mongoose.model('DocumentRequest', docRequestSchema);
