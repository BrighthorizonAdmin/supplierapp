const fsp = require('fs/promises');
const path = require('path');
const mongoose = require('mongoose');
const { v4: uuidv4, validate: isUuid } = require('uuid');
const Product = require('../products/model/Product.model');
const auditService = require('../audit/audit.service');
const { AppError } = require('../../middlewares/error.middleware');
const { SERVER_URL, UPLOAD_PATH } = require('../../config/env');
const { KINDS, PLATFORMS, MAX_DRIVERS, CHUNK_SIZE, safeFileName, fileProblem } = require('./productDownload.files');

// Drivers and datasheets that customers download on a product's website page.
//
// They are stored on the product itself (`drivers`, `datasheet`), which the website
// reads, so a file can only ever show on the product it was uploaded to.
//
// Files can be hundreds of MB, so the browser sends them in chunks:
//   1. startUpload    — checks the product and file, and ties the upload to that product
//   2. appendChunk    — called repeatedly, in order; a failed chunk can be sent again
//   3. completeUpload — checks the file is whole, publishes it and links it to the product

// Unfinished uploads. Not public: server.js serves uploads/ with dotfiles ignored.
const PARTIAL_DIR = path.join(UPLOAD_PATH, '.partial');
const STALE_MS = 24 * 60 * 60 * 1000;
const partPath = (uploadId) => path.join(PARTIAL_DIR, `${uploadId}.part`);
const metaPath = (uploadId) => path.join(PARTIAL_DIR, `${uploadId}.meta`); // not .json: nodemon would restart the server mid-upload

const assertId = (id) => {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new AppError('Product not found', 404);
};

const discardUpload = (uploadId) => Promise.all(
  [partPath(uploadId), metaPath(uploadId)].map((file) => fsp.rm(file, { force: true }))
);

/** Deletes uploads that were abandoned (browser closed, connection lost). */
const removeStaleUploads = async () => {
  const names = await fsp.readdir(PARTIAL_DIR).catch(() => []);
  await Promise.all(names.map(async (name) => {
    const file = path.join(PARTIAL_DIR, name);
    const stat = await fsp.stat(file).catch(() => null);
    // The .meta is written once at the start, so go by when its .part was last written.
    const part = name.endsWith('.meta') ? await fsp.stat(file.replace(/\.meta$/, '.part')).catch(() => null) : null;
    const last = Math.max(stat?.mtimeMs || 0, part?.mtimeMs || 0);
    if (stat && Date.now() - last > STALE_MS) await fsp.rm(file, { force: true });
  }));
};

/** Deletes a published file and the folder made for it. Never leaves the kind's own directory. */
const removePublished = async (kind, fileName) => {
  if (!fileName) return;
  const root = path.join(UPLOAD_PATH, KINDS[kind].dir);
  const file = path.resolve(root, fileName);
  if (!file.startsWith(root + path.sep)) return;
  await fsp.rm(file, { force: true }).catch(() => {});
  if (path.dirname(file) !== root) await fsp.rmdir(path.dirname(file)).catch(() => {});
};

const cleanDetails = ({ title, platform, version } = {}, fallbackTitle = '') => {
  const details = {
    title: String(title || '').trim().slice(0, 120) || String(fallbackTitle).slice(0, 120),
    platform: String(platform || 'Windows'),
    version: String(version || '').trim().slice(0, 40),
  };
  if (!details.title) throw new AppError('Enter a name for the driver', 400);
  if (!PLATFORMS.includes(details.platform)) throw new AppError(`Choose a platform: ${PLATFORMS.join(', ')}`, 400);
  return details;
};

/** Every product with its downloads, for the Drivers & datasheets page. */
const listProducts = () => Product.find()
  .select('name productCode sku category images isActive buvvasPrice datasheet drivers')
  .sort({ name: 1 })
  .lean();

const startUpload = async (productId, { kind, originalName, size }) => {
  assertId(productId);
  const problem = fileProblem(kind, originalName, size);
  if (problem) throw new AppError(problem, 400);
  const product = await Product.findById(productId).select('drivers').lean();
  if (!product) throw new AppError('Product not found', 404);
  if (kind === 'driver' && (product.drivers || []).length >= MAX_DRIVERS) {
    throw new AppError(`A product can have at most ${MAX_DRIVERS} drivers`, 400);
  }

  await fsp.mkdir(PARTIAL_DIR, { recursive: true });
  await removeStaleUploads();
  const uploadId = uuidv4();
  const meta = { productId: String(productId), kind, originalName: path.basename(String(originalName)).slice(0, 200), size };
  await fsp.writeFile(partPath(uploadId), '');
  await fsp.writeFile(metaPath(uploadId), JSON.stringify(meta));
  return { uploadId, chunkSize: CHUNK_SIZE };
};

/** Reads an upload's details and refuses it for any product other than the one it was started for. */
const getUpload = async (productId, uploadId) => {
  const raw = isUuid(uploadId) ? await fsp.readFile(metaPath(uploadId), 'utf8').catch(() => null) : null;
  if (!raw) throw new AppError('This upload has expired. Please upload the file again.', 404);
  const meta = JSON.parse(raw);
  if (meta.productId !== String(productId)) throw new AppError('This file was uploaded for a different product', 409);
  return meta;
};

const appendChunk = async (productId, uploadId, offset, chunk) => {
  const meta = await getUpload(productId, uploadId);
  if (!Buffer.isBuffer(chunk) || chunk.length === 0) throw new AppError('No file data received', 400);
  const { size: received } = await fsp.stat(partPath(uploadId));
  // offset < received: the chunk arrived but its reply was lost, so it is being sent again.
  if (!Number.isInteger(offset) || offset < 0 || offset > received) throw new AppError('Part of the file is missing', 409);
  if (offset + chunk.length > meta.size) throw new AppError('The file is larger than expected', 400);

  const handle = await fsp.open(partPath(uploadId), 'r+');
  try {
    await handle.write(chunk, 0, chunk.length, offset);
  } finally {
    await handle.close();
  }
  return { received: Math.max(received, offset + chunk.length) };
};

const isPdf = async (file) => {
  const handle = await fsp.open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(1024), 0, 1024, 0);
    return buffer.subarray(0, bytesRead).includes('%PDF-');
  } finally {
    await handle.close();
  }
};

const completeUpload = async (productId, uploadId, body, userId) => {
  const meta = await getUpload(productId, uploadId);
  const { kind, originalName, size } = meta;
  const details = kind === 'driver' ? cleanDetails(body, path.parse(originalName).name) : {};
  const part = partPath(uploadId);
  if ((await fsp.stat(part)).size !== size) throw new AppError('The upload is not finished. Please upload the file again.', 409);
  if (kind === 'datasheet' && !(await isPdf(part))) {
    await discardUpload(uploadId);
    throw new AppError('This file is not a valid PDF', 400);
  }

  // One folder per file keeps the real file name in the download URL without clashes.
  const { dir } = KINDS[kind];
  const fileName = `${uuidv4()}/${safeFileName(originalName)}`;
  const target = path.join(UPLOAD_PATH, dir, fileName);
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.rename(part, target);
  await discardUpload(uploadId);

  const filePath = `uploads/${dir}/${fileName}`;
  const file = {
    ...details,
    fileName,
    filePath,
    url: `${SERVER_URL.replace(/\/+$/, '')}/${filePath}`,
    originalName,
    size,
    uploadedAt: new Date(),
  };

  let before;
  try {
    before = kind === 'datasheet'
      ? await Product.findByIdAndUpdate(productId, { $set: { datasheet: file } }, { returnDocument: 'before', runValidators: true }).select('datasheet').lean()
      // The filter re-checks the limit in case several drivers finish at once.
      : await Product.findOneAndUpdate(
        { _id: productId, [`drivers.${MAX_DRIVERS - 1}`]: { $exists: false } },
        { $push: { drivers: file } },
        { returnDocument: 'before', runValidators: true }
      ).select('_id').lean();
    if (!before) throw new AppError('The file could not be added to this product', 409);
  } catch (err) {
    await removePublished(kind, fileName);
    throw err;
  }
  if (kind === 'datasheet') await removePublished('datasheet', before.datasheet?.fileName); // replaced

  await auditService.log('product', productId, 'update', userId, { after: { [`${kind}Uploaded`]: originalName } });
  return getDownloads(productId);
};

const getDownloads = async (productId) => {
  const product = await Product.findById(productId).select('datasheet drivers').lean();
  if (!product) throw new AppError('Product not found', 404);
  return { _id: product._id, datasheet: product.datasheet || null, drivers: product.drivers || [] };
};

const updateDriver = async (productId, driverId, body, userId) => {
  assertId(productId);
  if (!mongoose.Types.ObjectId.isValid(driverId)) throw new AppError('Driver not found', 404);
  const details = cleanDetails(body);
  const updated = await Product.findOneAndUpdate(
    { _id: productId, 'drivers._id': driverId },
    { $set: { 'drivers.$.title': details.title, 'drivers.$.platform': details.platform, 'drivers.$.version': details.version } },
    { runValidators: true }
  ).select('_id').lean();
  if (!updated) throw new AppError('Driver not found', 404);
  await auditService.log('product', productId, 'update', userId, { after: { driver: details } });
  return getDownloads(productId);
};

const removeDriver = async (productId, driverId, userId) => {
  assertId(productId);
  if (!mongoose.Types.ObjectId.isValid(driverId)) throw new AppError('Driver not found', 404);
  const before = await Product.findOneAndUpdate(
    { _id: productId, 'drivers._id': driverId },
    { $pull: { drivers: { _id: driverId } } },
    { returnDocument: 'before' }
  ).select('drivers').lean();
  const driver = before?.drivers.find((d) => String(d._id) === String(driverId));
  if (!driver) throw new AppError('Driver not found', 404);
  await removePublished('driver', driver.fileName);
  await auditService.log('product', productId, 'update', userId, { before: { driver: driver.originalName } });
  return getDownloads(productId);
};

const removeDatasheet = async (productId, userId) => {
  assertId(productId);
  const before = await Product.findByIdAndUpdate(productId, { $unset: { datasheet: '' } }, { returnDocument: 'before' }).select('datasheet').lean();
  if (!before) throw new AppError('Product not found', 404);
  await removePublished('datasheet', before.datasheet?.fileName);
  await auditService.log('product', productId, 'update', userId, { before: { datasheet: before.datasheet?.originalName } });
  return getDownloads(productId);
};

module.exports = {
  listProducts, startUpload, appendChunk, completeUpload, updateDriver, removeDriver, removeDatasheet,
};
