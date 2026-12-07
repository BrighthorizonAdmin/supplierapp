import { createElement } from 'react';
import { getDB, getRole, getUser, update, audit } from '../../store/store.js';
import { isHR, canApproveFor, lvDays } from '../../utils/hr.js';
import { fmtD } from '../../utils/format.js';
import { TODAY } from '../../data/constants.js';
import { openModal, toast } from '../../utils/ui.js';
import RejectModal from '../../components/modals/RejectModal.jsx';

export const lvRange = l => l.from === l.to ? fmtD(l.from) : `${fmtD(l.from)} – ${fmtD(l.to)}`;

// a pending request waits for this user (managers only give the first approval on long leave)
export const needsMe = l => l.status === 'Pending' && canApproveFor(l.name) && (isHR() || !l.mgrOk);

// people who may approve: managers, HR and admin, and anyone holding a delegation today
export const canApproveAny = () => getRole() !== 'employee' || (getDB().delegations || []).some(d => d.to === getUser().name && d.start <= TODAY && d.end >= TODAY);

// Approve, reject or cancel a leave request, as leaveAct() in the original.
// Only approved leave reduces the balance (leaveBal counts approved days) and shows in attendance.
export function leaveAct(id, s, reason) {
  const lv = getDB().leaves.find(z => z.id === id); if (!lv) return;
  const me = getUser().name;
  if (s === 'Rejected' && reason === undefined) {
    if (!canApproveFor(lv.name)) { toast('Only the manager or HR can reject this request'); return; }
    openModal(createElement(RejectModal, { onReject: r => { leaveAct(id, 'Rejected', r); return ''; } }));
    return;
  }
  if (s === 'Approved' && !canApproveFor(lv.name)) { toast('Only the manager or HR can approve this request'); return; }
  if (s === 'Approved' && lvDays(lv) > 5 && !isHR() && !lv.mgrOk) {
    update(db => { const l = db.leaves.find(z => z.id === id); l.mgrOk = me; audit(db, 'Leave', `Manager approved ${l.type.toLowerCase()} for ${l.name} (${lvRange(l)}); sent to HR`, l.id); });
    toast('Approved. It is longer than 5 days, so HR gives the final approval'); return;
  }
  update(db => {
    const l = db.leaves.find(z => z.id === id);
    if (reason) l.rejReason = reason;
    l.status = s; l.by = me;
    audit(db, 'Leave', `${s} ${l.type.toLowerCase()} for ${l.name} (${lvRange(l)})`, l.id);
  });
  toast(s === 'Cancelled' ? (lv.name === me ? 'Leave cancelled; the days are back in your balance' : 'Leave cancelled') : `${lv.name}’s ${lv.type.toLowerCase()} ${s.toLowerCase()}`);
}
