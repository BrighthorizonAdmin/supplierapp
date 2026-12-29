/**
 * Uploaded files (employee documents, correction proofs) are stored on disk under DOCUMENT_STORAGE_DIR
 * with random names. MongoDB keeps only the stored name, type, size and SHA-256.
 * The folder is never served statically: files are streamed by the API after the access checks.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const sanitize = require('../middleware/sanitize');

const DIR = path.resolve(process.env.DOCUMENT_STORAGE_DIR || path.join(__dirname, '..', 'storage', 'employee-files'));
const MAX_DOC_BYTES = (Number(process.env.DOCUMENT_MAX_MB) || 5) * 1024 * 1024;
const MAX_CSV_BYTES = 1024 * 1024;

fs.mkdirSync(DIR, { recursive: true });

// Allowed document types, checked by extension AND by the file's first bytes (so a renamed .exe is refused)
const TYPES = [
  { ext: ['pdf'], mime: 'application/pdf', magic: b => b.slice(0, 5).toString('latin1') === '%PDF-' },
  { ext: ['jpg', 'jpeg'], mime: 'image/jpeg', magic: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: ['png'], mime: 'image/png', magic: b => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
];

function detectType(file) {
  const ext = (path.extname(file.originalname || '').slice(1) || '').toLowerCase();
  const t = TYPES.find(x => x.ext.includes(ext));
  if (!t || !t.magic(file.buffer)) return null;
  return { ext: t.ext[0], mime: t.mime };
}

const safeName = n => String(n || 'file').replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_').slice(0, 150);

/** Saves a checked upload; returns the metadata to keep in MongoDB. */
function saveUpload(file) {
  const t = detectType(file);
  if (!t) { const e = new Error('Upload a PDF, JPG or PNG file'); e.status = 400; throw e; }
  const storageName = `${crypto.randomUUID()}.${t.ext}`;
  fs.writeFileSync(path.join(DIR, storageName), file.buffer, { flag: 'wx' });
  return { storageName, originalName: safeName(file.originalname), mimeType: t.mime, size: file.size, sha256: crypto.createHash('sha256').update(file.buffer).digest('hex') };
}

/** Streams a stored file as a download. */
function sendStored(res, meta, downloadName) {
  const full = path.join(DIR, path.basename(meta.storageName || ''));
  if (!meta.storageName || !full.startsWith(DIR) || !fs.existsSync(full)) {
    return res.status(404).json({ success: false, message: 'The file is missing from storage.' });
  }
  res.set({
    'Content-Type': meta.mimeType || 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${safeName(downloadName || meta.originalName).replace(/"/g, '')}"`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'",
  });
  return fs.createReadStream(full).pipe(res);
}

const fmtSize = n => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

// multer: kept in memory only long enough to check the type, then written to disk
const docUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_DOC_BYTES, files: 1, fields: 20, fieldSize: 2000 } });
const csvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_CSV_BYTES, files: 1, fields: 5 } });

/** Wraps a multer middleware so size / count errors become clear 400/413 responses. */
// HR-023: the error names the field this route expects ("file" for documents and CSV, "proof" for correction proofs)
const handleUpload = (mw, field = 'file') => (req, res, next) => mw(req, res, err => {
  if (!err) return sanitize(req, res, next); // multipart fields only exist after multer has run
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ success: false, message: `The file is too large (maximum ${Math.round((mw === csvSingle ? MAX_CSV_BYTES : MAX_DOC_BYTES) / 1048576)} MB).` });
  // HR-097: say what is wrong (a visitor on the careers page sees this message)
  const msg = { LIMIT_UNEXPECTED_FILE: `Send one file in the field named "${field}"`, LIMIT_FIELD_VALUE: 'One of the fields is too long. Please shorten it and try again.', LIMIT_FIELD_COUNT: 'The form has too many fields.', LIMIT_FILE_COUNT: 'Send one file only.', LIMIT_FIELD_KEY: 'The form could not be read.' }[err.code];
  return res.status(400).json({ success: false, message: msg || 'Upload could not be read' });
});
const docSingle = docUpload.single('file');
const proofSingle = docUpload.single('proof');
const csvSingle = csvUpload.single('file');

/** HR-133: is this stored file on disk? (an "Opened …" audit entry is written only when the file is really sent) */
const storedExists = meta => { const full = path.join(DIR, path.basename((meta && meta.storageName) || '')); return !!(meta && meta.storageName) && full.startsWith(DIR) && fs.existsSync(full); };

module.exports = {
  storedExists,
  DIR, MAX_DOC_BYTES, saveUpload, sendStored, fmtSize, detectType,
  uploadDoc: handleUpload(docSingle), uploadProof: handleUpload(proofSingle, 'proof'), uploadCsv: handleUpload(csvSingle),
};
