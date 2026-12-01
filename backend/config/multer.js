const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { MAX_FILE_SIZE, UPLOAD_PATH } = require('./env');

const createStorage = (subfolder) =>
  multer.diskStorage({
    destination: (req, file, cb) => {
      const destination = path.join(UPLOAD_PATH, subfolder);
      try {
        fs.mkdirSync(destination, { recursive: true });
        cb(null, destination);
      } catch (err) {
        cb(err);
      }
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${uuidv4()}${ext}`);
    },
  });

const documentFilter = (req, file, cb) => {
  const allowed = ['image/jpeg', 'image/png', 'application/pdf'];
  if (allowed.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPG, PNG and PDF files are allowed for documents'), false);
  }
};

const imageFilter = (req, file, cb) => {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (allowed.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPG, PNG and WEBP images are allowed'), false);
  }
};

const uploadDocument = multer({
  storage: createStorage('documents'),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: documentFilter,
});

const uploadProductImage = multer({
  storage: createStorage('products'),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: imageFilter,
});

const uploadBlogImage = multer({
  storage: createStorage('blogs'),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: imageFilter,
});

// Product datasheets (PDF only), shown for download on the website product page.
const DATASHEET_MAX_SIZE = 15 * 1024 * 1024;
const pdfFilter = (req, file, cb) => {
  const isPdf = file.mimetype === 'application/pdf' && path.extname(file.originalname).toLowerCase() === '.pdf';
  if (isPdf) cb(null, true);
  else cb(new Error('Only PDF files are allowed for datasheets'), false);
};

const uploadProductDatasheet = multer({
  storage: createStorage('datasheets'),
  limits: { fileSize: DATASHEET_MAX_SIZE },
  fileFilter: pdfFilter,
});

module.exports = { uploadDocument, uploadProductImage, uploadBlogImage, uploadProductDatasheet, DATASHEET_MAX_SIZE };
