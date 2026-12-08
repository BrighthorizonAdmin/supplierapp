const express = require('express');
const {
  createProduct, getProducts, getFeaturedProducts, getProductById, updateProduct,
  deleteProduct, updateProductStatus, addProductImage, deleteProductImage, setPrimaryImage, getCategories,
  getSpecSources,
} = require('./product.controller');
const { authenticate } = require('../../middlewares/auth.middleware');
const { authorize } = require('../../middlewares/rbac.middleware');
const { uploadProductImage } = require('../../config/multer');

const router = express.Router();

router.get('/featured', getFeaturedProducts);

router.use(authenticate);

// The datasheet and drivers are set only by modules/productDownloads — never by a
// product create/save (the form holds the product as loaded, so a save could write
// back a removed file, and a crafted request could point it at any URL).
const withoutDownloads = (req, res, next) => {
  if (req.body) { delete req.body.datasheet; delete req.body.drivers; }
  next();
};

router.get('/spec-sources',                 authorize('products:read'),  getSpecSources);
router.get('/categories',                   authorize('products:read'),  getCategories);
router.get('/',                             authorize('products:read'),  getProducts);
router.post('/',                            authorize('products:write'), withoutDownloads, createProduct);
router.get('/:id',                          authorize('products:read'),  getProductById);
router.put('/:id',                          authorize('products:write'), withoutDownloads, updateProduct);
router.patch('/:id/status',                 authorize('products:write'), updateProductStatus);
router.delete('/:id',                       authorize('products:write'), deleteProduct);

// Image management
router.post('/:id/images',                          authorize('products:write'), uploadProductImage.single('image'), addProductImage);
router.delete('/:id/images/:fileName',              authorize('products:write'), deleteProductImage);
router.patch('/:id/images/:fileName/primary',       authorize('products:write'), setPrimaryImage);

module.exports = router;