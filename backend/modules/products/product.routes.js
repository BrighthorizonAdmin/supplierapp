const express = require('express');
const {
  createProduct, getProducts, getFeaturedProducts, getProductById, updateProduct,
  deleteProduct, updateProductStatus, addProductImage, deleteProductImage, setPrimaryImage, getCategories,
  getSpecSources,
} = require('./product.controller');
const { authenticate } = require('../../middlewares/auth.middleware');
const { authorize } = require('../../middlewares/rbac.middleware');
const { uploadProductImage, uploadProductDatasheet } = require('../../config/multer');
const datasheetService = require('./productDatasheet.service');
const asyncHandler = require('../../utils/asyncHandler');
const { success } = require('../../utils/response');

const router = express.Router();

router.get('/featured', getFeaturedProducts);

router.use(authenticate);

// The datasheet is set only by its own upload/remove endpoints below — never by a
// product create/save (the form holds the product as loaded, so a save could write
// back a removed file, and a crafted request could point it at any URL).
const withoutDatasheet = (req, res, next) => { if (req.body) delete req.body.datasheet; next(); };

router.get('/spec-sources',                 authorize('products:read'),  getSpecSources);
router.get('/categories',                   authorize('products:read'),  getCategories);
router.get('/',                             authorize('products:read'),  getProducts);
router.post('/',                            authorize('products:write'), withoutDatasheet, createProduct);
router.get('/:id',                          authorize('products:read'),  getProductById);
router.put('/:id',                          authorize('products:write'), withoutDatasheet, updateProduct);
router.patch('/:id/status',                 authorize('products:write'), updateProductStatus);
router.delete('/:id',                       authorize('products:write'), deleteProduct);

// Image management
router.post('/:id/images',                          authorize('products:write'), uploadProductImage.single('image'), addProductImage);
router.delete('/:id/images/:fileName',              authorize('products:write'), deleteProductImage);
router.patch('/:id/images/:fileName/primary',       authorize('products:write'), setPrimaryImage);

// Datasheet (PDF) — one per product, downloadable on the website product page
router.post('/:id/datasheet', authorize('products:write'), uploadProductDatasheet.single('datasheet'),
  asyncHandler(async (req, res) => success(res, await datasheetService.setDatasheet(req.params.id, req.file), 'Datasheet uploaded')));
router.delete('/:id/datasheet', authorize('products:write'),
  asyncHandler(async (req, res) => success(res, await datasheetService.removeDatasheet(req.params.id), 'Datasheet removed')));

module.exports = router;