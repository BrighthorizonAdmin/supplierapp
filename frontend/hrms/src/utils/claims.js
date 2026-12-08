import { createElement } from 'react';
import { getDB, getUser, update, audit } from '../store/store.js';
import { canApproveFor, isHR } from './hr.js';
import { TODAY } from '../data/constants.js';
import { fmtD, inr } from './format.js';
import { openModal, toast } from './ui.js';
import RejectModal from '../components/modals/RejectModal.jsx';

export const CLAIM_CATS = { Travel: 5000, Fuel: 3000, Food: 1000, 'Mobile / internet': 1000, 'Client meals': 5000, Learning: 10000, Medical: 15000 };
export const CL_TONE = { 'Manager approval': 'warn', 'Finance approval': 'info', Approved: 'vio', Paid: 'good', Rejected: 'bad' };
export const CLAIMFILES = {}; // bills uploaded in this session

// a claim waits for this user: the manager first, then HR / Admin as Finance (never for their own claim)
export const claimCan = c => (c.status === 'Manager approval' && canApproveFor(c.name)) || (c.status === 'Finance approval' && isHR() && c.name !== getUser().name);

// approve, reject (with a reason), pay with salary, or withdraw a claim
export function claimAct(id, act, reason) {
  const me = getUser().name, c = getDB().claims.find(z => z.id === id); if (!c) return;
  if (act === 'reject' && reason === undefined) { openModal(createElement(RejectModal, { onReject: r => { claimAct(id, 'reject', r); return ''; } })); return; }
  if (act === 'withdraw') { update(db => { db.claims = db.claims.filter(z => z.id !== id); audit(db, 'Reimbursements', `Withdrew ${id}`, id); }); toast(`${id} withdrawn`); return; }
  if ((act === 'approve' || act === 'reject') && !claimCan(c)) { toast('This claim is not waiting for you'); return; }
  const status = update(db => {
    const x = db.claims.find(z => z.id === id), was = x.status;
    if (act === 'reject') x.status = 'Rejected';
    else if (act === 'approve') x.status = was === 'Manager approval' ? (isHR() && x.name !== me ? 'Approved' : 'Finance approval') : 'Approved';
    else if (act === 'pay') { x.status = 'Paid'; const run = db.payruns.filter(r => r.step < 3).sort((a, b) => a.ym.localeCompare(b.ym))[0]; if (run) run.adds.push({ name: x.name, type: 'Reimbursement', amt: x.amt, note: x.id }); }
    x.hist.push(`${fmtD(TODAY)} · ${x.status === 'Paid' ? 'Added to salary' : x.status} by ${me}${reason ? ': ' + reason : ''}`);
    if (reason) x.rejReason = reason;
    audit(db, 'Reimbursements', `${id} (${x.name}, ${inr(x.amt)}): ${was} → ${x.status}`, id);
    return x.status;
  });
  toast(`${id}: ${status === 'Paid' ? 'added to the next salary' : status.toLowerCase()}`);
}
