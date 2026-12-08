// Buvvas CRM API calls (all under /api/crm). Uses the app's existing axios instance as-is.
import api from '../../services/api';

const d = (r) => r.data.data;

export const crmApi = {
  users: () => api.get('/crm/users').then(d),
  insights: () => api.get('/crm/insights').then(d),

  masters: () => api.get('/crm/masters').then(d),
  saveMaster: (category, values) => api.put(`/crm/masters/${encodeURIComponent(category)}`, { values }).then(d),
  setSalespersonTeam: (userId, team) => api.put(`/crm/masters/salesperson-team/${userId}`, { team }).then(d),

  prospects: (params) => api.get('/crm/prospects', { params }).then(d),
  createProspect: (body) => api.post('/crm/prospects', body).then(d),
  updateProspect: (id, body) => api.put(`/crm/prospects/${id}`, body).then(d),

  leads: () => api.get('/crm/leads').then(d),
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
  oppTimeline: (id, body) => api.post(`/crm/opps/${id}/timeline`, body).then(d),
  oppAddActivity: (id, body) => api.post(`/crm/opps/${id}/activities`, body).then(d),
  oppEditActivity: (id, aid, body) => api.put(`/crm/opps/${id}/activities/${aid}`, body).then(d),
  oppDoneActivity: (id, aid) => api.patch(`/crm/opps/${id}/activities/${aid}/done`).then(d),
};

// Message to show for a failed call (the app's interceptor already toasts 403 / 5xx).
export const errMsg = (e, fallback = 'Something went wrong') => e?.response?.data?.message || fallback;
export const isQuietError = (e) => {
  const s = e?.response?.status;
  return e?.name === 'CanceledError' || (s && s !== 400 && s !== 404 && s !== 409);
};
