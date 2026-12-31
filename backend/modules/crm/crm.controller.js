const svc = require('./crm.service');
const opp = require('./crm.opp.service');
const qt = require('./crm.quote.service');
const { insights } = require('./crm.insights');
const { activityList } = require('./crm.activity');
const auto = require('./crm.automation');
const asyncHandler = require('../../utils/asyncHandler');
const { success } = require('../../utils/response');
const { isManager, can } = require('./crm.access');
const { AppError } = require('../../middlewares/error.middleware');

// who is asking (crm.access.who, set by the CRM routes): all = sees everything (super-admin, crm:all, crm:*, *),
// ids = whose records count as "mine" (self, or self + sales team with crm:team)
const me = (req) => req.crmUser || { id: req.user.id, name: req.user.name, all: false, ids: [String(req.user.id)] };
const h = (fn, msg, code) => asyncHandler(async (req, res) => success(res, await fn(req), typeof msg === 'function' ? msg(req) : msg, code));

module.exports = {
  // users (read only) and masters
  listUsers: h(() => svc.listUsers(), 'Users fetched'),
  getMasters: h(() => svc.getMasters(), 'Masters fetched'),
  updateMaster: h((req) => svc.updateMaster(req.params.category, req.body.values, req.user.id), 'Master list saved'),
  renameMaster: h((req) => svc.renameMaster(req.params.category, req.body.from, req.body.to, req.user.id), 'Renamed'),
  // automation settings: round robin on/off, monthly sales targets
  getAssign: h(() => auto.getAssign().then(({ enabled }) => ({ enabled })), 'Lead assignment'),
  setAssign: h((req) => auto.setAssign(req.body, req.user.id), 'Lead assignment saved'),
  // targets: managers see everyone (team managers: their sales team); a salesperson sees only their own
  getTargets: h(async (req) => {
    const u = me(req); const r = await auto.getTargets(req.query.month);
    if (u.all) return r;
    const ids = isManager(u) ? u.ids : [String(u.id)];
    return { ...r, targets: Object.fromEntries(Object.entries(r.targets).filter(([k]) => ids.includes(k))) };
  }, 'Targets fetched'),
  targetReport: h(async (req) => {
    const u = me(req);
    if (!isManager(u)) throw new AppError('Monthly targets are for managers. Your own performance is under Salesperson performance.', 403);
    const r = await auto.targetReport(req.query.month);
    if (u.all) return r;
    const rows = r.rows.filter((x) => u.ids.includes(String(x.user)));
    const T = rows.reduce((a, x) => a + x.target, 0); const A = rows.reduce((a, x) => a + x.achieved, 0);
    return { ...r, rows, total: { target: T, achieved: A, deals: rows.reduce((a, x) => a + x.deals, 0), pct: T > 0 ? Math.round((A / T) * 1000) / 10 : null } };
  }, 'Target report fetched'),
  personYear: h((req) => {
    const u = me(req);
    const ok = u.all || (isManager(u) ? u.ids : [String(u.id)]).includes(String(req.params.userId));
    if (!ok) throw new AppError('You can only see your own performance', 403);
    return auto.personYear(req.params.userId, req.query.year);
  }, 'Performance fetched'),
  setTarget: h((req) => auto.setTarget(req.params.month, req.params.userId, req.body.amount, req.user.id), 'Target saved'),
  setSalespersonTeam: h((req) => svc.setSalespersonTeam(req.params.userId, req.body.team, req.user.id), 'Sales team saved'),
  saveCity: h((req) => svc.saveCity(req.body, req.user.id), 'City saved'),
  saveState: h((req) => svc.saveState(req.body, req.user.id), 'State saved'),
  getCityInfo: h(() => svc.getCityInfo(), 'City details fetched'),
  removeCity: h((req) => svc.removeCity(req.params.name, req.user.id), 'City removed'),
  setPeople: h((req) => svc.setPeople(req.params.list, req.body.ids, req.user.id), 'List saved'),
  peopleRoles: h(() => svc.crmOnlyRoles(), 'Roles fetched'),
  inactivePeople: h(() => svc.listInactivePeople(), 'Inactive people fetched'),
  updatePerson: h((req) => svc.updatePerson(req.params.id, req.body || {}, req.user), 'User saved'),
  createPerson: h((req) => svc.createPerson(req.params.list, req.body || {}, req.user), 'User created'),

  // prospects
  listProspects: h((req) => svc.listProspects(req.query), 'Prospects fetched'),
  checkProspect: h((req) => svc.checkProspect(req.query), 'Checked'),
  createProspect: h((req) => svc.createProspect(req.body, req.user.id), 'Prospect created', 201),
  updateProspect: h((req) => svc.updateProspect(req.params.id, req.body, req.user.id), 'Prospect updated'),
  mergeProspects: h((req) => svc.mergeProspects(req.body, req.user.id), 'Prospects merged'),

  // leads
  getLeads: h((req) => svc.getLeads(me(req)), 'Leads fetched'),
  freshLeads: h((req) => svc.freshLeads(me(req), req.query.since), 'Fresh leads'),
  nextLeadCode: h(() => svc.nextLeadCode(), 'Next lead number'),
  getLead: h((req) => svc.getLeadById(req.params.id, me(req)), 'Lead fetched'),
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
  getSimilar: h((req) => svc.getSimilar(req.params.id, me(req)), 'Similar leads fetched'),
  mergeLeads: h((req) => svc.mergeLeads(req.params.id, me(req)), 'Leads merged'),
  importLeads: h((req) => svc.importLeads(req.body.rows, me(req)), 'Leads imported'),
  mergeSelected: h((req) => svc.mergeSelected(req.body, me(req)), 'Leads merged'),

  // opportunities + convert
  convertCandidates: h((req) => opp.convertCandidates(req.params.id, me(req)), 'Candidates fetched'),
  convertLead: h((req) => opp.convertLead(req.params.id, req.body, me(req)), 'Opportunity created'),
  listOpps: h((req) => opp.listOpps(me(req)), 'Opportunities fetched'),
  getOpp: h((req) => opp.getOpp(req.params.id, me(req)), 'Opportunity fetched'),
  createOpp: h((req) => opp.createOpp(req.body, me(req)), 'Lead saved', 201),
  oppDupCheck: h((req) => opp.dupCheck(req.query), 'Checked'),
  activityList: h((req) => activityList(me(req), { days: req.query.days, leads: can(req.user, 'leads'), opps: can(req.user, 'opps') }), 'Activities fetched'),
  insights: h((req) => insights(me(req)), 'CRM insights'),
  oppSnooze: h((req) => opp.snooze(req.params.id, me(req)), 'Snoozed 7 days'),
  oppAccess: h((req) => opp.accessRequest(req.params.id, req.body.kind, me(req)), 'Request sent'),
  updateOpp: h((req) => opp.updateOpp(req.params.id, req.body, me(req)), 'Opportunity saved'),
  oppLost: h((req) => opp.markLost(req.params.id, req.body, me(req)), 'Opportunity marked as lost'),
  oppRestore: h((req) => opp.restore(req.params.id, me(req)), 'Opportunity restored'),
  oppTag: h((req) => opp.tagUser(req.params.id, req.body.userId, !!req.body.handover, me(req)), 'Saved'),
  oppHandoverReply: h((req) => opp.handoverReply(req.params.id, req.body, me(req)), (req) => (req.body.accept ? 'Hand-over accepted' : 'Hand-over declined')),
  oppTimeline: h((req) => opp.addTimeline(req.params.id, req.body, me(req)), 'Saved to the opportunity'),
  oppAddActivity: h((req) => opp.saveActivity(req.params.id, req.body, me(req)), 'Activity saved'),
  oppEditActivity: h((req) => opp.saveActivity(req.params.id, req.body, me(req), req.params.activityId), 'Activity saved'),
  oppDoneActivity: h((req) => opp.completeActivity(req.params.id, req.params.activityId, me(req)), 'Activity marked done'),

  // quotation masters: products, price lists, quotation templates
  listProducts: h(() => qt.listProducts(), 'Products fetched'),
  createProduct: h((req) => qt.createProduct(req.body, me(req)), 'Product saved', 201),
  updateProduct: h((req) => qt.updateProduct(req.params.id, req.body), 'Product saved'),
  removeProduct: h((req) => qt.removeProduct(req.params.id), 'Product removed'),
  listPriceLists: h(() => qt.listPriceLists(), 'Price lists fetched'),
  createPriceList: h((req) => qt.createPriceList(req.body, me(req)), 'Price list saved', 201),
  updatePriceList: h((req) => qt.updatePriceList(req.params.id, req.body), 'Price list saved'),
  removePriceList: h((req) => qt.removePriceList(req.params.id), 'Price list removed'),
  listTemplates: h(() => qt.listTemplates(), 'Templates fetched'),
  createTemplate: h((req) => qt.createTemplate(req.body, me(req)), 'Template saved', 201),
  updateTemplate: h((req) => qt.updateTemplate(req.params.id, req.body), 'Template saved'),
  removeTemplate: h((req) => qt.removeTemplate(req.params.id), 'Template removed'),

  // quotations
  listQuotes: h((req) => qt.listQuotes(me(req), req.query), 'Quotations fetched'),
  quoteDefaults: h((req) => qt.quoteDefaults(req.query.opp, me(req)), 'New quotation'),
  getQuote: h((req) => qt.getQuote(req.params.id, me(req)), 'Quotation fetched'),
  createQuote: h((req) => qt.createQuote(req.body, me(req)), 'Quotation saved', 201),
  updateQuote: h((req) => qt.updateQuote(req.params.id, req.body, me(req)), 'Quotation saved'),
  quoteStage: h((req) => qt.setStage(req.params.id, req.body.stage, me(req), req.body.remark), 'Stage saved'),
  cancelQuote: h((req) => qt.cancelQuote(req.params.id, me(req), req.body || {}), 'Saved'),
  reviseQuote: h((req) => qt.reviseQuote(req.params.id, me(req)), 'Revision started'),
  quoteApproval: h((req) => qt.decideApproval(req.params.id, req.body || {}, me(req)), (req) => (req.body && req.body.approve ? 'Approved' : 'Rejected')),
  getQuoteRules: h(() => qt.getRules(), 'Quotation rules'),
  setQuoteRules: h((req) => qt.setRules(req.body || {}, me(req)), 'Quotation rules saved'),
  draftQuote: h((req) => qt.draftQuote(req.params.id, me(req)), 'Set to draft'),
  sendQuote: h((req) => qt.sendQuote(req.params.id, req.body, me(req)), 'Saved to the quotation'),
  quoteNote: h((req) => qt.quoteNote(req.params.id, req.body, me(req)), 'Note saved'),
  createInvoice: h((req) => qt.createInvoice(req.params.id, me(req), req.body || {}), 'Invoice created', 201),
  quoteActivity: h((req) => qt.quoteActivity(req.params.id, req.body, me(req), req.params.aid), 'Activity saved'),
  quoteActivityDone: h((req) => qt.quoteActivityDone(req.params.id, req.params.aid, me(req)), 'Activity done'),
  quoteFollower: h((req) => qt.quoteFollower(req.params.id, req.body.userId, req.method !== 'DELETE', me(req)), 'Followers saved'),

  // invoices
  listInvoices: h((req) => qt.listInvoices(me(req), req.query), 'Invoices fetched'),
  getInvoice: h((req) => qt.getInvoice(req.params.id, me(req)), 'Invoice fetched'),
  updateInvoice: h((req) => qt.updateInvoice(req.params.id, req.body, me(req)), 'Invoice saved'),
  invoiceStatus: h((req) => qt.invoiceStatus(req.params.id, req.params.action, req.body, me(req)), 'Invoice saved'),
  sendInvoice: h((req) => qt.sendInvoice(req.params.id, req.body, me(req)), 'Saved to the invoice'),
  invoiceNote: h((req) => qt.invoiceNote(req.params.id, req.body, me(req)), 'Note saved'),
  invoiceActivity: h((req) => qt.invoiceActivity(req.params.id, req.body, me(req), req.params.aid), 'Activity saved'),
  invoiceActivityDone: h((req) => qt.invoiceActivityDone(req.params.id, req.params.aid, me(req)), 'Activity done'),
  invoiceFollower: h((req) => qt.invoiceFollower(req.params.id, req.body.userId, req.method !== 'DELETE', me(req)), 'Followers saved'),
};
