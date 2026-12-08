import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getDB } from '../../store/store.js';
import { payEmps } from '../../utils/hr.js';
import { fmtMY, inr } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';
import { payrollApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';
import { setUiKey } from '../../utils/ui.js';
import { TODAY } from '../../data/constants.js';

const TYPES = ['Sales incentive', 'Performance bonus', 'Spot bonus', 'Arrears', 'Loss of pay (days)', 'TDS (entered by HR)'];

// "Add incentive, bonus, loss of pay or TDS" for one month's run (open until HR review is done)
export function PayAddModal({ ym }) {
  const onSubmit = d => {
    const v = +d.amt, lop = d.type.startsWith('Loss');
    if (!(v > 0) || (lop && v > 31)) { toast(lop ? 'Enter between 0.5 and 31 days' : 'Enter an amount above 0'); return false; }
    return submit(() => payrollApi.addAdjustment(ym, { employeeId: d.emp, type: d.type, amount: v, note: d.note }), { reload: ['payroll'] });
  };
  return (
    <Modal title="Add incentive, bonus, loss of pay or TDS" sub={`Applies to ${fmtMY(ym)} payroll. TDS is not calculated by the system: enter it here if it applies.`} submit="Add" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="emp" label="Employee" type="select" span options={payEmps(ym).map(e => [e.id, e.name])} />
        <Field name="type" label="Type" type="select" options={TYPES} />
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
    <Modal title="New loan or salary advance" sub="The EMI is deducted in payroll from the start month until it is repaid (at most half of the monthly gross)." submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="emp" label="Employee" type="select" span options={getDB().emp.filter(e => e.st !== 'Exited').map(e => [e.id, e.name])} />
        <Field name="type" label="Type" type="select" options={['Salary advance', 'Personal loan']} />
        <Field name="amt" label="Amount (₹)" type="number" req min={1000} step={1000} />
        <Field name="emi" label="Monthly EMI (₹)" type="number" req min={500} step={500} />
        <Field name="start" label="First deduction" type="select" options={months.map(m => [m, fmtMY(m)])} value={months[0]} />
        <Field name="note" label="Purpose" span />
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
