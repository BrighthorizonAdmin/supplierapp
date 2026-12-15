/**
 * The way to change a product's live stock (`currentStockQty`). Stock never goes below
 * zero, and a product already below zero (from before this rule) counts as 0 — so
 * adding one unit always gives at least 1.
 */

// Aggregation expression for the new stock after adding `delta` (may be negative)
const nextStockExpr = (delta) => ({
  $max: [0, { $add: [{ $max: [0, { $ifNull: ['$currentStockQty', 0] }] }, delta] }],
});

/**
 * changeStock(productId, +2) / changeStock(productId, -1, { session })
 *   opening  also add this many to openingStockQty (new units registered)
 * Resolves to the updated product, or null if it doesn't exist.
 */
const changeStock = (productId, delta, { opening = 0, session } = {}) => {
  const Product = require('../modules/products/model/Product.model');
  const set = { currentStockQty: nextStockExpr(Number(delta) || 0) };
  if (opening) set.openingStockQty = { $add: [{ $ifNull: ['$openingStockQty', 0] }, opening] };
  return Product.findByIdAndUpdate(productId, [{ $set: set }], {
    returnDocument: 'after', updatePipeline: true, ...(session ? { session } : {}),
  });
};

module.exports = { changeStock };
