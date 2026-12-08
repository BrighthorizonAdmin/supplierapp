const productService = require('./product.service');
const asyncHandler = require('../../utils/asyncHandler');
const { success, paginated } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');
const { SERVER_URL } = require('../../config/env');

const buildImageUrl = (url, req) => {
  if (!url) return url;
  if (url.startsWith('http')) return url;
  const base = SERVER_URL.replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}`;
  const urlPath = `/${url.replace(/^\/+/, '')}`;
  return `${base}${urlPath}`;
};

const rewriteImages = (product, req) => {
  if (!product) return product;
  if (product.images) {
    product.images = product.images.map(img => ({ ...img, url: buildImageUrl(img.url, req) }));
  }
  return product;
};

const createProduct = asyncHandler(async (req, res) => {
  const product = await productService.createProduct(req.body, req.user.id);
  return success(res, product, 'Product created', 201);
});

const getProducts = asyncHandler(async (req, res) => {
  const { data, pagination } = await productService.getProducts(req.query);
  return paginated(res, data.map(product => rewriteImages(product, req)), pagination, 'Products fetched');
});

const getFeaturedProducts = asyncHandler(async (req, res) => {
  const products = await productService.getFeaturedProducts();
  return success(res, products.map(product => rewriteImages(product, req)), 'Featured products fetched');
});

const getProductById = asyncHandler(async (req, res) => {
  const product = await productService.getProductById(req.params.id);
  return success(res, rewriteImages(product, req), 'Product fetched');
});

const updateProduct = asyncHandler(async (req, res) => {
  const product = await productService.updateProduct(req.params.id, req.body, req.user.id);
  return success(res, product, 'Product updated');
});

const deleteProduct = asyncHandler(async (req, res) => {
  await productService.deleteProduct(req.params.id, req.user.id);
  return success(res, null, 'Product deactivated');
});

const updateProductStatus = asyncHandler(async (req, res) => {
  const { isActive } = req.body;
  if (typeof isActive !== 'boolean') throw new AppError('isActive must be a boolean', 400);
  const product = await productService.updateProduct(req.params.id, { isActive }, req.user.id);
  return success(res, product, isActive ? 'Product activated' : 'Product deactivated');
});

const addProductImage = asyncHandler(async (req, res) => {
  if (!req.file) throw new AppError('No image uploaded', 400);
  const product = await productService.addProductImage(req.params.id, req.file, req.user.id);
  return success(res, product, 'Image added');
});

const deleteProductImage = asyncHandler(async (req, res) => {
  const product = await productService.deleteProductImage(req.params.id, req.params.fileName, req.user.id);
  return success(res, product, 'Image deleted');
});

const setPrimaryImage = asyncHandler(async (req, res) => {
  const product = await productService.setPrimaryImage(req.params.id, req.params.fileName, req.user.id);
  return success(res, product, 'Primary image updated');
});

const getCategories = asyncHandler(async (req, res) => {
  const categories = await productService.getCategories();
  return success(res, categories, 'Categories fetched');
});

const getSpecSources = asyncHandler(async (req, res) => {
  const data = await productService.getSpecSources({ category: req.query.category, excludeId: req.query.excludeId });
  return success(res, data, 'Specification sources fetched');
});

module.exports = {
  getSpecSources,
  createProduct, getProducts, getFeaturedProducts, getProductById, updateProduct,
  deleteProduct, updateProductStatus, addProductImage, deleteProductImage, setPrimaryImage, getCategories,
};