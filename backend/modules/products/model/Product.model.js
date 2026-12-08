const mongoose = require('mongoose');

const imageSchema = new mongoose.Schema(
  {
    fileName:  { type: String },
    filePath:  { type: String },
    url:       { type: String },
    isPrimary: { type: Boolean, default: false },
    altText:   { type: String, trim: true, maxlength: 250, default: '' },
  },
  { _id: false }
);

// Website SEO for the product page. Blank fields fall back to the product name/description.
const productSeoSchema = new mongoose.Schema(
  {
    metaTitle:       { type: String, trim: true, maxlength: 70, default: '' },
    metaDescription: { type: String, trim: true, maxlength: 320, default: '' },
    h1:              { type: String, trim: true, maxlength: 160, default: '' },
    h2:              { type: String, trim: true, maxlength: 200, default: '' },
  },
  { _id: false }
);

// One row of the website's "Technical specifications" table, e.g.
// { key: 'Print speed', value: '300', unit: 'mm/s' }.
const technicalSpecSchema = new mongoose.Schema(
  {
    key:   { type: String, trim: true, required: true, maxlength: 120 },
    value: { type: String, trim: true, default: '', maxlength: 500 },
    unit:  { type: String, trim: true, default: '', maxlength: 30 },
  },
  { _id: false }
);

const productFaqSchema = new mongoose.Schema(
  {
    question: { type: String, trim: true, required: true, maxlength: 300 },
    answer:   { type: String, trim: true, required: true, maxlength: 3000 },
  },
  { _id: false }
);

// ── Multi-Interface Groups ─────────────────────────────────────────────────
// Each option adds an additionalPrice on top of the product's basePrice.
// e.g. "With MSR" → additionalPrice: 500 means finalPrice = basePrice + 500
// A value of 0 means no extra cost (e.g. "Without MSR").
// effectivePrice = basePrice + sum of all selected option additionalPrices.
const interfaceOptionSchema = new mongoose.Schema(
  {
    label:           { type: String, required: true, trim: true },
    additionalPrice: { type: Number, required: true, min: 0, default: 0 },
    sku:             { type: String, trim: true },
    isDefault:       { type: Boolean, default: false },
  },
  { _id: false }
);

const interfaceGroupSchema = new mongoose.Schema(
  {
    name:    { type: String, required: true, trim: true },
    options: { type: [interfaceOptionSchema], default: [] },
  },
  { _id: false }
);
// ──────────────────────────────────────────────────────────────────────────

const productSchema = new mongoose.Schema(
  {
    productCode: {
      type: String,
      unique: true,
      uppercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: [true, 'Product name is required'],
      trim: true,
      maxlength: [200, 'Product name cannot exceed 200 characters'],
    },
    description: {
      type: String,
      trim: true,
    },
    aboutProduct: {
      type: String,
      trim: true,
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      trim: true,
    },
    subCategory: {
      type: String,
      trim: true,
    },
    brand: {
      type: String,
      trim: true,
    },
    sku: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      uppercase: true,
    },
    unit: {
      type: String,
      enum: {
        values: ['piece', 'kg', 'litre', 'box', 'dozen', 'metre', 'pack'],
        message: '{VALUE} is not a valid unit',
      },
      default: 'piece',
    },
    basePrice: {
      type: Number,
      required: [true, 'Base price is required'],
      min: [0, 'Price cannot be negative'],
    },
    mrp: {
      type: Number,
      min: [0, 'MRP cannot be negative'],
    },
    // Separate customer-facing price for the public Buvvas Ecommerce storefront.
    // Distinct from basePrice, which is the dealer (B2B) price — dealer-side
    // pricing/order flows must keep using basePrice/pricingTiers, not this.
    buvvasPrice: {
      type: Number,
      min: [0, 'Buvvas price cannot be negative'],
    },
    pricingTiers: {
      standard: { type: Number, min: 0 },
      silver:   { type: Number, min: 0 },
      gold:     { type: Number, min: 0 },
      platinum: { type: Number, min: 0 },
    },
    taxRate: {
      type: Number,
      default: 18,
      min: [0, 'Tax rate cannot be negative'],
    },
    // Optional item discount limits (%) for this product. Empty = use the
    // default from Settings (minItemDiscount / maxItemDiscount).
    minDiscount: { type: Number, default: null, min: [0, 'Min discount cannot be negative'], max: [100, 'Min discount cannot exceed 100%'] },
    maxDiscount: { type: Number, default: null, min: [0, 'Max discount cannot be negative'], max: [100, 'Max discount cannot exceed 100%'] },
    hsnCode: {
      type: String,
      trim: true,
    },
    warrantyPeriod: {
      type: String,
      trim: true,
      default: '',
    },
    moq: {
      type: Number,
      min: [0, 'MOQ cannot be negative'],
    },
    openingStockQty: {
      type: Number,
      default: 0,
      min: 0,
    },
    currentStockQty: {
      type: Number,
      default: 0,
      min: 0,
    },
    openingStockDate: {
      type: Date,
    },
    specifications: {
      weight:     { type: Number, min: 0, default: null }, // in kg — used for shipping weight calculation
      dimensions: { type: String, trim: true },
      color:      { type: String, trim: true },
    },
    images: [imageSchema],

    // ── Datasheet (PDF) ───────────────────────────────────────────────────
    // Uploaded in Drivers & datasheets or the product form; downloadable on the
    // website's product page. One per product (a new upload replaces it).
    datasheet: {
      type: new mongoose.Schema({
        fileName:     { type: String },
        filePath:     { type: String },
        url:          { type: String },
        originalName: { type: String, maxlength: 200 },
        size:         { type: Number },
        uploadedAt:   { type: Date },
      }, { _id: false }),
      default: undefined,
    },

    // ── Drivers ───────────────────────────────────────────────────────────
    // Uploaded in Drivers & datasheets; downloadable on the website's product page.
    drivers: {
      type: [new mongoose.Schema({
        title:        { type: String, required: true, trim: true, maxlength: 120 },
        platform:     { type: String, default: 'Windows' },
        version:      { type: String, trim: true, default: '', maxlength: 40 },
        fileName:     { type: String },
        filePath:     { type: String },
        url:          { type: String },
        originalName: { type: String, maxlength: 200 },
        size:         { type: Number },
        uploadedAt:   { type: Date },
      })],
      default: undefined,
    },

    // ── Interface Groups ──────────────────────────────────────────────────
    // Optional. When present, dealer must select one option per group before
    // adding to cart. effectivePrice = basePrice + sum(selected additionalPrices).
    // e.g. [
    //   { name: "Magnetic Stripe Reader", options: [{label:"Without MSR", additionalPrice:0, isDefault:true}, ...] },
    //   { name: "Second Display",         options: [{label:"No Display",   additionalPrice:0, isDefault:true}, ...] }
    // ]
    interfaceGroups: { type: [interfaceGroupSchema], default: [] },
    // ─────────────────────────────────────────────────────────────────────

    tags: [{ type: String, trim: true, lowercase: true }],

    // ── Website SEO & content ─────────────────────────────────────────────
    seo:  { type: productSeoSchema, default: () => ({}) },
    faqs: { type: [productFaqSchema], default: [] },
    // Shown on the website product page under "Technical specifications".
    // (`specifications` above is the internal weight/dimensions/colour used for shipping.)
    technicalSpecs: { type: [technicalSpecSchema], default: [] },
    isActive: {
      type: Boolean,
      default: true,
    },
    isFeatured: {
      type: Boolean,
      default: false,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Guard: openingStockQty is immutable after creation
productSchema.pre('save', function () {
  if (!this.isNew && this.isModified('openingStockQty')) {
    const err = new Error('openingStockQty cannot be changed after creation');
    err.statusCode = 400;
    err.isOperational = true;
    throw err;
  }
});

// Auto-generate productCode
productSchema.pre('save', async function () {
  if (this.productCode) return;
  const { generateCode } = require('../../../utils/autoCode');
  this.productCode = await generateCode(this.constructor, 'PRD', 'productCode', 'yyyyMM');
});

// Helper: get price for a tier
productSchema.methods.getPriceForTier = function (tier) {
  if (this.pricingTiers && this.pricingTiers[tier]) return this.pricingTiers[tier];
  return this.basePrice;
};

productSchema.index({ category: 1 });
productSchema.index({ isActive: 1 });
productSchema.index({ name: 'text', description: 'text', tags: 'text' });

module.exports = mongoose.model('Product', productSchema);
