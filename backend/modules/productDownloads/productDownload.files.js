const path = require('path');

const MB = 1024 * 1024;

// What can be uploaded for a product. `dir` is the folder under uploads/.
// Keep the limits in sync with frontend/src/features/productDownloads/uploadProductFile.js
// (the server's are the ones enforced).
const KINDS = {
  datasheet: {
    label: 'Datasheet',
    dir: 'datasheets',
    maxSize: 100 * MB,
    extensions: ['.pdf'],
  },
  driver: {
    label: 'Driver',
    dir: 'drivers',
    maxSize: 500 * MB,
    extensions: ['.zip', '.rar', '.7z', '.exe', '.msi', '.cab', '.iso', '.apk', '.dmg', '.pkg', '.deb', '.rpm', '.gz', '.tgz'],
  },
};

const PLATFORMS = ['Windows', 'Android', 'macOS', 'Linux', 'iOS', 'All platforms'];
const MAX_DRIVERS = 20;
// Small enough to pass any proxy that already accepts product images.
const CHUNK_SIZE = 4 * MB;

/** File name for the download URL: readable, but only characters that are safe in a path. */
const safeFileName = (originalName) => {
  const base = path.basename(String(originalName || '').replace(/\\/g, '/'));
  const ext = path.extname(base).toLowerCase();
  const stem = base.slice(0, base.length - ext.length)
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 100);
  return `${stem || 'file'}${ext}`;
};

/** Returns an error message for a file that can't be uploaded, or null. */
const fileProblem = (kind, originalName, size) => {
  const rule = Object.hasOwn(KINDS, kind) ? KINDS[kind] : null;
  if (!rule) return 'Choose a driver or a datasheet to upload';
  if (!rule.extensions.includes(path.extname(String(originalName || '')).toLowerCase())) {
    return `${rule.label} files must be ${rule.extensions.map((e) => e.slice(1).toUpperCase()).join(', ')}`;
  }
  if (!Number.isInteger(size) || size <= 0) return 'The file is empty';
  if (size > rule.maxSize) return `${rule.label} files can be up to ${rule.maxSize / MB} MB`;
  return null;
};

module.exports = { KINDS, PLATFORMS, MAX_DRIVERS, CHUNK_SIZE, safeFileName, fileProblem };
