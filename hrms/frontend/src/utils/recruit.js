import { createElement } from 'react';
import { getDB } from '../store/store.js';
import { TODAY } from '../data/constants.js';
import { fmtDY, inr } from './format.js';
import { openModal, toast } from './ui.js';
import { downloadHTML, esc, saveResponse } from './docs.js';
import { recruitmentApi } from '../api/services.js';
import { reload } from '../store/sync.js';
import { act } from './act.js';
import { errorText } from '../api/client.js';
import RejectModal from '../components/modals/RejectModal.jsx';

export const REC_STAGES = ['Applied', 'Screening', 'Interview', 'Offer', 'Hired'];
export const REC_TONE = { Applied: 'neu', Screening: 'info', Interview: 'vio', Offer: 'warn', Hired: 'good', Rejected: 'bad' };
export const jobOf = id => getDB().jobs.find(j => j.id === id) || { title: '—', loc: '', dep: '', mgr: '' };
// live openings this person may see (the server already limits a manager to their own); requisitions waiting or rejected are listed separately
export const recJobs = () => getDB().jobs.filter(j => !['Pending approval', 'Rejected'].includes(j.status));
export const nextIv = c => c.interviews.find(i => !i.rating);
export const lk = n => n >= 1e7 ? '₹' + (n / 1e7).toFixed(2) + ' Cr' : '₹' + (n / 1e5).toFixed(1) + ' L';
export const ivIcon = m => m === 'Video' ? 'video' : m === 'Phone' ? 'phone' : 'users';
export function obChecklist(done = 0) { return ['Offer letter signed', 'Identity and address documents collected', 'Bank, PAN and UAN details captured', 'Work email and HRMS login created', 'Laptop and ID card allocated', 'Shift and reporting manager assigned', 'Induction and policy walkthrough', 'Buddy assigned for the first week'].map((t, i) => ({ t, done: i < done })); }

// candidate actions from the candidate popup: always through the server
export function candMove(id, stage) {
  if (stage === 'Rejected') { openModal(createElement(RejectModal, { onReject: reason => recruitmentApi.moveStage(id, 'Rejected', reason).then(async r => { await reload('recruitment'); return r.message; }) })); return; }
  act(() => recruitmentApi.moveStage(id, stage), { reload: ['recruitment'] });
}
export const candDecline = id => act(() => recruitmentApi.declineOffer(id), { reload: ['recruitment'] });
export const candAccept = id => act(() => recruitmentApi.acceptOffer(id), { reload: ['recruitment', 'onboarding'] });
export const downloadResume = (id, name) => recruitmentApi.resume(id).then(r => saveResponse(r, name)).catch(err => toast(errorText(err)));
export function offerLetter(id) {
  const c = getDB().cands.find(z => z.id === id), j = jobOf(c.job);
  downloadHTML(`Offer-letter-${c.name.replace(/\W+/g, '-')}.html`, `Offer letter · ${c.name}`, `<h2>Offer of employment</h2><p>Dear ${esc(c.name)},</p><p>We are pleased to offer you the position of <b>${esc(j.title)}</b> in our ${esc(j.dep)} team at ${esc(j.loc)}, reporting to ${esc(j.mgr)}.</p><table><tr><td>Annual CTC</td><td>${inr(c.offer.ctc)}</td></tr><tr><td>Joining date</td><td>${fmtDY(c.offer.doj)}</td></tr><tr><td>Probation</td><td>6 months</td></tr><tr><td>Notice period</td><td>15 days in probation, 30 days after</td></tr></table><p>Please sign and return a copy of this letter to accept the offer.</p>`);
  toast('Offer letter downloaded');
}

// approve or reject (with a reason) a manpower requisition (Admin)
export function reqAct(id, a) {
  if (a === 'reject') { openModal(createElement(RejectModal, { onReject: reason => recruitmentApi.rejectRequisition(id, reason).then(async r => { await reload('recruitment'); return r.message; }) })); return; }
  act(() => recruitmentApi.approveRequisition(id), { reload: ['recruitment'] });
}
