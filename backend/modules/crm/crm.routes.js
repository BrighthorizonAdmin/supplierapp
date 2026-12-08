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

// start the 'lead not started in 4 minutes' alert when the CRM routes load
require('./crm.watch').startWatcher();

module.exports = router;
