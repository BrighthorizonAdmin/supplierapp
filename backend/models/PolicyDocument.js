const mongoose = require('mongoose');

const file = { storageName: String, originalName: String, mimeType: String, size: Number, sha256: String, version: Number, note: String, uploadedAt: Date, uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, uploadedByName: String };
/** A company-wide policy document (handbook, code of conduct …). Everyone can read it; a new version asks everyone to acknowledge again. */
const schema = new mongoose.Schema(
  {
    policyId: { type: String, required: true, unique: true }, // POL101
    title: { type: String, required: true, trim: true, maxlength: 150 },
    current: file,
    versions: [{ _id: false, ...file }],
    active: { type: Boolean, default: true },
    removedAt: Date, removedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'policy_documents' }
);
module.exports = mongoose.model('PolicyDocument', schema);
