const express = require('express');
const router = express.Router();
const DispatchedUnit = require('./model/DispatchedUnit.model');
const asyncHandler = require('../../utils/asyncHandler');
const { authenticate } = require('../../middlewares/auth.middleware');
const { authorize } = require('../../middlewares/rbac.middleware');
const { isTopAdmin } = require('../../utils/permissions');
const { success, error } = require('../../utils/response');
const { AppError } = require('../../middlewares/error.middleware');
const { addMonths, isPast } = require('date-fns');

// GET /api/dispatched-units/lookup?serial=SN-XXX
router.get('/lookup', authenticate, asyncHandler(async (req, res) => {
  const serial = (req.query.serial || '').trim().toUpperCase();
  if (!serial) throw new AppError('Serial number is required', 400);

  const unit = await DispatchedUnit.findOne({ serialNumber: serial })
    .populate('productId', 'name category brand sku warrantyPeriod basePrice')
    .populate('dealerId', 'businessName dealerCode phone email address')
    .populate('invoiceId', 'invoiceNumber invoiceDate totalAmount')
    .populate('orderId', 'orderNumber')
    .lean();

  if (!unit) throw new AppError('No product found for this serial number', 404);

  const parseWarrantyMonths = (period = '') => {
    const m = (period || '').toLowerCase().trim().match(/^(\d+)\s*(month|year)/);
    if (!m) return 0;
    const n = parseInt(m[1], 10);
    return m[2].startsWith('year') ? n * 12 : n;
  };
  const warrantyMonths = unit.warrantyMonths || parseWarrantyMonths(unit.productId?.warrantyPeriod);
  const dispatchedAt = unit.dispatchedAt;
  const warrantyExpiresAt = warrantyMonths > 0 ? addMonths(new Date(dispatchedAt), warrantyMonths) : null;
  const isWarrantyValid = warrantyExpiresAt ? !isPast(warrantyExpiresAt) : false;

  return success(res, {
    ...unit,
    warrantyMonths,
    warrantyExpiresAt,
    isWarrantyValid,
  }, 'Dispatched unit found');
}));

// GET /api/dispatched-units/find?q=  (Serials & Invoices screen)
// q is a serial number or an invoice number. Returns one of:
//   { type: 'serial', unit }      the serial exists (in stock, or on an invoice / order)
//   { type: 'invoice', invoice }  an invoice has exactly this number
//   { type: 'none', deleted, serials, invoices }  no exact match, with a few close ones
router.get('/find', authenticate, authorize('serials:manage'), asyncHandler(async (req, res) => {
  const Invoice = require('../payments/model/Invoice.model');
  const q = String(req.query.q || '').trim();
  if (!q) throw new AppError('Enter a serial number or an invoice number', 400);
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exact = new RegExp(`^\\s*${escaped}\\s*$`, 'i');
  const part = new RegExp(escaped, 'i');
  const INVOICE_FIELDS = 'invoiceNumber invoiceDate partyName partyPhone status totalAmount';
  const supplierInvoice = { lineItems: { $exists: true } }; // dealer-app order invoices have none

  const unit = await DispatchedUnit.findOne({ serialNumber: q.toUpperCase() })
    .select('serialNumber productId productName status isDeleted invoiceId invoiceNumber orderId dealerId dispatchedAt')
    .populate('productId', 'name sku category')
    .populate('invoiceId', INVOICE_FIELDS)
    .populate('orderId', 'orderNumber')
    .populate('dealerId', 'businessName')
    .lean();
  if (unit && !unit.isDeleted && (unit.status === 'in_stock' || unit.invoiceId)) return success(res, { type: 'serial', unit }, 'Serial number found');

  // Written on an invoice, but without a (linked) serial record of its own
  const holder = await Invoice.findOne({ 'lineItems.serialNumbers': exact, status: { $ne: 'cancelled' } })
    .select(`${INVOICE_FIELDS} lineItems.productName lineItems.serialNumbers`).sort({ invoiceDate: -1 }).lean();
  if (holder) {
    const { lineItems, ...invoiceId } = holder;
    const line = lineItems.find((li) => (li.serialNumbers || []).some((s) => exact.test(s)));
    return success(res, { type: 'serial', unit: { ...unit, serialNumber: q.toUpperCase(), productName: line?.productName, status: 'dispatched', invoiceId } }, 'Serial number found');
  }
  if (unit && !unit.isDeleted) return success(res, { type: 'serial', unit }, 'Serial number found');

  const invoice = await Invoice.findOne({ ...supplierInvoice, invoiceNumber: exact }).select('invoiceNumber').lean();
  if (invoice) return success(res, { type: 'invoice', invoice }, 'Invoice found');

  const [serials, invoices] = await Promise.all([
    DispatchedUnit.find({ serialNumber: part, isDeleted: { $ne: true } }).select('serialNumber').sort({ serialNumber: 1 }).limit(8).lean(),
    Invoice.find({ ...supplierInvoice, invoiceNumber: part }).select('invoiceNumber partyName').sort({ invoiceDate: -1 }).limit(8).lean(),
  ]);
  return success(res, { type: 'none', deleted: Boolean(unit?.isDeleted), serials, invoices }, 'Nothing found');
}));

// POST /api/dispatched-units/add  { serialNumber, productId, invoiceNumber? }
// Registers a new serial: onto that invoice, or into stock when no invoice is given.
// Super Admin and Master Admin only.
router.post('/add', authenticate, authorize('serials:manage'), asyncHandler(async (req, res) => {
  if (!isTopAdmin(req.user)) return error(res, 'Only Super Admin can add serial numbers', 403);
  const { addSerial } = require('../payments/invoice.service');
  const data = await addSerial(req.body, req.user);
  return success(res, data, data.invoice ? `Serial number added to invoice ${data.invoice.invoiceNumber}` : 'Serial number added to stock', 201);
}));

// GET /api/dispatched-units/for-order?orderId=xxx  (fetch serials already assigned to an order)
router.get('/for-order', authenticate, asyncHandler(async (req, res) => {
  const { orderId } = req.query;
  if (!orderId) throw new AppError('orderId is required', 400);
  const units = await DispatchedUnit.find({ orderId, status: 'dispatched' })
    .select('serialNumber productId')
    .sort({ createdAt: 1 })
    .lean();
  return success(res, units, 'Order serial numbers fetched');
}));

// GET /api/dispatched-units/in-stock?productId=xxx  (fetch in-stock serials for a product)
router.get('/in-stock', authenticate, asyncHandler(async (req, res) => {
  const { productId } = req.query;
  if (!productId) throw new AppError('productId is required', 400);
  const units = await DispatchedUnit.find({ productId, status: 'in_stock', isDeleted: { $ne: true } })
    .select('serialNumber dispatchedAt')
    .sort({ createdAt: 1 })
    .lean();
  return success(res, units, 'In-stock serial numbers fetched');
}));

router.get('/All-Serials', authenticate, asyncHandler(async (req, res) => {
  const { productId } = req.query;
  if (!productId) throw new AppError('productId is required', 400);
  const units = await DispatchedUnit.find({ productId,isDeleted: { $ne: true } })
    .select('serialNumber createdAt invoiceId invoiceNumber status')
    .populate('invoiceId', 'invoiceNumber')
    .sort({ createdAt: 1 })
    .lean();
  return success(res, units, 'Serial numbers fetched');
}));

// GET /api/dispatched-units?invoiceId=xxx  (list all units for an invoice)
router.get('/', authenticate, asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.invoiceId) filter.invoiceId = req.query.invoiceId;
  if (req.query.dealerId)  filter.dealerId  = req.query.dealerId;
  const units = await DispatchedUnit.find(filter)
    .populate('productId', 'name category brand')
    .populate('dealerId', 'businessName dealerCode')
    .sort({ createdAt: -1 })
    .lean();
  return success(res, units, 'Dispatched units fetched');
}));

module.exports = router;
