const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Product = require('./model/Product.model');
const { AppError } = require('../../middlewares/error.middleware');
const { SERVER_URL, UPLOAD_PATH } = require('../../config/env');

// Product datasheets (PDF). Stored in uploads/datasheets/ (served publicly at
// /uploads, like product images) and linked from the product's `datasheet`
// field, which the website shows as "Download datasheet" on the product page.

const DIR = 'datasheets';
const removeFile = (fileName) => {
  if (!fileName) return;
  fs.unlink(path.join(UPLOAD_PATH, DIR, path.basename(fileName)), () => {}); // may already be gone
};

/** Saves an uploaded PDF as the product's datasheet, replacing (and deleting) any previous one. */
const setDatasheet = async (id, file) => {
  if (!file) throw new AppError('Choose a PDF to upload', 400);
  if (!mongoose.Types.ObjectId.isValid(id)) { removeFile(file.filename); throw new AppError('Product not found', 404); }

  const product = await Product.findById(id).select('datasheet').lean();
  if (!product) { removeFile(file.filename); throw new AppError('Product not found', 404); }

  const filePath = `uploads/${DIR}/${file.filename}`;
  const datasheet = {
    fileName: file.filename,
    filePath,
    url: `${SERVER_URL.replace(/\/+$/, '')}/${filePath}`,
    originalName: String(file.originalname || 'datasheet.pdf').slice(0, 200),
    size: file.size,
    uploadedAt: new Date(),
  };

  const updated = await Product.findByIdAndUpdate(id, { $set: { datasheet } }, { returnDocument: 'after', runValidators: true }).select('datasheet').lean();
  if (product.datasheet?.fileName && product.datasheet.fileName !== file.filename) removeFile(product.datasheet.fileName);
  return updated.datasheet;
};

/** Removes the product's datasheet and its file. */
const removeDatasheet = async (id) => {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new AppError('Product not found', 404);
  const product = await Product.findByIdAndUpdate(id, { $unset: { datasheet: '' } }, { returnDocument: 'before' }).select('datasheet').lean();
  if (!product) throw new AppError('Product not found', 404);
  removeFile(product.datasheet?.fileName);
  return null;
};

module.exports = { setDatasheet, removeDatasheet };
