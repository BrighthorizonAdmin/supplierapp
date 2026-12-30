const invoiceService = require('./invoice.service');
const invoiceHistory = require('./invoiceHistory.service');
const invoiceCustomers = require('./invoiceCustomer.service');
const asyncHandler   = require('../../utils/asyncHandler');
const { success, paginated } = require('../../utils/response');

const getInvoices     = asyncHandler(async (req, res) => {
  const { data, pagination } = await invoiceService.getInvoices(req.query);
  return paginated(res, data, pagination, 'Invoices fetched');
});
const getInvoiceById  = asyncHandler(async (req, res) => {
  const inv = await invoiceService.getInvoiceById(req.params.id);
  return success(res, inv, 'Invoice fetched');
});
const createInvoice   = asyncHandler(async (req, res) => {
  const inv = await invoiceService.createInvoice(req.body, req.user);
  return success(res, inv, 'Invoice created', 201);
});
const updateInvoice   = asyncHandler(async (req, res) => {
  const inv = await invoiceService.updateInvoice(req.params.id, req.body, req.user);
  return success(res, inv, 'Invoice updated');
});
const issueInvoice    = asyncHandler(async (req, res) => {
  const inv = await invoiceService.issueInvoice(req.params.id, req.user);
  return success(res, inv, 'Invoice issued');
});
const cancelInvoice   = asyncHandler(async (req, res) => {
  const inv = await invoiceService.cancelInvoice(req.params.id, req.user);
  return success(res, inv, 'Invoice cancelled');
});
const deleteInvoice   = asyncHandler(async (req, res) => {
  await invoiceService.deleteInvoice(req.params.id, req.user);
  return success(res, null, 'Invoice deleted');
});
const saveSerialNumbers = asyncHandler(async (req, res) => {
  const inv = await invoiceService.saveSerialNumbers(req.params.id, req.body.lineSerials, req.user);
  return success(res, inv, 'Serial numbers saved');
});

const getInvoiceHistory = asyncHandler(async (req, res) => {
  const { data, pagination } = await invoiceHistory.list(req.query);
  return paginated(res, data, pagination, 'Invoice history fetched');
});

const getInvoiceCustomers = asyncHandler(async (req, res) => success(res, await invoiceCustomers.list(), 'Customers fetched'));
const createInvoiceCustomer = asyncHandler(async (req, res) => success(res, await invoiceCustomers.create(req.body), 'Party added', 201));

const manageEditInvoice = asyncHandler(async (req, res) => {
  const inv = await invoiceService.manageEditInvoice(req.params.id, req.body, req.user);
  return success(res, inv, 'Invoice updated');
});
const manageInvoiceLines = asyncHandler(async (req, res) => {
  const inv = await invoiceService.manageInvoiceLines(req.params.id, req.body, req.user);
  return success(res, inv, 'Invoice updated');
});
const manageDeleteInvoice = asyncHandler(async (req, res) => {
  await invoiceService.manageDeleteInvoice(req.params.id, req.user);
  return success(res, null, 'Invoice deleted');
});

// Receive Payment (adjust a later payment against the same invoice) + party ledger
const invoiceReceipts  = require('./invoiceReceipt.service');
const invoiceStatement = require('./invoiceStatement.service');
const receivePayment = asyncHandler(async (req, res) => {
  const inv = await invoiceReceipts.receivePayment(req.params.id, req.body, req.user);
  return success(res, inv, 'Payment recorded');
});
const reversePayment = asyncHandler(async (req, res) => {
  const inv = await invoiceReceipts.reversePayment(req.params.id, req.params.receiptId, req.body, req.user);
  return success(res, inv, 'Payment reversed');
});
const getStatementParties = asyncHandler(async (req, res) => {
  const data = await invoiceStatement.getParties(req.query);
  return success(res, data, 'Parties fetched');
});
const getStatement = asyncHandler(async (req, res) => {
  const data = await invoiceStatement.getStatement(req.query);
  return success(res, data, 'Statement fetched');
});

module.exports = {
  getInvoices, getInvoiceById, createInvoice, updateInvoice, issueInvoice, cancelInvoice, deleteInvoice, saveSerialNumbers,
  manageEditInvoice, manageInvoiceLines, manageDeleteInvoice, getInvoiceHistory, getInvoiceCustomers, createInvoiceCustomer,
  receivePayment, reversePayment, getStatementParties, getStatement,
};