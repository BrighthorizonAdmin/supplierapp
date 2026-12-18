import { getDB } from '../store/store.js';
import { exitsApi } from '../api/services.js';
import { act } from './act.js';
import { TODAY } from '../data/constants.js';
import { fmtDY } from './format.js';
import { toast } from './ui.js';
import { saveResponse } from './docs.js';
import { errorText } from '../api/client.js';

export const EX_TONE = { 'Pending approval': 'warn', 'Serving notice': 'info', Completed: 'good', Withdrawn: 'neu', Rejected: 'bad' };
export const exitActive = x => ['Pending approval', 'Serving notice'].includes(x.status);
export function exitChecklist(done = 0) { return ['Handover and knowledge transfer', 'Company assets returned', 'Reimbursements and advances cleared', 'Email, HRMS and CRM access revoked', 'Exit interview', 'Full and final settlement'].map((t, i) => ({ t, done: i < done })); }

// approve, reject, withdraw or complete an exit: POST /api/exits/:id/:action (HR, Admin)
export function exitAct(id, action) {
  return act(() => exitsApi.action(id, action), { reload: ['core'] });
}
// withdraw your own resignation while it waits for HR: POST /api/exits/:id/withdraw-mine
export const exitWithdrawMine = id => act(() => exitsApi.withdrawMine(id), { reload: ['core'] });

// tick or reopen an exit checklist item: PATCH /api/exits/:id/checklist/:index (HR, Admin)
export async function exitCheck(id, i, done) {
  await act(() => exitsApi.checklist(id, i, done), { reload: ['core'] });
}

// HR-043: the relieving letter / experience certificate is a PDF made by the server (company details from Settings; the
// settlement is called paid only when it is); every download is logged there
export async function exitLetter(id, kind) {
  try { await saveResponse(await exitsApi.letter(id, kind === 'exp' ? 'experience' : 'relieving')); toast('Letter downloaded'); }
  catch (err) { toast(errorText(err)); }
}

// HR-087: the full and final settlement statement is a PDF made by the server from the saved settlement (HR, Admin; the person
// once it is paid); HR views are logged there
export async function fnfStatement(id) {
  try { await saveResponse(await exitsApi.fnfStatement(id), `FnF-${id}.pdf`); toast('Settlement statement downloaded'); }
  catch (err) { toast(errorText(err)); }
}
