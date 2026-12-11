import { getDB } from '../store/store.js';
import { exitsApi } from '../api/services.js';
import { act } from './act.js';
import { TODAY } from '../data/constants.js';
import { fmtDY } from './format.js';
import { toast } from './ui.js';
import { downloadHTML, esc } from './docs.js';
import { fnfStatementHTML, openLetter } from './letters.js';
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

export function exitLetter(id, kind) {
  const x = getDB().exits.find(z => z.id === id), e = getDB().emp.find(z => z.name === x.name) || {}, exp = kind === 'exp';
  downloadHTML(`${exp ? 'Experience' : 'Relieving'}-letter-${x.name.replace(/\W+/g, '-')}.html`, `${exp ? 'Experience' : 'Relieving'} letter · ${x.name}`, `<h2>${exp ? 'Experience certificate' : 'Relieving letter'}</h2><p>This is to certify that <b>${esc(x.name)}</b>${e.id ? ` (${e.id})` : ''} worked with Buvvas One as <b>${esc(x.des)}</b> in the ${esc(x.dep)} department${e.j ? ` from ${e.j}` : ''} until ${fmtDY(x.lwd)}.</p><p>${exp ? 'During this time their work and conduct were found to be good. We wish them success in the future.' : 'They have been relieved of all duties with effect from the close of business on that date, and the full and final settlement is complete.'}</p>`);
  toast('Letter downloaded');
}

// full and final settlement statement (HR, Admin): the server's estimate and the recorded amount, ready to print or save as PDF
export async function fnfStatement(id) {
  const x = getDB().exits.find(z => z.id === id); if (!x) return;
  const e = getDB().emp.find(z => z.name === x.name) || {};
  let est = null;
  try { est = (await exitsApi.fnfEstimate(id)).estimate || null; } catch (err) { if (!(x.fnf && x.fnf.amt)) { toast(errorText(err)); return; } }
  openLetter(fnfStatementHTML(x, e, est), `FnF-statement-${x.name.replace(/\W+/g, '-')}.html`);
}
