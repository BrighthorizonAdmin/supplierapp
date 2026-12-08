import { useEffect, useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import Table, { Td } from '../common/Table.jsx';
import Button from '../common/Button.jsx';
import { PersonCell } from '../common/Avatar.jsx';
import { getDB, getUser } from '../../store/store.js';
import { errorText } from '../../api/client.js';
import { isHR, empNames, leaveBal, salary } from '../../utils/hr.js';
import { TODAY, LEAVE_TYPES } from '../../data/constants.js';
import { leavesApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';
import { addDays, daysBetween, fmtD, inr } from '../../utils/format.js';
import { openModal, closeModal, toast, setUiKey } from '../../utils/ui.js';
import { lvRange } from '../../pages/Leave/leaveActions.js';

const overlaps = (name, from, to, skip) => getDB().leaves.some(l => l !== skip && l.name === name && ['Pending', 'Approved'].includes(l.status) && l.from <= to && l.to >= from);

// "Apply leave": POST /api/leaves for the signed-in user. The server checks the balance (including requests
// still waiting), overlaps and dates, and sends it to the reporting manager.
export function ApplyLeaveModal({ type, from, to }) {
  const db = getDB(), me = getUser().name;
  const onSubmit = d => {
    if (d.to < d.from) { toast('“To” date must be on or after “From” date'); return false; }
    const halfDay = d.halfDay === 'yes';
    if (halfDay && d.from !== d.to) { toast('A half day must be a single date'); return false; }
    if (overlaps(me, d.from, d.to)) { toast('These dates overlap another leave request'); return false; }
    // with a document: multipart; the server requires one when the policy says so
    const call = d.doc && d.doc.size ? () => { const fd = new FormData(); ['type', 'from', 'to', 'reason'].forEach(k => fd.append(k, d[k])); fd.append('halfDay', String(halfDay)); fd.append('file', d.doc); return leavesApi.applyWithFile(fd); }
      : () => leavesApi.apply({ type: d.type, from: d.from, to: d.to, reason: d.reason, halfDay });
    return submit(call, { reload: ['leaves', 'dashboard'] })
      .then(msg => { setUiKey('leave-tab', 'My requests'); return msg || 'Leave request submitted for approval'; });
  };
  return (
    <Modal title="Apply leave" sub="Goes to your reporting manager first, then to HR for the final approval." submit="Submit request" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" options={[me]} value={me} hint="Leave is applied for yourself" />
        <Field name="type" label="Leave type" type="select" options={LEAVE_TYPES} value={type && LEAVE_TYPES.includes(type) ? type : 'Casual leave'} />
        <Field name="from" label="From" type="date" req value={from || addDays(TODAY, 6)} />
        <Field name="to" label="To" type="date" req value={to || from || addDays(TODAY, 6)} />
        <Field name="halfDay" label="Half day" type="select" options={[['no', 'No'], ['yes', 'Yes (single date only)']]} value="no" />
        <Field name="reason" label="Reason" type="textarea" req span />
      </FieldGrid>
      <FieldGrid><Field name="doc" label="Supporting document (PDF, JPG or PNG)" type="file" span hint={`Needed for sick leave over ${(db.leavePolicy.find(p => p.t === 'Sick leave') || {}).docAfter || 2} days, e.g. a medical certificate`} /></FieldGrid>
    </Modal>
  );
}

// "Change leave request" for your own pending request
export function EditLeaveModal({ id }) {
  const l = getDB().leaves.find(x => x.id === id);
  const onSubmit = d => {
    if (d.to < d.from) { toast('“To” date must be on or after “From” date'); return false; }
    if (overlaps(l.name, d.from, d.to, l)) { toast('These dates overlap another leave request'); return false; }
    // the server checks the balance (including other open requests) and overlaps again
    return submit(() => leavesApi.edit(id, { from: d.from, to: d.to, reason: d.reason, halfDay: l.halfDay && d.from === d.to }), { reload: ['leaves'] });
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
    <Modal title={`Leave policy ${TODAY.slice(0, 4)}`} wide footer={isHR() ? <Button kind="p" icon="pencil" onClick={() => openModal(<LeavePolicyEditModal />)}>Edit policy</Button> : null}>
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
    const items = P.map((p, i) => ({ type: p.t, days: +d['d' + i], carry: +d['c' + i] || 0, ...(p.t === 'Sick leave' ? { docAfter: +d.sickDoc || 0 } : {}) }));
    return submit(() => leavesApi.setPolicy(items), { reload: ['leaves'] });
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
    return submit(() => leavesApi.delegate({ to: d.to, start: d.start, end: d.end, note: d.note }), { reload: ['leaves', 'core'] });
  };
  return (
    <Modal title="Delegate my approvals" sub="While you are away, this person approves leave, overtime and claims for your team." submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="to" label="Delegate to" type="select" span options={getDB().emp.filter(e => e.name !== me && e.st !== 'Exited').map(e => [e.id, `${e.name} · ${e.des}`])} hint="A manager, HR or Admin; the server checks" />
        <Field name="start" label="From" type="date" req value={TODAY} />
        <Field name="end" label="To" type="date" req value={addDays(TODAY, 3)} />
        <Field name="note" label="Reason" span ph="e.g. Sales offsite" />
      </FieldGrid>
    </Modal>
  );
}

export function YearEndModal() {
  // this year can be closed from December; before that the popup shows last year
  const year = +TODAY.slice(0, 4) - (TODAY.slice(5, 7) === '12' ? 0 : 1);
  const [d, setD] = useState({ loading: true });
  const load = () => leavesApi.yearEnd(year).then(setD).catch(err => setD({ error: errorText(err) }));
  useEffect(() => { load(); }, []);
  const run = () => window.confirm(`Close the ${year} leave year for everyone? It runs once and cannot be undone.`) && submit(() => leavesApi.runYearEnd(year), { reload: ['leaves'] }).then(m => { toast(m); load(); }).catch(err => toast(errorText(err)));
  const rows = d.rows || [];
  return (
    <Modal title={`Leave year-end processing · ${year}`} wide footer={<><button type="button" className="btn btn-s" onClick={closeModal}>Close</button>{d.done ? null : <Button kind="p" icon="calendar-check" onClick={run}>Run year-end close</Button>}</>}>
      {d.loading ? <p className="text-[12.5px] text-muted">Loading…</p> : d.error ? <p className="text-[12.5px] x-bad">{d.error}</p> : <>
        <p className="text-[12.5px] text-muted mb-3">{d.rules}{d.done ? ` Closed by ${d.ranBy} on ${fmtD(String(d.ranAt).slice(0, 10))}.` : ''}</p>
        <Table cols={['Employee', { t: 'Earned left', r: 1 }, { t: 'Carry forward', r: 1 }, { t: 'Encash (days)', r: 1 }, { t: 'Lapse', r: 1 }]}>
          {rows.map(r => <tr key={r.employeeId}><Td><PersonCell name={r.name} /></Td><Td className="text-right num">{r.earnedLeft}</Td><Td className="text-right num">{r.carry}</Td><Td className="text-right num">{r.encash}</Td><Td className="text-right num text-muted">{r.lapse}</Td></tr>)}
        </Table>
        <p className="text-[12.5px] mt-3">Total: <b className="num">{rows.reduce((a, r) => a + r.carry, 0)}</b> days carried forward, <b className="num">{rows.reduce((a, r) => a + r.encash, 0)}</b> days encashed with January payroll.</p>
      </>}
    </Modal>
  );
}
