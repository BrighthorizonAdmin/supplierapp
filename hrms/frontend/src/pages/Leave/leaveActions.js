import { createElement } from 'react';
import { getDB, getRole, getUser } from '../../store/store.js';
import { isHR, inMyTeam, noManager } from '../../utils/hr.js';
import { fmtD } from '../../utils/format.js';
import { leavesApi, managerApi } from '../../api/services.js';
import { act, submit } from '../../utils/act.js';
import { openModal } from '../../utils/ui.js';
import RejectModal from '../../components/modals/RejectModal.jsx';

export const lvRange = l => l.from === l.to ? fmtD(l.from) : `${fmtD(l.from)} – ${fmtD(l.to)}`;

// The backend's two-step approval (backend/controllers/managerTimeController.js and selfServiceController.js):
//   1. the reporting manager approves or rejects a Pending request  → "Manager approved" / Rejected
//   2. HR or Admin gives the final decision on a "Manager approved" request → Approved / Rejected
//      (HR decides directly when the employee has no reporting manager)
// Nobody decides their own leave. The server enforces all of this; these checks only decide which buttons to show.
export const needsMe = l => {
  if (l.name === getUser().name) return false;
  // the server says when this user is the one who decides now (e.g. Admin as the reporting manager of a manager)
  if (l.awaitingMe) return true;
  if (getRole() === 'manager') return l.srv === 'Pending' && inMyTeam(l.name);
  if (isHR()) return l.srv === 'Manager approved' || (l.srv === 'Pending' && noManager(l.name));
  return false;
};

// people who may approve: managers, HR and admin
export const canApproveAny = () => getRole() !== 'employee';

const RELOAD = ['leaves', 'dashboard'];

// Approve, reject or cancel a leave request on the server, then reload the lists and balances.
export function leaveAct(id, s) {
  const lv = getDB().leaves.find(z => z.id === id); if (!lv) return;
  const hrStep = isHR() && getRole() !== 'manager';
  if (s === 'Approved') {
    return act(() => (hrStep ? leavesApi.hrApprove(id) : managerApi.approveLeave(id)), { reload: RELOAD });
  }
  if (s === 'Rejected') {
    openModal(createElement(RejectModal, { onReject: r => submit(() => (hrStep ? leavesApi.hrReject(id, r) : managerApi.rejectLeave(id, r)), { reload: RELOAD }) }));
    return;
  }
  if (s === 'Cancelled') {
    // own requests: POST /api/leaves/:id/cancel. HR or Admin cancelling someone's leave (also approved): with a reason
    if (lv.name !== getUser().name) { openModal(createElement(RejectModal, { title: 'Reason for cancelling', submit: 'Cancel leave', onReject: r => submit(() => leavesApi.hrCancel(id, r), { reload: RELOAD }) })); return; }
    return act(() => leavesApi.cancel(id), { reload: RELOAD });
  }
}
