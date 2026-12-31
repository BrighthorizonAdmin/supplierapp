const express = require('express');
const ctrl    = require('./invoice.controller');

const { authenticate }  = require('../../middlewares/auth.middleware');
const { authorize, hasPermission } = require('../../middlewares/rbac.middleware');
const { error }         = require('../../utils/response');
const { isTopAdmin }    = require('../../utils/permissions');

const router = express.Router();
router.use(authenticate);

const isInvoiceAdmin = (user) => isTopAdmin(user) && hasPermission(user.permissions, 'invoices:write');

// Super Admin and Master Admin
const superAdminOnly = (req, res, next) => {
  if (isInvoiceAdmin(req.user)) return next();
  return error(res, 'Only Super Admin can do this on a generated invoice', 403);
};

// The Serials & Invoices screen reads invoices without needing the Sales menu's permission
const canRead = (req, res, next) => (
  hasPermission(req.user?.permissions, 'serials:manage') ? next() : authorize('invoices:read')(req, res, next)
);
// Cancelling or deleting an invoice: Super Admin, Master Admin and the Serial Manager role
const canManage = (req, res, next) => (
  isInvoiceAdmin(req.user) ? next() : authorize('serials:manage')(req, res, next)
);

router.get   ('/',           canRead,   ctrl.getInvoices);
router.get   ('/history',    canRead,   ctrl.getInvoiceHistory); // before /:id
router.get   ('/customers',  authorize('invoices:read'),   ctrl.getInvoiceCustomers); // before /:id
router.post  ('/customers',  authorize('invoices:write'),  ctrl.createInvoiceCustomer);
router.get   ('/statement/parties', authorize('invoices:read'), ctrl.getStatementParties); // party ledger — before /:id
router.get   ('/statement',  authorize('invoices:read'),   ctrl.getStatement);
router.get   ('/:id',        canRead,   ctrl.getInvoiceById);
router.post  ('/',           authorize('invoices:write'),  ctrl.createInvoice);
router.put   ('/:id',        authorize('invoices:write'),  ctrl.updateInvoice);
router.patch ('/:id/issue',   authorize('invoices:write'),  ctrl.issueInvoice);
router.patch ('/:id/cancel',  canManage,  ctrl.cancelInvoice);
router.patch ('/:id/serials', authorize('invoices:write'),  ctrl.saveSerialNumbers);
router.delete('/:id',         canManage,  ctrl.deleteInvoice);

// Receive Payment: later payment adjusted against the same invoice (non-order invoices)
router.post  ('/:id/receipts', authorize('invoices:write'), ctrl.receivePayment);
router.patch ('/:id/receipts/:receiptId/reverse', superAdminOnly, ctrl.reversePayment);

// Already generated invoices: the full edit form is Super Admin / Master Admin only;
// swapping serials and taking products off belongs to the Serials & Invoices screen
router.put   ('/:id/manage',       superAdminOnly, ctrl.manageEditInvoice);
router.put   ('/:id/manage/lines', authorize('serials:manage'), ctrl.manageInvoiceLines);
router.delete('/:id/manage',       canManage,      ctrl.manageDeleteInvoice);

module.exports = router;