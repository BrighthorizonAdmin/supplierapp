import { createElement } from 'react';
import { getDB, getUser, update, audit, notify } from '../store/store.js';
import { isHR } from './hr.js';
import { TODAY } from '../data/constants.js';
import { fmtDY, inr } from './format.js';
import { openModal, toast } from './ui.js';
import { downloadHTML, esc } from './docs.js';
import RejectModal from '../components/modals/RejectModal.jsx';

export const REC_STAGES = ['Applied', 'Screening', 'Interview', 'Offer', 'Hired'];
export const REC_TONE = { Applied: 'neu', Screening: 'info', Interview: 'vio', Offer: 'warn', Hired: 'good', Rejected: 'bad' };
export const RESUMES = {}; // resumes uploaded in this session
export const jobOf = id => getDB().jobs.find(j => j.id === id) || { title: '—', loc: '', dep: '', mgr: '' };
export const recJobs = () => getDB().jobs.filter(j => isHR() || j.mgr === getUser().name);
export const nextIv = c => c.interviews.find(i => !i.rating);
export const lk = n => n >= 1e7 ? '₹' + (n / 1e7).toFixed(2) + ' Cr' : '₹' + (n / 1e5).toFixed(1) + ' L';
export const ivIcon = m => m === 'Video' ? 'video' : m === 'Phone' ? 'phone' : 'users';
export function obChecklist(done = 0) { return ['Offer letter signed', 'Identity and address documents collected', 'Bank, PAN and UAN details captured', 'Work email and HRMS login created', 'Laptop and ID card allocated', 'Shift and reporting manager assigned', 'Induction and policy walkthrough', 'Buddy assigned for the first week'].map((t, i) => ({ t, done: i < done })); }

// candidate actions from the candidate popup
export function candMove(id, s) { const n = update(db => { const c = db.cands.find(z => z.id === id); c.stage = s; audit(db, 'Recruitment', `Moved ${c.name} to ${s}`, id); return c.name; }); toast(`${n} moved to ${s}`); }
export function candDecline(id) { update(db => { const c = db.cands.find(z => z.id === id); c.offer.status = 'Declined'; c.stage = 'Rejected'; audit(db, 'Recruitment', `${c.name} declined the offer`, id); }); toast('Offer marked as declined'); }
export function candAccept(id) {
  const n = update(db => {
    const c = db.cands.find(z => z.id === id), j = db.jobs.find(z => z.id === c.job) || { title: '—', dep: '', mgr: '', loc: '' };
    c.hiredOn = TODAY; c.offer.status = 'Accepted'; c.stage = 'Hired';
    if (j.id) { j.open = Math.max(0, j.open - 1); if (!j.open) j.status = 'Filled'; }
    const oid = 'OB' + (++db.seq.onb);
    db.onboard.push({ id: oid, name: c.name, des: j.title.split(' ·')[0], dep: j.dep, mgr: j.mgr, loc: j.loc, doj: c.offer.doj, ctc: c.offer.ctc, tasks: obChecklist(1), empId: null });
    audit(db, 'Recruitment', `${c.name} accepted the offer; onboarding started`, oid); return c.name;
  });
  toast(`${n} hired. Onboarding has started.`);
}
export function offerLetter(id) {
  const c = getDB().cands.find(z => z.id === id), j = jobOf(c.job);
  downloadHTML(`Offer-letter-${c.name.replace(/\W+/g, '-')}.html`, `Offer letter · ${c.name}`, `<h2>Offer of employment</h2><p>Dear ${esc(c.name)},</p><p>We are pleased to offer you the position of <b>${esc(j.title)}</b> in our ${esc(j.dep)} team at ${esc(j.loc)}, reporting to ${esc(j.mgr)}.</p><table><tr><td>Annual CTC</td><td>${inr(c.offer.ctc)}</td></tr><tr><td>Joining date</td><td>${fmtDY(c.offer.doj)}</td></tr><tr><td>Probation</td><td>6 months</td></tr><tr><td>Notice period</td><td>15 days in probation, 30 days after</td></tr></table><p>Please sign and return a copy of this letter to accept the offer.</p>`);
  toast('Offer letter downloaded');
}

// approve or reject (with a reason) a manpower requisition
export function reqAct(id, act, reason) {
  if (act === 'reject' && reason === undefined) { openModal(createElement(RejectModal, { onReject: r => reqAct(id, 'reject', r) })); return; }
  if (act === 'reject') { update(db => { const j = db.jobs.find(z => z.id === id); j.status = 'Rejected'; j.rejReason = reason; audit(db, 'Recruitment', `Rejected requisition ${j.title}: ${reason}`, id); }); return 'Requisition rejected'; }
  const t = update(db => { const j = db.jobs.find(z => z.id === id); j.status = 'Open'; j.posted = TODAY; notify(db, 'briefcase', `Requisition approved: ${j.title} (${j.open})`); audit(db, 'Recruitment', `Approved requisition ${j.title}`, id); return j.title; });
  toast(`${t} is now open for candidates`);
}
// next free opening id. The original's counter starts at J4 while a seeded requisition already uses J5,
// so its first new opening duplicated J5; skip ids that are taken.
export function nextJobId(db) { let id; do { id = 'J' + (++db.seq.job); } while (db.jobs.some(j => j.id === id)); return id; }
