const express = require('express');
const c = require('./crm.controller');
const { authenticate } = require('../../middlewares/auth.middleware');
const { authorize } = require('../../middlewares/rbac.middleware');

/**
 * Buvvas CRM routes, mounted at /api/crm.
 * Permissions: crm:read (view) and crm:write (create / edit). Super-admin passes automatically.
 */
const router = express.Router();
router.use(authenticate);

const R = authorize('crm:read');
const W = authorize('crm:write');

router.get('/users', R, c.listUsers);
router.get('/insights', R, c.insights);

router.get('/masters', R, c.getMasters);
router.put('/masters/salesperson-team/:userId', W, c.setSalespersonTeam);
router.put('/masters/:category', W, c.updateMaster);

router.get('/prospects', R, c.listProspects);
router.post('/prospects', W, c.createProspect);
router.put('/prospects/:id', W, c.updateProspect);

router.get('/leads', R, c.getLeads);
router.post('/leads', W, c.createLead);
router.post('/leads/import', W, c.importLeads);
router.get('/leads-next-code', R, c.nextLeadCode);
router.post('/leads-merge', W, c.mergeSelected);
router.get('/leads/:id', R, c.getLead);
router.get('/leads/:id/similar', R, c.getSimilar);
router.patch('/leads/:id', W, c.updateLead);
router.post('/leads/:id/timeline', W, c.addTimeline);
router.post('/leads/:id/activities', W, c.addActivity);
router.put('/leads/:id/activities/:activityId', W, c.editActivity);
router.patch('/leads/:id/activities/:activityId/done', W, c.completeActivity);
router.patch('/leads/:id/lost', W, c.markLost);
router.patch('/leads/:id/restore', W, c.restoreLead);
router.patch('/leads/:id/archive', W, c.setArchived);
router.post('/leads/:id/duplicate', W, c.duplicateLead);
router.post('/leads/:id/merge', W, c.mergeLeads);
router.get('/leads/:id/convert', R, c.convertCandidates);
router.post('/leads/:id/convert', W, c.convertLead);

router.get('/opps', R, c.listOpps);
router.post('/opps', W, c.createOpp);
router.get('/opps-duplicate', R, c.oppDupCheck);
router.post('/opps/:id/access', R, c.oppAccess);
router.post('/opps/:id/snooze', W, c.oppSnooze);
router.get('/opps/:id', R, c.getOpp);
router.patch('/opps/:id', W, c.updateOpp);
router.patch('/opps/:id/lost', W, c.oppLost);
router.patch('/opps/:id/restore', W, c.oppRestore);
router.post('/opps/:id/tag', W, c.oppTag);
router.post('/opps/:id/timeline', W, c.oppTimeline);
router.post('/opps/:id/activities', W, c.oppAddActivity);
router.put('/opps/:id/activities/:activityId', W, c.oppEditActivity);
router.patch('/opps/:id/activities/:activityId/done', W, c.oppDoneActivity);

// quotation masters (CRM's own products, price lists and templates)
router.get('/products', R, c.listProducts);
router.post('/products', W, c.createProduct);
router.put('/products/:id', W, c.updateProduct);
router.delete('/products/:id', W, c.removeProduct);
router.get('/pricelists', R, c.listPriceLists);
router.post('/pricelists', W, c.createPriceList);
router.put('/pricelists/:id', W, c.updatePriceList);
router.delete('/pricelists/:id', W, c.removePriceList);
router.get('/quote-templates', R, c.listTemplates);
router.post('/quote-templates', W, c.createTemplate);
router.put('/quote-templates/:id', W, c.updateTemplate);
router.delete('/quote-templates/:id', W, c.removeTemplate);

// quotations (Draft > Quotation > Quotation Sent > Sales Order) and invoices (only from a Sales Order)
router.get('/quotes', R, c.listQuotes);
router.get('/quotes-defaults', R, c.quoteDefaults);
router.post('/quotes', W, c.createQuote);
router.get('/quotes/:id', R, c.getQuote);
router.patch('/quotes/:id', W, c.updateQuote);
router.patch('/quotes/:id/stage', W, c.quoteStage);
router.patch('/quotes/:id/cancel', W, c.cancelQuote);
router.patch('/quotes/:id/draft', W, c.draftQuote);
router.post('/quotes/:id/send', W, c.sendQuote);
router.post('/quotes/:id/timeline', W, c.quoteNote);
router.post('/quotes/:id/invoice', W, c.createInvoice);
router.post('/quotes/:id/activities', W, c.quoteActivity);
router.put('/quotes/:id/activities/:aid', W, c.quoteActivity);
router.patch('/quotes/:id/activities/:aid/done', W, c.quoteActivityDone);
router.post('/quotes/:id/followers', W, c.quoteFollower);
router.delete('/quotes/:id/followers', W, c.quoteFollower);
router.get('/invoices', R, c.listInvoices);
router.get('/invoices/:id', R, c.getInvoice);
router.patch('/invoices/:id', W, c.updateInvoice);
router.patch('/invoices/:id/:action(post|pay|cancel|draft)', W, c.invoiceStatus);
router.post('/invoices/:id/send', W, c.sendInvoice);
router.post('/invoices/:id/timeline', W, c.invoiceNote);
router.post('/invoices/:id/activities', W, c.invoiceActivity);
router.put('/invoices/:id/activities/:aid', W, c.invoiceActivity);
router.patch('/invoices/:id/activities/:aid/done', W, c.invoiceActivityDone);
router.post('/invoices/:id/followers', W, c.invoiceFollower);
router.delete('/invoices/:id/followers', W, c.invoiceFollower);

// start the 'lead not started in 4 minutes' alert when the CRM routes load
require('./crm.watch').startWatcher();

module.exports = router;
