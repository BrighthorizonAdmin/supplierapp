import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { update, audit } from '../../store/store.js';
import { runOf, payEmps, salary } from '../../utils/hr.js';
import { fmtMY, inr } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';

// "Add incentive, bonus or loss of pay" for one month's run (open until HR review is done)
export function PayAddModal({ ym }) {
  const onSubmit = d => {
    const r = runOf(ym), v = +d.amt, lop = d.type.startsWith('Loss');
    if (!r || r.step > 2) { toast('This payroll is locked'); return false; }
    if (!(v > 0) || (lop && v > 30)) { toast(lop ? 'Enter between 0.5 and 30 days' : 'Enter an amount above 0'); return false; }
    update(db => {
      const x = db.payruns.find(z => z.ym === ym);
      if (lop) { x.lop = x.lop || {}; x.lop[d.name] = v; } else x.adds.push({ name: d.name, type: d.type, amt: Math.round(v), note: d.note });
      audit(db, 'Payroll', `${fmtMY(ym)}: ${d.type.toLowerCase()} for ${d.name} · ${lop ? v + ' day(s)' : inr(v)}`, 'PAY-' + ym);
    });
    return 'Added to payroll';
  };
  return (
    <Modal title="Add incentive, bonus or loss of pay" sub={`Applies to ${fmtMY(ym)} payroll.`} submit="Add" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" span options={payEmps().map(e => e.name)} />
        <Field name="type" label="Type" type="select" options={['Sales incentive', 'Performance bonus', 'Spot bonus', 'Arrears', 'Loss of pay (days)']} />
        <Field name="amt" label="Amount (₹), or days for loss of pay" type="number" req min={0} step={0.5} />
        <Field name="note" label="Note" span ph="e.g. CRM won deals for October" />
      </FieldGrid>
    </Modal>
  );
}

export function LoanModal() {
  const onSubmit = d => {
    const amt = +d.amt, emi = +d.emi, net = salary(d.name).net;
    if (emi > amt) { toast('EMI cannot be more than the amount'); return false; }
    if (emi > net / 2) { toast(`EMI can be at most half of net pay (${inr(net / 2)})`); return false; }
    update(db => { const id = 'LN' + (++db.seq.loan); db.loans.push({ id, name: d.name, type: d.type, amt, emi, start: d.start, note: d.note }); audit(db, 'Payroll', `${d.type} of ${inr(amt)} for ${d.name}, EMI ${inr(emi)} from ${fmtMY(d.start)}`, id); });
    return `${d.type} recorded for ${d.name}`;
  };
  return (
    <Modal title="New loan or salary advance" sub="The EMI is deducted in payroll from the start month until it is repaid." submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" span options={payEmps().map(e => e.name)} />
        <Field name="type" label="Type" type="select" options={['Salary advance', 'Personal loan']} />
        <Field name="amt" label="Amount (₹)" type="number" req min={1000} step={1000} />
        <Field name="emi" label="Monthly EMI (₹)" type="number" req min={500} step={500} />
        <Field name="start" label="First deduction" type="select" options={['2026-11', '2026-12', '2027-01', '2027-02'].map(m => [m, fmtMY(m)])} value="2026-12" />
        <Field name="note" label="Purpose" span />
      </FieldGrid>
    </Modal>
  );
}
