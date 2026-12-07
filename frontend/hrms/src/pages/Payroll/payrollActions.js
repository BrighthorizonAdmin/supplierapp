import { getDB, getRole, update, audit, notify } from '../../store/store.js';
import { isHR, runOf, payEmps, payslipFor, runTotals, payParts, nextMonth } from '../../utils/hr.js';
import { PAY_STEPS, TODAY } from '../../data/constants.js';
import { fmtMY } from '../../utils/format.js';
import { toast, setUiKey } from '../../utils/ui.js';
import { downloadCSV } from '../../utils/csv.js';

// Payroll is HR and Admin only; Finance approval (step 4) is Admin only.
const allowed = () => { if (!isHR()) { toast('Only HR or Admin can run payroll'); return false; } return true; };

// Move a run to its next step. `from` is the step the button was showing, so a double click
// or a stale screen can never process the same step (or pay the same month) twice.
export function payStep(ym, from) {
  if (!allowed()) return;
  const r = runOf(ym);
  if (!r || r.step !== from || r.step >= 5) { toast(`${fmtMY(ym)} payroll has already moved on`); return; }
  if (r.step === 3 && getRole() !== 'admin') { toast('Waiting for Finance (Admin) approval'); return; }
  update(db => {
    const x = db.payruns.find(z => z.ym === ym);
    if (x.step === 4) { x.paidOn = TODAY; x.tot = null; x.tot = runTotals(x); notify(db, 'wallet', `${fmtMY(ym)} salaries paid. Payslips are available.`); }
    audit(db, 'Payroll', `${fmtMY(ym)}: ${PAY_STEPS[x.step][1].toLowerCase()}`, 'PAY-' + ym);
    x.step++;
  });
  toast(`${fmtMY(ym)}: ${PAY_STEPS[from][1].toLowerCase()}`);
}

// Start next month's run. Refused while a run is still open or the month already exists.
export function payNew() {
  if (!allowed()) return;
  const db = getDB(), last = db.payruns.map(r => r.ym).sort().pop(), ym = nextMonth(last);
  if (db.payruns.some(r => r.step < 5)) { toast('Finish the open payroll run first'); return; }
  if (runOf(ym)) { toast(`${fmtMY(ym)} payroll already exists`); return; }
  update(db => { db.payruns.push({ ym, step: 0, adds: [], lop: {}, paidOn: '' }); audit(db, 'Payroll', `Started ${fmtMY(ym)} payroll`, 'PAY-' + ym); });
  setUiKey('pay-ym', ym);
  toast(`${fmtMY(ym)} payroll started`);
}

export function payDel(ym, i) { update(db => { db.payruns.find(r => r.ym === ym).adds.splice(+i, 1); }); toast('Removed'); }
export function payLopDel(ym, name) { update(db => { delete db.payruns.find(r => r.ym === ym).lop[name]; }); toast('Loss of pay removed'); }

export function payBank(ym) {
  downloadCSV(`bank-transfer-${ym}.csv`, [['Employee ID', 'Name', 'Bank account', 'IFSC', 'Net pay (₹)'], ...payEmps().map(e => [e.id, e.name, e.bank, e.ifsc, payslipFor(e.name, ym).net])]);
  toast('Bank transfer file downloaded');
}

export const journalRows = ym => { const t = payParts(ym); return [['Salaries and wages', t.g - t.lop, 0], ['PF payable (employee share)', 0, t.pf], ['Professional tax payable', 0, t.pt], ['TDS payable', 0, t.tds], ['Staff loans and advances (recovery)', 0, t.loans], ['Net salary payable', 0, t.net]]; };

export function payJournal(ym) { downloadCSV(`payroll-journal-${ym}.csv`, [['Account', 'Debit', 'Credit'], ...journalRows(ym)]); toast('Journal downloaded'); }

export function payRegister(ym) {
  downloadCSV(`payroll-register-${ym}.csv`, [['Employee ID', 'Name', 'Department', 'Paid days', 'Gross', 'Overtime', 'PF', 'PT', 'TDS', 'LOP', 'Loan EMI', 'Net'], ...payEmps().map(e => {
    const s = payslipFor(e.name, ym), dv = k => s.ded.filter(([x]) => x.startsWith(k)).reduce((a, [, v]) => a + v, 0);
    return [e.id, e.name, e.dep, s.days, s.g, s.earn.filter(([x]) => x.startsWith('Overtime')).reduce((a, [, v]) => a + v, 0), dv('Provident'), dv('Professional'), dv('Income'), dv('Loss'), s.ded.filter(([x]) => x.endsWith('EMI')).reduce((a, [, v]) => a + v, 0), s.net];
  })]);
  toast('Payroll register downloaded');
}
