const express = require('express');
const c = require('./crm.controller');
const { authenticate } = require('../../middlewares/auth.middleware');
const { need, enter, who, isCrmAdmin } = require('./crm.access');
const { AppError } = require('../../middlewares/error.middleware');

/**
 * Buvvas CRM routes, mounted at /api/crm.
 * Access (crm.access.js): old roles use crm:read (view) / crm:write (edit) for everything, as before;
 * roles with per-screen permissions (crm.leads:write …) are checked screen by screen. Super-admin passes automatically.
 */
const router = express.Router();
router.use(authenticate, enter);
// who is asking + whose records they see (own / team / all), once per request
router.use((req, res, next) => { who(req).then((u) => { req.crmUser = u; next(); }, next); });

const R = (req, res, next) => next(); // any CRM user (dropdown data, users, masters)
const W = need(['leads', 'opps', 'masters'], 'write'); // prospects: added from the lead / opportunity forms and Masters
const LR = need('leads'); const LW = need('leads', 'write');
const OR = need('opps'); const OW = need('opps', 'write');
const QR = need('quotes'); const QW = need('quotes', 'write');
const IR = need('invoices'); const IW = need('invoices', 'write');
const PW = need('products', 'write');
const MW = need('masters', 'write');
// creating / editing salespeople and other CRM users: super admin and CRM admin
const SA = (req, res, next) => (isCrmAdmin(req.user) ? next()
  : next(new AppError('Only the super admin or a CRM admin can create or edit salespeople', 403)));
const IMP = need('leads', 'import');
const ARC = need('leads', 'archive');

router.get('/users', R, c.listUsers);
router.get('/insights', R, c.insights);
router.get('/activity-list', LR, c.activityList); // Leads → Group By → Activity (own / team / everyone, by access)

router.get('/masters', R, c.getMasters);
router.put('/masters/salesperson-team/:userId', MW, c.setSalespersonTeam);
router.post('/masters-city', W, c.saveCity); // a new city can be added from the prospect form too
router.post('/masters-state', MW, c.saveState); // add / edit one state (name, GST code, abbreviation)
router.delete('/masters-city/:name', MW, c.removeCity);
router.get('/masters-city-info', R, c.getCityInfo); // STD, district, zone, class, country, ISD, extinct, pincodes per city
// City / State masters from Excel: template download, then import (?apply=1 saves; without it only a preview)
const geo = require('./crm.geo');
const geoUpload = require('multer')({ storage: require('multer').memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }).single('file');
router.get('/masters-geo/:kind/template', R, (req, res, next) => geo.template(req.params.kind).then((buf) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${req.params.kind === 'city' ? 'City' : 'State'}_master_template.xlsx"`);
  res.send(Buffer.from(buf));
}, next));
// City: anyone who can add a city from the forms. State (GST codes): Masters write only, same as editing a state by hand
const GEO = (req, res, next) => (req.params.kind === 'city' ? W : MW)(req, res, next);
router.post('/masters-geo/:kind/import', GEO, geoUpload, (req, res, next) => geo.importGeo(req.params.kind, req.file && req.file.buffer, req.query.apply === '1', req.user.id)
  .then((data) => res.json({ success: true, message: data.applied ? 'Imported' : 'Checked', data }), next));
// Prospect master from Excel: template, then import (?apply=1 saves; without it only a preview)
const prosImp = require('./crm.prospimport');
router.get('/prospects-import/template', R, (req, res, next) => prosImp.template(req.query.partner === '1').then((buf) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${req.query.partner === '1' ? 'Partner' : 'Prospect'}_master_template.xlsx"`);
  res.send(Buffer.from(buf));
}, next));
router.post('/prospects-import', W, geoUpload, (req, res, next) => prosImp.importProspects(req.file && req.file.buffer, req.query.apply === '1', req.user, { partner: req.query.partner === '1' })
  .then((data) => res.json({ success: true, message: data.applied ? 'Imported' : 'Checked', data }), next));
router.put('/masters-people/:list', MW, c.setPeople);
router.get('/masters-people-roles', SA, c.peopleRoles);
router.get('/masters-people-inactive', SA, c.inactivePeople); // Masters → Salesperson: inactive people, to make them active again
router.put('/masters-people-user/:id', SA, c.updatePerson);
router.post('/masters-people/:list/user', SA, c.createPerson); // create the login user right here (super admin / CRM admin)
router.put('/masters/:category', MW, c.updateMaster);
router.post('/masters/:category/rename', MW, c.renameMaster); // edit one value; records using it follow
router.get('/assignment', R, c.getAssign);
router.put('/assignment', MW, c.setAssign);
router.get('/targets', R, c.getTargets);
router.put('/targets/:month/:userId', MW, c.setTarget);
router.get('/targets-report', R, c.targetReport);
router.get('/targets-person/:userId', R, c.personYear);

router.get('/prospects', R, c.listProspects);
router.get('/prospects-check', R, c.checkProspect);
router.post('/prospects', W, c.createProspect);
router.post('/prospects-merge', MW, c.mergeProspects);
router.put('/prospects/:id', W, c.updateProspect);

router.get('/leads', LR, c.getLeads);
router.get('/leads-fresh', LR, c.freshLeads); // ?since=ISO: integration leads for the new-lead pop-up
router.post('/leads', LW, c.createLead);
router.post('/leads/import', IMP, c.importLeads);
router.get('/leads-next-code', LR, c.nextLeadCode);
router.post('/leads-merge', ARC, c.mergeSelected);
router.get('/leads/:id', LR, c.getLead);
router.get('/leads/:id/similar', LR, c.getSimilar);
router.patch('/leads/:id', LW, c.updateLead);
router.post('/leads/:id/timeline', LW, c.addTimeline);
router.post('/leads/:id/activities', LW, c.addActivity);
router.put('/leads/:id/activities/:activityId', LW, c.editActivity);
router.patch('/leads/:id/activities/:activityId/done', LW, c.completeActivity);
router.patch('/leads/:id/lost', LW, c.markLost);
router.patch('/leads/:id/restore', LW, c.restoreLead);
router.patch('/leads/:id/archive', ARC, c.setArchived);
router.post('/leads/:id/duplicate', LW, c.duplicateLead);
router.post('/leads/:id/merge', ARC, c.mergeLeads);
router.get('/leads/:id/convert', LR, OW, c.convertCandidates);
router.post('/leads/:id/convert', LW, OW, c.convertLead);

router.get('/opps', OR, c.listOpps);
router.post('/opps', OW, c.createOpp);
router.get('/opps-duplicate', OR, c.oppDupCheck);
router.post('/opps/:id/access', OR, c.oppAccess);
router.post('/opps/:id/snooze', OW, c.oppSnooze);
router.get('/opps/:id', OR, c.getOpp);
router.patch('/opps/:id', OW, c.updateOpp);
router.patch('/opps/:id/lost', OW, c.oppLost);
router.patch('/opps/:id/restore', OW, c.oppRestore);
router.post('/opps/:id/tag', OW, c.oppTag);
router.post('/opps/:id/handover-reply', OR, c.oppHandoverReply); // the field person may only have view access
router.post('/opps/:id/timeline', OW, c.oppTimeline);
router.post('/opps/:id/activities', OW, c.oppAddActivity);
router.put('/opps/:id/activities/:activityId', OW, c.oppEditActivity);
router.patch('/opps/:id/activities/:activityId/done', OW, c.oppDoneActivity);

// quotation masters (CRM's own products, price lists and templates)
router.get('/products', R, c.listProducts);
router.post('/products', PW, c.createProduct);
router.put('/products/:id', PW, c.updateProduct);
router.delete('/products/:id', PW, c.removeProduct);
router.get('/pricelists', R, c.listPriceLists);
router.post('/pricelists', PW, c.createPriceList);
router.put('/pricelists/:id', PW, c.updatePriceList);
router.delete('/pricelists/:id', PW, c.removePriceList);
router.get('/quote-rules', R, c.getQuoteRules);
router.put('/quote-rules', MW, c.setQuoteRules);
router.get('/quote-templates', R, c.listTemplates);
router.post('/quote-templates', PW, c.createTemplate);
router.put('/quote-templates/:id', PW, c.updateTemplate);
router.delete('/quote-templates/:id', PW, c.removeTemplate);

// quotations (Draft > Quotation > Quotation Sent > Sales Order) and invoices (only from a Sales Order)
router.get('/quotes', QR, c.listQuotes);
router.get('/quotes-defaults', QR, c.quoteDefaults);
router.post('/quotes', QW, c.createQuote);
router.get('/quotes/:id', QR, c.getQuote);
router.patch('/quotes/:id', QW, c.updateQuote);
router.patch('/quotes/:id/stage', QW, c.quoteStage);
router.patch('/quotes/:id/cancel', QW, c.cancelQuote);
router.patch('/quotes/:id/revise', QW, c.reviseQuote);
router.post('/quotes/:id/approval', QW, c.quoteApproval); // managers only (checked in the service)
router.patch('/quotes/:id/draft', QW, c.draftQuote);
router.post('/quotes/:id/send', QW, c.sendQuote);
router.post('/quotes/:id/timeline', QW, c.quoteNote);
router.post('/quotes/:id/invoice', IW, c.createInvoice);
router.post('/quotes/:id/activities', QW, c.quoteActivity);
router.put('/quotes/:id/activities/:aid', QW, c.quoteActivity);
router.patch('/quotes/:id/activities/:aid/done', QW, c.quoteActivityDone);
router.post('/quotes/:id/followers', QW, c.quoteFollower);
router.delete('/quotes/:id/followers', QW, c.quoteFollower);
router.get('/invoices', IR, c.listInvoices);
router.get('/invoices/:id', IR, c.getInvoice);
router.patch('/invoices/:id', IW, c.updateInvoice);
router.patch('/invoices/:id/:action(post|pay|cancel|draft)', IW, c.invoiceStatus);
router.post('/invoices/:id/send', IW, c.sendInvoice);
router.post('/invoices/:id/timeline', IW, c.invoiceNote);
router.post('/invoices/:id/activities', IW, c.invoiceActivity);
router.put('/invoices/:id/activities/:aid', IW, c.invoiceActivity);
router.patch('/invoices/:id/activities/:aid/done', IW, c.invoiceActivityDone);
router.post('/invoices/:id/followers', IW, c.invoiceFollower);
router.delete('/invoices/:id/followers', IW, c.invoiceFollower);

// start the 'lead not started in 4 minutes' alert when the CRM routes load
require('./crm.watch').startWatcher();
// add the 3 ready-made CRM roles if they are missing (never changes existing roles)
require('./crm.access').ensureRoles();
// follow-up reminders and website enquiries → leads, every minute
require('./crm.automation').startAutomation();

module.exports = router;
