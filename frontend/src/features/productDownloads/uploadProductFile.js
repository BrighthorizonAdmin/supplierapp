import axios from 'axios';
import api from '../../services/api';

const MB = 1024 * 1024;

// Same rules as backend/modules/productDownloads/productDownload.files.js, checked here
// first so a wrong file is refused before anything is sent.
export const FILE_RULES = {
  datasheet: { label: 'Datasheet', maxMb: 100, extensions: ['.pdf'] },
  driver: {
    label: 'Driver',
    maxMb: 500,
    extensions: ['.zip', '.rar', '.7z', '.exe', '.msi', '.cab', '.iso', '.apk', '.dmg', '.pkg', '.deb', '.rpm', '.gz', '.tgz'],
  },
};
export const PLATFORMS = ['Windows', 'Android', 'macOS', 'Linux', 'iOS', 'All platforms'];
export const MAX_DRIVERS = 20;

const extensionOf = (name) => (name.match(/\.[^.]+$/)?.[0] || '').toLowerCase();

const PLATFORM_BY_EXTENSION = { '.apk': 'Android', '.dmg': 'macOS', '.pkg': 'macOS', '.deb': 'Linux', '.rpm': 'Linux' };
export const guessPlatform = (name) => PLATFORM_BY_EXTENSION[extensionOf(name)] || 'Windows';

/** Why a file can't be uploaded, or null when it's fine. */
export const fileProblem = (kind, file) => {
  const { label, maxMb, extensions } = FILE_RULES[kind];
  if (!extensions.includes(extensionOf(file.name))) {
    return `${label} files must be ${extensions.map((e) => e.slice(1).toUpperCase()).join(', ')}`;
  }
  if (file.size === 0) return `${file.name} is empty`;
  if (file.size > maxMb * MB) return `${file.name} is too large (max ${maxMb} MB)`;
  return null;
};

export const formatSize = (bytes) => {
  if (!bytes) return '';
  return bytes >= MB ? `${(bytes / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

export const formatDate = (date) => (
  date ? new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
);

const ATTEMPTS = 4;
// A proxy in front of the server (e.g. nginx's 1 MB default) may refuse the server's chunk
// size: with a 413, or by dropping the connection. The upload then halves the chunk, down to
// this, and remembers what worked.
const MIN_CHUNK = 256 * 1024;
let proxyChunkLimit = Infinity;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Plain axios: `api` shows a toast for every failure, and a chunk that fails is simply sent again.
const sendChunk = async (url, offset, chunk, onProgress) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await axios.put(`${api.defaults.baseURL}${url}`, chunk, {
        params: { offset },
        headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${localStorage.getItem('token')}` },
        timeout: 120000,
        onUploadProgress: ({ loaded }) => onProgress(Math.min(loaded, chunk.size)),
      });
      return;
    } catch (err) {
      const status = err.response?.status;
      // Too large, or dropped while a big chunk was on its way: the caller sends it in smaller pieces
      if (status === 413 || (!err.response && chunk.size > MIN_CHUNK)) throw err;
      const permanent = status >= 400 && status < 500 && status !== 408 && status !== 429;
      if (permanent || attempt === ATTEMPTS) throw err;
      await wait(attempt * 1500);
    }
  }
};

/**
 * Uploads a driver or datasheet for one product, in small chunks so large files get
 * through. The server ties the upload to `productId` from the start.
 * Resolves to the product's downloads: { _id, datasheet, drivers }.
 */
export const uploadProductFile = async ({ productId, kind, file, details = {}, onProgress = () => {} }) => {
  const base = `/product-downloads/${productId}/uploads`;
  const { data: started } = await api.post(base, { kind, originalName: file.name, size: file.size });
  const { uploadId } = started.data;
  let chunkSize = Math.min(started.data.chunkSize, proxyChunkLimit);
  // If this fails for good, the server deletes the unfinished file after a day.
  for (let offset = 0; offset < file.size;) {
    const chunk = file.slice(offset, offset + chunkSize);
    try {
      await sendChunk(`${base}/${uploadId}`, offset, chunk, (sent) => onProgress((offset + sent) / file.size));
      offset += chunk.size;
    } catch (err) {
      const refused = err.response?.status === 413 || !err.response; // too large, or dropped
      if (!refused || chunkSize <= MIN_CHUNK) throw err;
      chunkSize = Math.max(MIN_CHUNK, Math.floor(chunkSize / 2));
      proxyChunkLimit = chunkSize;
    }
  }
  const { data } = await api.post(`${base}/${uploadId}/complete`, details, { timeout: 120000 });
  return data.data;
};

export const uploadErrorMessage = (err) => {
  if (err.response?.data?.message) return err.response.data.message;
  if (err.response?.status === 413) return 'The server refused the upload as too large. Ask your admin to raise the web server\'s upload limit (nginx client_max_body_size) to at least 5 MB.';
  if (err.response) return `The upload failed (error ${err.response.status}). Please try again.`;
  return 'The connection was lost. Please try again.';
};
