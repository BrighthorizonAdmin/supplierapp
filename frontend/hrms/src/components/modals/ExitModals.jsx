import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getDB, getUser, update, audit } from '../../store/store.js';
import { empByName, salary } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { addDays, daysBetween, fmtD, inr } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';
import { exitActive, exitChecklist, markResigned } from '../../utils/exit.js';

// employee resigns; goes to the manager and HR for approval
export function ResignModal() {
  const me = getUser().name, e = empByName(me) || {}, notice = e.st === 'Probation' ? 15 : 30;
  const onSubmit = d => {
    if (d.lwd <= TODAY) { toast('Pick a date after today'); return false; }
    update(db => { const id = 'EX' + (++db.seq.exit); db.exits.unshift({ id, name: me, des: e.des, dep: e.dep, type: 'Resignation', applied: TODAY, lwd: d.lwd, reason: d.reason + (d.details ? ': ' + d.details : ''), status: 'Pending approval', checklist: exitChecklist(0), fnf: { status: 'Not started', amt: 0 }, hist: [`${fmtD(TODAY)} · Resignation submitted`] }); audit(db, 'Exit', `Resignation submitted, last day ${fmtD(d.lwd)}`, id); });
    return 'Resignation sent to your manager and HR';
  };
  return (
    <Modal title="Submit resignation" sub={`Your notice period is ${notice} days. An earlier last day needs approval.`} submit="Submit resignation" danger onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="reason" label="Main reason" type="select" options={['Better opportunity', 'Higher studies', 'Relocation', 'Personal or family reasons', 'Health', 'Other']} />
        <Field name="lwd" label="Proposed last working day" type="date" req value={addDays(TODAY, notice)} />
        <Field name="details" label="Anything you want to add" type="textarea" span />
      </FieldGrid>
    </Modal>
  );
}

// HR starts an exit (resignation, termination, retirement, end of contract)
export function ExitNewModal({ name }) {
  const db = getDB(), me = getUser().name;
  const onSubmit = d => { update(db => { const e = db.emp.find(z => z.name === d.name); const id = 'EX' + (++db.seq.exit); db.exits.unshift({ id, name: d.name, des: e.des, dep: e.dep, type: d.type, applied: TODAY, lwd: d.lwd, reason: d.reason, status: 'Serving notice', checklist: exitChecklist(0), fnf: { status: 'Not started', amt: 0 }, hist: [`${fmtD(TODAY)} · ${d.type} started by ${me}`] }); audit(db, 'Exit', `Started ${d.type.toLowerCase()} for ${d.name}, last day ${fmtD(d.lwd)}`, id); }); return `Exit started for ${d.name}`; };
  return (
    <Modal title="Start an exit" submit="Start exit" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" span value={name} options={db.emp.filter(e => e.st !== 'Resigned' && !db.exits.some(x => x.name === e.name && exitActive(x))).map(e => e.name)} />
        <Field name="type" label="Type" type="select" options={['Resignation', 'Termination', 'Retirement', 'End of contract']} />
        <Field name="lwd" label="Last working day" type="date" req value={addDays(TODAY, 30)} />
        <Field name="reason" label="Reason" req span />
      </FieldGrid>
    </Modal>
  );
}

// full and final settlement
export function FnfModal({ id }) {
  const x = getDB().exits.find(z => z.id === id), s = salary(x.name);
  const onSubmit = d => { update(db => { const z = db.exits.find(q => q.id === id); z.fnf = { amt: +d.amt, status: d.status }; if (d.status === 'Paid') z.checklist[5].done = true; z.hist.push(`${fmtD(TODAY)} · Settlement ${d.status.toLowerCase()} · ${inr(+d.amt)}`); audit(db, 'Exit', `Settlement for ${z.name}: ${d.status}, ${inr(+d.amt)}`, z.id); }); return 'Settlement saved'; };
  return (
    <Modal title="Full and final settlement" sub="Pending salary, leave encashment and deductions for unreturned assets." submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="amt" label="Net settlement (₹)" type="number" req min={0} value={x.fnf.amt || Math.round(s.net * daysBetween(x.lwd.slice(0, 8) + '01', x.lwd) / 30)} hint="Suggested: this month’s salary up to the last day" />
        <Field name="status" label="Status" type="select" options={['Not started', 'In progress', 'Paid']} value={x.fnf.status} />
      </FieldGrid>
    </Modal>
  );
}

// HR: mark someone as resigned straight away, skipping the notice period
export function MarkResignedModal({ id }) {
  const e = getDB().emp.find(z => z.id === id);
  const onSubmit = d => { markResigned(id, d.reason.trim()); };
  return (
    <Modal title={`Mark ${e.name} as resigned`} sub="Use this when the person has already left. It completes their exit today and turns off their sign-in. To run a notice period instead, use Start exit." submit="Mark as resigned" danger onSubmit={onSubmit}>
      <Field name="reason" label="Reason" req span ph="For example: left without serving notice" />
    </Modal>
  );
}
