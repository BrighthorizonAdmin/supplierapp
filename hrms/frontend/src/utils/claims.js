import { createElement } from 'react';
import { getDB } from '../store/store.js';
import { claimsApi } from '../api/services.js';
import { reload } from '../store/sync.js';
import { act } from './act.js';
import { openModal, toast } from './ui.js';
import { saveResponse } from './docs.js';
import { errorText } from '../api/client.js';
import RejectModal from '../components/modals/RejectModal.jsx';
import ClaimPayModal from '../components/modals/ClaimPayModal.jsx';

// Category limits come from the server (GET /api/claims/policy)
export const claimLimits = () => getDB().claimLimits || {};
export const CL_TONE = { 'Manager approval': 'warn', 'Finance approval': 'info', Approved: 'vio', 'Added to salary': 'info', Paid: 'good', Rejected: 'bad', Withdrawn: 'neu' };

// the server says which step, if any, is waiting for this user (never their own claim)
export const claimCan = c => !!c.canApprove;

// approve, reject (with a reason), pay with salary, or withdraw a claim: always through the server
export function claimAct(id, a) {
  if (a === 'reject') {
    openModal(createElement(RejectModal, { onReject: reason => claimsApi.reject(id, reason).then(async r => { await reload('claims'); return r.message; }) }));
    return;
  }
  // HR-089: pay with the next payroll that is not frozen, or the month after (the server lists both)
  if (a === 'pay') { claimsApi.payMonths().then(r => openModal(createElement(ClaimPayModal, { id, months: r.months }))).catch(err => toast(errorText(err))); return; }
  const call = { approve: () => claimsApi.approve(id), withdraw: () => claimsApi.withdraw(id) }[a];
  if (call) act(call, { reload: ['claims'] });
}

// the bill, streamed by the API after its access check
export const downloadBill = (id, name) => claimsApi.receipt(id).then(res => saveResponse(res, name)).catch(err => toast(errorText(err)));
