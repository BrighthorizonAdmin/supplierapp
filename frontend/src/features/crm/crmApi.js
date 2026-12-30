// Buvvas CRM API calls (all under /api/crm). Uses the app's existing axios instance as-is.
import api from '../../services/api';

const d = (r) => r.data.data;

export const crmApi = {
  users: () => api.get('/crm/users').then(d),
  activityList: (days) => api.get(`/crm/activity-list?days=${days}`).then(d),
  insights: () => api.get('/crm/insights').then(d),

  masters: () => api.get('/crm/masters').then(d),
  // City / State Excel: template download and import (apply=false only checks the file)
  geoTemplate: (kind) => api.get(`/crm/masters-geo/${kind}/template`, { responseType: 'blob' }).then((r) => {
    const url = URL.createObjectURL(r.data); const a = document.createElement('a');
    a.href = url; a.download = `${kind === 'city' ? 'City' : 'State'}_master_template.xlsx`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }),
  geoImport: (kind, file, apply) => { const f = new FormData(); f.append('file', file); return api.post(`/crm/masters-geo/${kind}/import`, f, { params: apply ? { apply: 1 } : {}, headers: { 'Content-Type': 'multipart/form-data' } }).then(d); },
  prosTemplate: (partner) => api.get('/crm/prospects-import/template', { params: partner ? { partner: 1 } : {}, responseType: 'blob' }).then((r) => {
    const url = URL.createObjectURL(r.data); const a = document.createElement('a');
    a.href = url; a.download = partner ? 'Partner_master_template.xlsx' : 'Prospect_master_template.xlsx'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }),
  prosImport: (file, apply, partner) => { const f = new FormData(); f.append('file', file); return api.post('/crm/prospects-import', f, { params: { ...(apply ? { apply: 1 } : {}), ...(partner ? { partner: 1 } : {}) }, headers: { 'Content-Type': 'multipart/form-data' } }).then(d); },
  renameMaster: (category, from, to) => api.post(`/crm/masters/${encodeURIComponent(category)}/rename`, { from, to }).then(d),
  saveMaster: (category, values) => api.put(`/crm/masters/${encodeURIComponent(category)}`, { values }).then(d),
  setSalespersonTeam: (userId, team) => api.put(`/crm/masters/salesperson-team/${userId}`, { team }).then(d),
  assignment: () => api.get('/crm/assignment').then(d),
  setAssignment: (body) => api.put('/crm/assignment', body).then(d),
  targets: (month) => api.get('/crm/targets', { params: { month } }).then(d),
  setTarget: (month, userId, amount) => api.put(`/crm/targets/${month}/${userId}`, { amount }).then(d),
  targetReport: (month) => api.get('/crm/targets-report', { params: { month } }).then(d),
  personYear: (userId, year) => api.get(`/crm/targets-person/${userId}`, { params: { year } }).then(d),

  saveCity: (body) => api.post('/crm/masters-city', body).then(d),
  saveState: (body) => api.post('/crm/masters-state', body).then(d),
  cityInfo: () => api.get('/crm/masters-city-info').then(d),
  removeCity: (name) => api.delete(`/crm/masters-city/${encodeURIComponent(name)}`).then(d),
  setPeople: (list, ids) => api.put(`/crm/masters-people/${list}`, { ids }).then(d),
  peopleRoles: () => api.get('/crm/masters-people-roles').then(d),
  inactivePeople: () => api.get('/crm/masters-people-inactive').then(d),
  updatePerson: (id, body) => api.put(`/crm/masters-people-user/${id}`, body).then(d),
  createPerson: (list, body) => api.post(`/crm/masters-people/${list}/user`, body).then(d),

  prospects: (params) => api.get('/crm/prospects', { params }).then(d),
  checkProspect: (params) => api.get('/crm/prospects-check', { params }).then(d),
  createProspect: (body) => api.post('/crm/prospects', body).then(d),
  updateProspect: (id, body) => api.put(`/crm/prospects/${id}`, body).then(d),
  mergeProspects: (keep, ids) => api.post('/crm/prospects-merge', { keep, ids }).then(d),

  leads: () => api.get('/crm/leads').then(d),
  freshLeads: (since) => api.get('/crm/leads-fresh', { params: { since } }).then(d),
  nextLeadCode: () => api.get('/crm/leads-next-code').then(d),
  lead: (id) => api.get(`/crm/leads/${id}`).then(d),
  similar: (id) => api.get(`/crm/leads/${id}/similar`).then(d),
  createLead: (body) => api.post('/crm/leads', body).then(d),
  importLeads: (rows) => api.post('/crm/leads/import', { rows }).then(d),
  updateLead: (id, body) => api.patch(`/crm/leads/${id}`, body).then(d),
  addTimeline: (id, body) => api.post(`/crm/leads/${id}/timeline`, body).then(d),
  addActivity: (id, body) => api.post(`/crm/leads/${id}/activities`, body).then(d),
  editActivity: (id, aid, body) => api.put(`/crm/leads/${id}/activities/${aid}`, body).then(d),
  doneActivity: (id, aid) => api.patch(`/crm/leads/${id}/activities/${aid}/done`).then(d),
  markLost: (id, body) => api.patch(`/crm/leads/${id}/lost`, body).then(d),
  restore: (id) => api.patch(`/crm/leads/${id}/restore`).then(d),
  archive: (id, archived) => api.patch(`/crm/leads/${id}/archive`, { archived }).then(d),
  duplicate: (id) => api.post(`/crm/leads/${id}/duplicate`).then(d),
  mergeSelected: (body) => api.post('/crm/leads-merge', body).then(d),
  merge: (id) => api.post(`/crm/leads/${id}/merge`).then(d),
  convertCandidates: (id) => api.get(`/crm/leads/${id}/convert`).then(d),
  convert: (id, body) => api.post(`/crm/leads/${id}/convert`, body).then(d),

  opps: () => api.get('/crm/opps').then(d),
  createOpp: (body) => api.post('/crm/opps', body).then(d),
  oppDuplicate: (params) => api.get('/crm/opps-duplicate', { params }).then(d),
  oppSnooze: (id) => api.post(`/crm/opps/${id}/snooze`).then(d),
  oppAccess: (id, kind) => api.post(`/crm/opps/${id}/access`, { kind }).then(d),
  opp: (id) => api.get(`/crm/opps/${id}`).then(d),
  updateOpp: (id, body) => api.patch(`/crm/opps/${id}`, body).then(d),
  oppLost: (id, body) => api.patch(`/crm/opps/${id}/lost`, body).then(d),
  oppRestore: (id) => api.patch(`/crm/opps/${id}/restore`).then(d),
  oppTag: (id, userId, handover) => api.post(`/crm/opps/${id}/tag`, { userId, handover }).then(d),
  oppHandoverReply: (id, accept, note) => api.post(`/crm/opps/${id}/handover-reply`, { accept, note }).then(d),
  oppTimeline: (id, body) => api.post(`/crm/opps/${id}/timeline`, body).then(d),
  oppAddActivity: (id, body) => api.post(`/crm/opps/${id}/activities`, body).then(d),
  oppEditActivity: (id, aid, body) => api.put(`/crm/opps/${id}/activities/${aid}`, body).then(d),
  oppDoneActivity: (id, aid) => api.patch(`/crm/opps/${id}/activities/${aid}/done`).then(d),

  // quotation masters (the CRM's own products, price lists and templates)
  products: () => api.get('/crm/products').then(d),
  createProduct: (body) => api.post('/crm/products', body).then(d),
  updateProduct: (id, body) => api.put(`/crm/products/${id}`, body).then(d),
  removeProduct: (id) => api.delete(`/crm/products/${id}`).then(d),
  priceLists: () => api.get('/crm/pricelists').then(d),
  createPriceList: (body) => api.post('/crm/pricelists', body).then(d),
  updatePriceList: (id, body) => api.put(`/crm/pricelists/${id}`, body).then(d),
  removePriceList: (id) => api.delete(`/crm/pricelists/${id}`).then(d),
  templates: () => api.get('/crm/quote-templates').then(d),
  createTemplate: (body) => api.post('/crm/quote-templates', body).then(d),
  updateTemplate: (id, body) => api.put(`/crm/quote-templates/${id}`, body).then(d),
  removeTemplate: (id) => api.delete(`/crm/quote-templates/${id}`).then(d),

  // quotations and invoices (CRM only)
  quotes: (params) => api.get('/crm/quotes', { params }).then(d),
  quoteDefaults: (opp) => api.get('/crm/quotes-defaults', { params: { opp } }).then(d),
  quote: (id) => api.get(`/crm/quotes/${id}`).then(d),
  createQuote: (body) => api.post('/crm/quotes', body).then(d),
  updateQuote: (id, body) => api.patch(`/crm/quotes/${id}`, body).then(d),
  quoteStage: (id, stage, remark) => api.patch(`/crm/quotes/${id}/stage`, { stage, remark }).then(d),
  quoteActivity: (id, body) => api.post(`/crm/quotes/${id}/activities`, body).then(d),
  quoteActivityDone: (id, aid) => api.patch(`/crm/quotes/${id}/activities/${aid}/done`).then(d),
  quoteFollower: (id, userId, add) => (add ? api.post(`/crm/quotes/${id}/followers`, { userId }) : api.delete(`/crm/quotes/${id}/followers`, { data: { userId } })).then(d),
  invoiceActivity: (id, body) => api.post(`/crm/invoices/${id}/activities`, body).then(d),
  invoiceActivityDone: (id, aid) => api.patch(`/crm/invoices/${id}/activities/${aid}/done`).then(d),
  invoiceFollower: (id, userId, add) => (add ? api.post(`/crm/invoices/${id}/followers`, { userId }) : api.delete(`/crm/invoices/${id}/followers`, { data: { userId } })).then(d),
  cancelQuote: (id, body) => api.patch(`/crm/quotes/${id}/cancel`, body || {}).then(d),
  reviseQuote: (id) => api.patch(`/crm/quotes/${id}/revise`).then(d),
  quoteApproval: (id, approve, note) => api.post(`/crm/quotes/${id}/approval`, { approve, note }).then(d),
  quoteRules: () => api.get('/crm/quote-rules').then(d),
  setQuoteRules: (body) => api.put('/crm/quote-rules', body).then(d),
  draftQuote: (id) => api.patch(`/crm/quotes/${id}/draft`).then(d),
  sendQuote: (id, body) => api.post(`/crm/quotes/${id}/send`, body).then(d),
  quoteNote: (id, text) => api.post(`/crm/quotes/${id}/timeline`, { text }).then(d),
  createInvoice: (quoteId, body) => api.post(`/crm/quotes/${quoteId}/invoice`, body || {}).then(d),
  invoices: (params) => api.get('/crm/invoices', { params }).then(d),
  invoice: (id) => api.get(`/crm/invoices/${id}`).then(d),
  updateInvoice: (id, body) => api.patch(`/crm/invoices/${id}`, body).then(d),
  invoiceAction: (id, action, body) => api.patch(`/crm/invoices/${id}/${action}`, body || {}).then(d),
  sendInvoice: (id, body) => api.post(`/crm/invoices/${id}/send`, body).then(d),
  invoiceNote: (id, text) => api.post(`/crm/invoices/${id}/timeline`, { text }).then(d),
};

// Same input rules as the server: phone / mobile = numbers only (6–15 digits, + spaces - allowed); email = a real address.
export const phoneOk = (v) => { if (!v) return true; const n = String(v).replace(/\D/g, '').length; return /^[+\d\s\-().]+$/.test(String(v)) && n >= 6 && n <= 15; };
export const emailOk = (v) => !v || /^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i.test(String(v).trim());
// GSTIN: 2-digit state code + PAN + entity number + Z + check character (15 characters)
export const gstOk = (v) => !v || /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(v).trim().toUpperCase());
export const GST_HINT = 'Enter a valid 15-character GSTIN, for example 36AAKCS1209L1Z4';
// one or more emails separated by , or ;
export const emailsOk = (v) => String(v || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean).every((e) => emailOk(e));
export const PHONE_HINT = 'Numbers only (6 to 15 digits; +, spaces and - are allowed)';
export const EMAIL_HINT = 'Enter a valid email, for example name@company.com';
// keep only characters a phone number can have while typing
export const phoneChars = (v) => String(v || '').replace(/[^\d+\s\-()]/g, '');

// Message to show for a failed call (the app's interceptor already toasts 403 / 5xx).
export const errMsg = (e, fallback = 'Something went wrong') => e?.response?.data?.message || fallback;
export const isQuietError = (e) => {
  const s = e?.response?.status;
  return e?.name === 'CanceledError' || (s && s !== 400 && s !== 404 && s !== 409);
};
