import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import Table, { Td } from '../common/Table.jsx';
import Button from '../common/Button.jsx';
import { PersonCell } from '../common/Avatar.jsx';
import { getDB, getUser, update, audit, notify } from '../../store/store.js';
import { isHR, empNames, leaveBal, salary } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { addDays, daysBetween, fmtD, inr } from '../../utils/format.js';
import { openModal, closeModal, toast, setUiKey } from '../../utils/ui.js';
import { LEAVEFILES } from '../../utils/docs.js';
import { lvRange } from '../../pages/Leave/leaveActions.js';

const overlaps = (name, from, to, skip) => getDB().leaves.some(l => l !== skip && l.name === name && ['Pending', 'Approved'].includes(l.status) && l.from <= to && l.to >= from);

// "Apply leave". Prefill comes from Resubmit, holidays (optional holiday) or the quick-create menu.
export function ApplyLeaveModal({ name, type, from, to }) {
  const db = getDB(), me = getUser().name, sick = (db.leavePolicy.find(p => p.t === 'Sick leave') || {}).docAfter || 2;
  const onSubmit = d => {
    if (d.to < d.from) { toast('“To” date must be on or after “From” date'); return false; }
    const n = daysBetween(d.from, d.to) + 1, pol = db.leavePolicy.find(p => p.t === d.type), file = d.doc && d.doc.size ? d.doc : null;
    if (pol) {
      const bal = leaveBal(d.name).find(b => b[0] === d.type)[1];
      if (n > bal) { toast(`Only ${bal} day${bal === 1 ? '' : 's'} of ${d.type.toLowerCase()} left. Pick fewer days or Loss of pay.`); return false; }
      if (pol.docAfter && n > pol.docAfter && !file) { toast(`Attach a supporting document for ${d.type.toLowerCase()} over ${pol.docAfter} days`); return false; }
    }
    if (overlaps(d.name, d.from, d.to)) { toast('These dates overlap another leave request'); return false; }
    update(db => {
      const id = 'LV' + (++db.seq.leave), lv = { id, name: d.name, type: d.type, from: d.from, to: d.to, reason: d.reason, status: 'Pending' };
      if (file) { LEAVEFILES[id] = { url: URL.createObjectURL(file), name: file.name }; lv.doc = file.name; }
      lv.created = TODAY;
      db.leaves.unshift(lv);
    });
    setUiKey('leave-tab', d.name === me ? 'My requests' : 'To approve');
    return 'Leave request submitted for approval';
  };
  return (
    <Modal title="Apply leave" sub="Goes to your reporting manager. Anything over 5 days also needs HR." submit="Submit request" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" options={isHR() ? empNames() : [me]} value={name || me} />
        <Field name="type" label="Leave type" type="select" options={[...db.leavePolicy.map(p => p.t), 'Loss of pay']} value={type || 'Casual leave'} />
        <Field name="from" label="From" type="date" req value={from || addDays(TODAY, 6)} />
        <Field name="to" label="To" type="date" req value={to || from || addDays(TODAY, 6)} />
        <Field name="reason" label="Reason" type="textarea" req span />
        <Field name="doc" label="Supporting document" type="file" span hint={'Needed for sick leave longer than ' + sick + ' days'} />
      </FieldGrid>
    </Modal>
  );
}

// "Change leave request" for your own pending request
export function EditLeaveModal({ id }) {
  const l = getDB().leaves.find(x => x.id === id);
  const onSubmit = d => {
    if (d.to < d.from) { toast('“To” date must be on or after “From” date'); return false; }
    if (overlaps(l.name, d.from, d.to, l)) { toast('These dates overlap another leave request'); return false; }
    const pol = getDB().leavePolicy.find(p => p.t === l.type);
    if (pol) { const bal = leaveBal(l.name).find(b => b[0] === l.type)[1]; if (daysBetween(d.from, d.to) + 1 > bal) { toast(`Only ${bal} days of ${l.type.toLowerCase()} left`); return false; } }
    update(db => { const x = db.leaves.find(z => z.id === id); Object.assign(x, { from: d.from, to: d.to, reason: d.reason, mgrOk: undefined }); audit(db, 'Leave', `Amended ${x.type.toLowerCase()} to ${lvRange(x)}`, x.id); });
    return 'Leave request updated';
  };
  return (
    <Modal title="Change leave request" sub="The request goes back to your manager with the new dates." submit="Save changes" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="from" label="From" type="date" req value={l.from} />
        <Field name="to" label="To" type="date" req value={l.to} />
        <Field name="reason" label="Reason" type="textarea" req span value={l.reason} />
      </FieldGrid>
    </Modal>
  );
}

export function LeavePolicyModal() {
  const db = getDB();
  return (
    <Modal title="Leave policy 2026" wide footer={isHR() ? <Button kind="p" icon="pencil" onClick={() => openModal(<LeavePolicyEditModal />)}>Edit policy</Button> : null}>
      <Table cols={['Leave type', { t: 'Days a year', r: 1 }, { t: 'Carry forward', r: 1 }, 'Document needed']}>
        {db.leavePolicy.map(p => <tr key={p.t}><Td className="font-semibold">{p.t}</Td><Td className="text-right num">{p.days}</Td><Td className="text-right num">{p.carry ? `up to ${p.carry}` : '—'}</Td><Td className="text-muted">{p.docAfter ? `Over ${p.docAfter} days` : '—'}</Td></tr>)}
      </Table>
      <ul className="mt-3 text-[12px] text-muted flex flex-col gap-1"><li>Comp-off must be used within 30 days of the day worked.</li><li>Loss of pay has no limit and is deducted in payroll.</li><li>Leave over 5 days needs the manager and then HR.</li></ul>
    </Modal>
  );
}

export function LeavePolicyEditModal() {
  const P = getDB().leavePolicy;
  const onSubmit = d => {
    update(db => { db.leavePolicy.forEach((p, i) => { p.days = +d['d' + i]; p.carry = +d['c' + i] || 0; if (p.t === 'Sick leave') p.docAfter = +d.sickDoc || 0; }); audit(db, 'Leave', 'Updated leave policy', 'POLICY-2026'); });
    return 'Leave policy updated';
  };
  return (
    <Modal title="Edit leave policy" sub="Changes apply to balances straight away and are written to the audit log." submit="Save policy" onSubmit={onSubmit}>
      <FieldGrid>
        {P.flatMap((p, i) => [
          <Field key={'d' + i} name={'d' + i} label={`${p.t}: days a year`} type="number" req min={0} step={0.5} value={p.days} />,
          <Field key={'c' + i} name={'c' + i} label={`${p.t}: carry forward`} type="number" min={0} value={p.carry} />
        ])}
        <Field name="sickDoc" label="Sick leave: document needed after (days)" type="number" min={0} span value={(P.find(p => p.t === 'Sick leave') || {}).docAfter || 0} />
      </FieldGrid>
    </Modal>
  );
}

export function DelegateModal() {
  const me = getUser().name;
  const onSubmit = d => {
    if (d.end < d.start) { toast('“To” must be on or after “From”'); return false; }
    update(db => { const id = 'DG' + (++db.seq.dg); db.delegations.push({ id, from: me, to: d.to, start: d.start, end: d.end, note: d.note }); audit(db, 'Leave', `Delegated approvals to ${d.to} (${fmtD(d.start)} – ${fmtD(d.end)})`, id); });
    return `Approvals delegated to ${d.to}`;
  };
  return (
    <Modal title="Delegate my approvals" sub="While you are away, this person approves leave, overtime and claims for your team." submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="to" label="Delegate to" type="select" span options={empNames().filter(n => n !== me)} />
        <Field name="start" label="From" type="date" req value={TODAY} />
        <Field name="end" label="To" type="date" req value={addDays(TODAY, 3)} />
        <Field name="note" label="Reason" span ph="e.g. Sales offsite" />
      </FieldGrid>
    </Modal>
  );
}

export function YearEndModal() {
  const db = getDB(), ep = db.leavePolicy.find(p => p.t === 'Earned leave') || { carry: 30 };
  const rows = db.emp.filter(e => e.st !== 'Resigned').map(e => {
    const b = leaveBal(e.name), el = (b.find(x => x[0] === 'Earned leave') || [0, 0])[1], cl = (b.find(x => x[0] === 'Casual leave') || [0, 0])[1];
    const carry = Math.min(el, ep.carry), enc = Math.min(Math.max(el - carry, 0), 10), lapse = Math.max(el - carry - enc, 0) + cl;
    const pd = Math.round(salary(e.name).earn[0][1] / 26);
    return { e, el, carry, enc, lapse, amt: enc * pd };
  });
  const run = () => {
    update(db => { db.settings.yearEnd = TODAY; audit(db, 'Leave', 'Ran leave year-end close for 2026 (carry-forward, encashment, lapse)', 'YE-2026'); notify(db, 'calendar-check', '2026 leave year closed. 2027 balances open on 1 January.'); });
    closeModal(); toast('Year-end close recorded; 2027 balances open on 1 January');
  };
  return (
    <Modal title="Leave year-end processing · 2026" wide footer={<><button type="button" className="btn btn-s" onClick={closeModal}>Close</button><Button kind="p" icon="calendar-check" onClick={run}>Run year-end close</Button></>}>
      <p className="text-[12.5px] text-muted mb-3">Earned leave carries forward up to {ep.carry} days; up to 10 more days are encashed at basic ÷ 26. Casual, sick and optional-holiday leave lapse. Comp-off older than 30 days lapses.</p>
      <Table cols={['Employee', { t: 'Earned left', r: 1 }, { t: 'Carry forward', r: 1 }, { t: 'Encash', r: 1 }, { t: 'Lapse', r: 1 }, { t: 'Encashment', r: 1 }]}>
        {rows.map(r => <tr key={r.e.id}><Td><PersonCell name={r.e.name} /></Td><Td className="text-right num">{r.el}</Td><Td className="text-right num">{r.carry}</Td><Td className="text-right num">{r.enc}</Td><Td className="text-right num text-muted">{r.lapse}</Td><Td className="text-right num font-semibold">{r.amt ? inr(r.amt) : '—'}</Td></tr>)}
      </Table>
      <p className="text-[12.5px] mt-3">Total encashment: <b className="num">{inr(rows.reduce((a, r) => a + r.amt, 0))}</b>, paid with January payroll.</p>
    </Modal>
  );
}
