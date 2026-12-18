import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getDB, store } from '../../store/store.js';
import { payEmps } from '../../utils/hr.js';
import { fmtMY, inr } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';
import { payrollApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';
import { setUiKey } from '../../utils/ui.js';
import { TODAY } from '../../data/constants.js';

const TYPES = ['Sales incentive', 'Performance bonus', 'Spot bonus', 'Arrears', 'Loss of pay (days)', 'TDS (entered by HR)'];

// "Add incentive, bonus, loss of pay or TDS" for one month's run (open until HR review is done)
const BONUS = ['Sales incentive', 'Performance bonus', 'Spot bonus', 'Arrears'];
export function PayAddModal({ ym, bonusLocked }) {
  const onSubmit = d => {
    const v = +d.amt, lop = d.type.startsWith('Loss');
    if (!(v > 0) || (lop && v > 31)) { toast(lop ? 'Enter between 0.5 and 31 days' : 'Enter an amount above 0'); return false; }
    return submit(() => payrollApi.addAdjustment(ym, { employeeId: d.emp, type: d.type, amount: v, note: d.note }), { reload: ['payroll'] });
  };
  return (
    <Modal title="Add incentive, bonus, loss of pay or TDS" sub={`Applies to ${fmtMY(ym)} payroll. TDS is not calculated by the system: enter it here if it applies.`} submit="Add" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="emp" label="Employee" type="select" span options={payEmps(ym).map(e => [e.id, e.name])} />
        <Field name="type" label="Type" type="select" options={bonusLocked ? TYPES.filter(t => !BONUS.includes(t)) : TYPES} hint={bonusLocked ? 'Incentives and bonuses are confirmed for this payroll' : undefined} />
        <Field name="amt" label="Amount (₹), or days for loss of pay" type="number" req min={0} step={0.5} />
        <Field name="note" label="Note" span ph="e.g. CRM won deals for October" />
      </FieldGrid>
    </Modal>
  );
}

// a loan or salary advance; the server checks the EMI against the person's monthly gross
export function LoanModal() {
  const cur = TODAY.slice(0, 7), months = [0, 1, 2, 3].map(n => { const d = new Date(+cur.slice(0, 4), +cur.slice(5, 7) - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const onSubmit = d => {
    if (+d.emi > +d.amt) { toast('EMI cannot be more than the amount'); return false; }
    return submit(() => payrollApi.createLoan({ employeeId: d.emp, type: d.type, amount: +d.amt, emi: +d.emi, startMonth: d.start, purpose: d.note }), { reload: ['payroll'] });
  };
  return (
    <Modal title="New loan or salary advance" sub="The EMI is deducted in payroll from the start month until it is repaid. All of a person's EMIs together are at most half of the monthly gross." submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="emp" label="Employee" type="select" span options={getDB().emp.filter(e => e.st !== 'Exited' && !(store.role !== 'admin' && store.self && store.self.id === e.id)).map(e => [e.id, e.name])} />
        <Field name="type" label="Type" type="select" options={['Salary advance', 'Personal loan']} />
        <Field name="amt" label="Amount (₹)" type="number" req min={1000} step={1000} />
        <Field name="emi" label="Monthly EMI (₹)" type="number" req min={500} step={500} />
        <Field name="start" label="First deduction" type="select" options={months.map(m => [m, fmtMY(m)])} value={months[0]} />
        <Field name="note" label="Purpose" span />
      </FieldGrid>
    </Modal>
  );
}

// HR-076: change the EMI from a month, skip one month's EMI, or close a loan repaid outside payroll
const nextMonths = () => { const cur = TODAY.slice(0, 7); return [0, 1, 2, 3, 4, 5].map(n => { const d = new Date(+cur.slice(0, 4), +cur.slice(5, 7) - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }); };
export function LoanEmiModal({ loan }) {
  const onSubmit = d => submit(() => payrollApi.changeEmi(loan.id, { emi: +d.emi, fromMonth: d.from, reason: d.reason }), { reload: ['payroll'] });
  return (
    <Modal title={`Change EMI · ${loan.id}`} sub={`${loan.name}: ${inr(loan.balance ?? 0)} left. All EMIs together stay within half the monthly gross.`} submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="emi" label="New monthly EMI (₹)" type="number" req min={1} value={loan.emi} />
        <Field name="from" label="From" type="select" options={nextMonths().map(m => [m, fmtMY(m)])} />
        <Field name="reason" label="Reason" span req ph="e.g. Asked to repay faster" />
      </FieldGrid>
    </Modal>
  );
}
export function LoanPauseModal({ loan }) {
  const onSubmit = d => submit(() => payrollApi.pauseLoan(loan.id, { month: d.month, reason: d.reason }), { reload: ['payroll'] });
  return (
    <Modal title={`Skip an EMI · ${loan.id}`} sub="No EMI is deducted that month; the loan runs one month longer." submit="Skip EMI" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="month" label="Month" type="select" options={nextMonths().map(m => [m, fmtMY(m)])} />
        <Field name="reason" label="Reason" span req ph="e.g. Medical expenses this month" />
      </FieldGrid>
    </Modal>
  );
}
export function LoanCloseModal({ loan }) {
  const onSubmit = d => submit(() => payrollApi.closeLoan(loan.id, { reason: d.reason, date: d.date }), { reload: ['payroll'] });
  return (
    <Modal title={`Close ${loan.id} early`} sub={`${inr(loan.balance ?? 0)} is recorded as repaid outside payroll; no more EMIs are deducted.`} submit="Close loan" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="date" label="Repaid on" type="date" req value={TODAY} />
        <Field name="reason" label="How it was repaid" span req ph="e.g. Bank transfer, ref 123456" />
      </FieldGrid>
    </Modal>
  );
}

// start a month's payroll; the server includes everyone with salary information and lists the rest
export function StartPayrollModal({ month }) {
  const onSubmit = d => submit(() => payrollApi.start(d.month), { reload: ['payroll'] }).then(m => { setUiKey('pay-ym', d.month); return m; });
  return (
    <Modal title="Start payroll" sub="Employees without salary information are left out and listed; no ₹0 payslips are made." submit="Start payroll" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="month" label="Month" type="month" req span value={month || TODAY.slice(0, 7)} hint={`One month at a time, never before the last processed month`} />
      </FieldGrid>
    </Modal>
  );
}
export { inr };
