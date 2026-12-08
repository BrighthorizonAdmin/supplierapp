import { getDB, getUser, update, audit } from '../store/store.js';
import { TODAY } from '../data/constants.js';
import { fmtD, fmtDY } from './format.js';
import { toast } from './ui.js';
import { downloadHTML, esc } from './docs.js';

export const EX_TONE = { 'Pending approval': 'warn', 'Serving notice': 'info', Completed: 'good', Withdrawn: 'neu', Rejected: 'bad' };
export const exitActive = x => ['Pending approval', 'Serving notice'].includes(x.status);
export function exitChecklist(done = 0) { return ['Handover and knowledge transfer', 'Company assets returned', 'Reimbursements and advances cleared', 'Email, HRMS and CRM access revoked', 'Exit interview', 'Full and final settlement'].map((t, i) => ({ t, done: i < done })); }

// approve, reject, withdraw or complete an exit
export function exitAct(id, act) {
  const me = getUser().name;
  const [n, st] = update(db => {
    const x = db.exits.find(z => z.id === id);
    if (act === 'approve') { x.status = 'Serving notice'; x.hist.push(`${fmtD(TODAY)} · Approved by ${me}`); }
    else if (act === 'reject') { x.status = 'Rejected'; x.hist.push(`${fmtD(TODAY)} · Rejected by ${me}`); }
    else if (act === 'withdraw') { x.status = 'Withdrawn'; x.hist.push(`${fmtD(TODAY)} · Withdrawn by ${me}`); }
    else if (act === 'complete') finishExit(db, x, me);
    audit(db, 'Exit', `${x.name}: ${x.status.toLowerCase()}`, id); return [x.name, x.status];
  });
  toast(`${n}: ${st.toLowerCase()}`);
}

// close an exit: the employee becomes Resigned and loses access
function finishExit(db, x, me) {
  x.status = 'Completed'; x.hist.push(`${fmtD(TODAY)} · Exit completed by ${me}`);
  const e = db.emp.find(z => z.name === x.name); if (e) e.st = 'Resigned';
  db.users.forEach(u => { if (u.name === x.name) u.status = 'Deactivated'; });
  db.sessions = db.sessions.filter(s => s.name !== x.name);
}

// HR marks someone as resigned straight away. Completes their open exit, or records a completed one,
// so the person always shows under Resigned with an exit record.
export function markResigned(empId, reason) {
  const me = getUser().name;
  const name = update(db => {
    const e = db.emp.find(z => z.id === empId);
    let x = db.exits.find(z => z.name === e.name && exitActive(z));
    if (!x) {
      x = { id: 'EX' + (++db.seq.exit), name: e.name, des: e.des, dep: e.dep, type: 'Resignation', applied: TODAY, lwd: TODAY, reason, status: 'Serving notice', checklist: exitChecklist(0), fnf: { status: 'Not started', amt: 0 }, hist: [`${fmtD(TODAY)} · Marked as resigned by ${me}`] };
      db.exits.unshift(x);
    }
    finishExit(db, x, me);
    audit(db, 'Exit', `Marked ${e.name} as resigned: ${reason}`, x.id);
    return e.name;
  });
  toast(`${name} marked as resigned`);
}

// tick or reopen an exit checklist item
export function exitCheck(id, i, done) {
  const warn = update(db => {
    const x = db.exits.find(z => z.id === id); x.checklist[i].done = done;
    x.hist.push(`${fmtD(TODAY)} · ${done ? 'Done' : 'Reopened'}: ${x.checklist[i].t}`);
    return i === 1 && done && db.assets.some(a => a.holder === x.name && a.status === 'Assigned') ? x.name : null;
  });
  if (warn) toast(`${warn} still holds company assets. Record the return under Assets.`);
}

export function exitLetter(id, kind) {
  const x = getDB().exits.find(z => z.id === id), e = getDB().emp.find(z => z.name === x.name) || {}, exp = kind === 'exp';
  downloadHTML(`${exp ? 'Experience' : 'Relieving'}-letter-${x.name.replace(/\W+/g, '-')}.html`, `${exp ? 'Experience' : 'Relieving'} letter · ${x.name}`, `<h2>${exp ? 'Experience certificate' : 'Relieving letter'}</h2><p>This is to certify that <b>${esc(x.name)}</b>${e.id ? ` (${e.id})` : ''} worked with Buvvas One as <b>${esc(x.des)}</b> in the ${esc(x.dep)} department${e.j ? ` from ${e.j}` : ''} until ${fmtDY(x.lwd)}.</p><p>${exp ? 'During this time their work and conduct were found to be good. We wish them success in the future.' : 'They have been relieved of all duties with effect from the close of business on that date, and the full and final settlement is complete.'}</p>`);
  toast('Letter downloaded');
}
