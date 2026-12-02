const svc = require('./crm.service');
const opp = require('./crm.opp.service');
const { insights } = require('./crm.insights');
const asyncHandler = require('../../utils/asyncHandler');
const { success } = require('../../utils/response');

// who is asking; 'all' = may see every opportunity in full (super-admin, crm:all, crm:*, *)
const me = (req) => {
  const roles = [].concat(req.user.role || []);
  const p = req.user.permissions || [];
  return { id: req.user.id, name: req.user.name, all: roles.includes('super-admin') || p.includes('*') || p.includes('crm:all') || p.includes('crm:*') };
};
const h = (fn, msg, code) => asyncHandler(async (req, res) => success(res, await fn(req), typeof msg === 'function' ? msg(req) : msg, code));

module.exports = {
  // users (read only) and masters
  listUsers: h(() => svc.listUsers(), 'Users fetched'),
  getMasters: h(() => svc.getMasters(), 'Masters fetched'),
  updateMaster: h((req) => svc.updateMaster(req.params.category, req.body.values, req.user.id), 'Master list saved'),
  setSalespersonTeam: h((req) => svc.setSalespersonTeam(req.params.userId, req.body.team, req.user.id), 'Sales team saved'),

  // prospects
  listProspects: h((req) => svc.listProspects(req.query), 'Prospects fetched'),
  createProspect: h((req) => svc.createProspect(req.body, req.user.id), 'Prospect created', 201),
  updateProspect: h((req) => svc.updateProspect(req.params.id, req.body), 'Prospect updated'),

  // leads
  getLeads: h(() => svc.getLeads(), 'Leads fetched'),
  nextLeadCode: h(() => svc.nextLeadCode(), 'Next lead number'),
  getLead: h((req) => svc.getLeadById(req.params.id), 'Lead fetched'),
  createLead: h((req) => svc.createLead(req.body, me(req)), 'Lead saved', 201),
  updateLead: h((req) => svc.updateLead(req.params.id, req.body, me(req)), 'Lead saved'),
  addTimeline: h((req) => svc.addTimeline(req.params.id, req.body, me(req)), 'Saved to the lead'),
  addActivity: h((req) => svc.saveActivity(req.params.id, req.body, me(req)), 'Activity saved'),
  editActivity: h((req) => svc.saveActivity(req.params.id, req.body, me(req), req.params.activityId), 'Activity saved'),
  completeActivity: h((req) => svc.completeActivity(req.params.id, req.params.activityId, me(req)), 'Activity marked done'),
  markLost: h((req) => svc.markLost(req.params.id, req.body, me(req)), 'Lead marked as lost'),
  restoreLead: h((req) => svc.restoreLead(req.params.id, me(req)), 'Lead restored'),
  setArchived: h((req) => svc.setArchived(req.params.id, req.body.archived, me(req)), (req) => (req.body.archived ? 'Lead archived' : 'Lead unarchived')),
  duplicateLead: h((req) => svc.duplicateLead(req.params.id, me(req)), 'Lead duplicated', 201),
  getSimilar: h((req) => svc.getSimilar(req.params.id), 'Similar leads fetched'),
  mergeLeads: h((req) => svc.mergeLeads(req.params.id, me(req)), 'Leads merged'),
  importLeads: h((req) => svc.importLeads(req.body.rows, me(req)), 'Leads imported'),
  mergeSelected: h((req) => svc.mergeSelected(req.body, me(req)), 'Leads merged'),

  // opportunities + convert
  convertCandidates: h((req) => opp.convertCandidates(req.params.id), 'Candidates fetched'),
  convertLead: h((req) => opp.convertLead(req.params.id, req.body, me(req)), 'Opportunity created'),
  listOpps: h((req) => opp.listOpps(me(req)), 'Opportunities fetched'),
  getOpp: h((req) => opp.getOpp(req.params.id, me(req)), 'Opportunity fetched'),
  createOpp: h((req) => opp.createOpp(req.body, me(req)), 'Lead saved', 201),
  oppDupCheck: h((req) => opp.dupCheck(req.query), 'Checked'),
  insights: h((req) => insights(me(req)), 'CRM insights'),
  oppSnooze: h((req) => opp.snooze(req.params.id, me(req)), 'Snoozed 7 days'),
  oppAccess: h((req) => opp.accessRequest(req.params.id, req.body.kind, me(req)), 'Request sent'),
  updateOpp: h((req) => opp.updateOpp(req.params.id, req.body, me(req)), 'Opportunity saved'),
  oppLost: h((req) => opp.markLost(req.params.id, req.body, me(req)), 'Opportunity marked as lost'),
  oppRestore: h((req) => opp.restore(req.params.id, me(req)), 'Opportunity restored'),
  oppTag: h((req) => opp.tagUser(req.params.id, req.body.userId, !!req.body.handover, me(req)), 'Saved'),
  oppTimeline: h((req) => opp.addTimeline(req.params.id, req.body, me(req)), 'Saved to the opportunity'),
  oppAddActivity: h((req) => opp.saveActivity(req.params.id, req.body, me(req)), 'Activity saved'),
  oppEditActivity: h((req) => opp.saveActivity(req.params.id, req.body, me(req), req.params.activityId), 'Activity saved'),
  oppDoneActivity: h((req) => opp.completeActivity(req.params.id, req.params.activityId, me(req)), 'Activity marked done'),
};
