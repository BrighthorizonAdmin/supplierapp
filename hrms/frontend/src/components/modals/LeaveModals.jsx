import { useEffect, useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import Table, { Td } from '../common/Table.jsx';
import Button from '../common/Button.jsx';
import { PersonCell } from '../common/Avatar.jsx';
import Seg from '../common/Seg.jsx';
import { getDB, getUser } from '../../store/store.js';
import { errorText } from '../../api/client.js';
import { isHR, empNames, leaveBal, leaveTypes, salary } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { leavesApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';
import { addDays, daysBetween, fmtD, inr } from '../../utils/format.js';
import { openModal, closeModal, toast, setUiKey } from '../../utils/ui.js';
import { lvRange } from '../../pages/Leave/leaveActions.js';

const overlaps = (name, from, to, skip) => getDB().leaves.some(l => l !== skip && l.name === name && ['Pending', 'Approved'].includes(l.status) && l.from <= to && l.to >= from);

// HR-057: before sending, the server says how many working days the dates take (weekly offs and holidays left out),
// how much of the balance is left and whether the days are still open (GET /api/leaves/preview). Reads the open form.
function LeavePreview({ fixedType, requestId, halfDay: fixedHalf }) {
  const [p, setP] = useState(null);
  useEffect(() => {
    const form = document.querySelector('#modalForm'); if (!form) return;
    let t = 0;
    const read = () => { const v = k => (form.elements[k] ? form.elements[k].value : ''); return { type: fixedType || v('type'), from: v('from'), to: v('to') || v('from'), halfDay: fixedHalf !== undefined ? String(fixedHalf && v('from') === v('to')) : String(v('halfDay') === 'yes') }; };
    const run = () => { clearTimeout(t); t = setTimeout(() => { const q = read(); if (!q.from || !q.type) return; leavesApi.preview({ ...q, ...(requestId ? { requestId } : {}) }).then(setP).catch(() => setP(null)); }, 250); };
    run(); form.addEventListener('input', run); form.addEventListener('change', run);
    return () => { clearTimeout(t); form.removeEventListener('input', run); form.removeEventListener('change', run); };
  }, []);
  if (!p) return null;
  const off = p.notCounted || [];
  return <div className={`mt-3 rounded-[9px] p-3 text-[12px] ${p.ok ? 't-info' : 't-warn'}`} data-leave-preview>
    {p.days ? <b>{`${p.days} working day${p.days === 1 ? '' : 's'}`}</b> : null}
    {off.length ? <span>{` · not counted: ${off.slice(0, 4).map(d => fmtD(d)).join(', ')}${off.length > 4 ? ` and ${off.length - 4} more` : ''} (weekly off or holiday)`}</span> : null}
    {p.remaining != null ? <span>{` · ${p.remaining} day${p.remaining === 1 ? '' : 's'} left before this request`}</span> : null}
    {p.message ? <div className="mt-1">{p.message}</div> : null}
  </div>;
}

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
        <Field name="type" label="Leave type" type="select" options={leaveTypes()} value={type && leaveTypes().includes(type) ? type : 'Casual leave'} />
        <Field name="from" label="From" type="date" req value={from || addDays(TODAY, 6)} />
        <Field name="to" label="To" type="date" req value={to || from || addDays(TODAY, 6)} />
        <Field name="halfDay" label="Half day" type="select" options={[['no', 'No'], ['yes', 'Yes (single date only)']]} value="no" />
        <Field name="reason" label="Reason" type="textarea" req span />
      </FieldGrid>
      <FieldGrid><Field name="doc" label="Supporting document (PDF, JPG or PNG)" type="file" span hint={`Needed for sick leave over ${(db.leavePolicy.find(p => p.t === 'Sick leave') || {}).docAfter || 2} days, e.g. a medical certificate`} /></FieldGrid>
      <LeavePreview />
    </Modal>
  );
}

// HR-057: HR/Admin record leave for an employee, already approved: POST /api/leaves/record. Used for days the
// employee can no longer apply for (locked for payroll); those are flagged for an arrears adjustment.
export function RecordLeaveModal() {
  const me = getUser().name, people = empNames().filter(n => n !== me).sort();
  const onSubmit = d => {
    if (d.to < d.from) { toast('“To” date must be on or after “From” date'); return false; }
    const halfDay = d.halfDay === 'yes', e = getDB().emp.find(x => x.name === d.name);
    if (halfDay && d.from !== d.to) { toast('A half day must be a single date'); return false; }
    return submit(() => leavesApi.record({ employeeId: e && e.id, type: d.type, from: d.from, to: d.to, halfDay, reason: d.reason }), { reload: ['leaves', 'dashboard'] });
  };
  return (
    <Modal title="Record leave" sub="For an employee, already approved. Days locked for payroll need a reason and are flagged for an arrears adjustment." submit="Record leave" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" options={people} value={people[0]} />
        <Field name="type" label="Leave type" type="select" options={leaveTypes().filter(t => t !== 'Optional holiday')} value="Casual leave" />
        <Field name="from" label="From" type="date" req value={TODAY} />
        <Field name="to" label="To" type="date" req value={TODAY} />
        <Field name="halfDay" label="Half day" type="select" options={[['no', 'No'], ['yes', 'Yes (single date only)']]} value="no" />
        <Field name="reason" label="Reason" type="textarea" req span ph="e.g. Was on sick leave; medical certificate received late" />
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
      <LeavePreview fixedType={l.type} requestId={id} halfDay={l.halfDay} />
    </Modal>
  );
}

export function LeavePolicyModal() {
  const db = getDB();
  return (
    <Modal title={`Leave policy ${TODAY.slice(0, 4)}`} wide footer={isHR() ? <Button kind="p" icon="pencil" onClick={() => openModal(<LeavePolicyEditModal />)}>Edit policy</Button> : null}>
      <Table cols={['Leave type', { t: 'Days a year', r: 1 }, 'Credited', 'Half days', 'Document needed', 'At year-end']}>
        {db.leavePolicy.filter(p => p.active !== false).map(p => <tr key={p.t}><Td className="font-semibold">{p.t}</Td><Td className="text-right num">{p.t === 'Comp-off' ? 'Earned' : p.days}</Td><Td>{p.t === 'Comp-off' ? 'By work' : p.credit || 'Yearly'}</Td><Td>{p.halfDay === false ? 'No' : 'Yes'}</Td><Td className="text-muted">{p.docAfter ? `Over ${p.docAfter} days` : '—'}</Td><Td className="text-[12px]"><span data-year-end={p.t}>{p.yearEnd}</span></Td></tr>)}
      </Table>
      <ul className="mt-3 text-[12px] text-muted flex flex-col gap-1"><li>{`Comp-off is earned by approved work on a weekly off or holiday: half a day from 4 hours, a full day from 8. It must be used within ${(db.leavePolicy.find(p => p.t === 'Comp-off') || {}).expires || 90} days of the day worked.`}</li><li>Loss of pay has no limit and is deducted in payroll.</li><li>Every leave request is approved by the reporting manager first and then by HR (final approval). Someone without a reporting manager goes straight to HR.</li></ul>
    </Modal>
  );
}

// HR-060: every credit and debit of the year with the running balance (GET /api/leaves/ledger). HR and managers can pick a person.
export function LeaveLedgerModal({ people = [] }) {
  const [emp, setEmp] = useState(''), [year, setYear] = useState(+TODAY.slice(0, 4)), [type, setType] = useState('');
  const [d, setD] = useState(null);
  useEffect(() => { let live = true; setD(null); leavesApi.ledger(year, emp).then(r => live && setD(r)).catch(e => live && setD({ error: errorText(e) })); return () => { live = false; }; }, [emp, year]);
  const rows = d && d.items ? d.items.filter(x => !type || x.type === type) : [], now = +TODAY.slice(0, 4);
  return (
    <Modal title="Leave ledger" sub="Every credit, carry-forward and leave taken. Lines are never edited: a change is a new line." wide>
      <div className="flex flex-wrap gap-2 mb-3">
        {people.length ? <select aria-label="Employee" className="field !h-8 !w-auto text-[12.5px]" value={emp} onChange={e => { setEmp(e.target.value); setType(''); }}><option value="">Myself</option>{people.map(p => <option key={p.id} value={p.id}>{`${p.name} · ${p.id}`}</option>)}</select> : null}
        <select aria-label="Year" className="field !h-8 !w-auto text-[12.5px]" value={year} onChange={e => setYear(+e.target.value)}>{[now + 1, now, now - 1].map(y => <option key={y} value={y}>{y}</option>)}</select>
        <select aria-label="Ledger leave type" className="field !h-8 !w-auto text-[12.5px]" value={type} onChange={e => setType(e.target.value)}><option value="">All types</option>{((d && d.totals) || []).map(t => <option key={t.type}>{t.type}</option>)}</select>
      </div>
      {!d ? <p className="text-[12.5px] text-muted">Loading…</p> : d.error ? <p className="text-[12.5px] x-bad">{d.error}</p> : <>
        <div className="flex flex-wrap gap-2 mb-3" data-ledger-totals="">{d.totals.map(t => <span key={t.type} className="rounded-[8px] bg-[rgb(var(--fill))] px-2.5 py-1.5 text-[12px]"><b className="font-semibold">{t.type}</b> <span className="num text-muted">{`${t.credits} − ${t.debits} = `}</span><b className="num">{t.balance}</b>{t.closed ? <span className="text-muted">{` · ${t.closed} moved out at the year-end close`}</span> : null}</span>)}</div>
        {rows.length ? <Table cols={['Date', 'Leave type', 'Entry', { t: 'Days', r: 1 }, { t: 'Balance', r: 1 }]}>{rows.map((x, i) => <tr key={i}><Td className="num whitespace-nowrap">{fmtD(x.date)}</Td><Td>{x.type}</Td><Td><div>{x.kind}</div><div className="text-[11px] text-muted">{x.text}</div></Td><Td className={`text-right num ${x.days < 0 ? 'x-bad' : ''}`}>{`${x.days > 0 ? '+' : '−'}${Math.abs(x.days)}`}</Td><Td className="text-right num font-semibold">{x.balance}</Td></tr>)}</Table> : <p className="text-[12.5px] text-muted">No entries for this year.</p>}
      </>}
    </Modal>
  );
}

export function LeavePolicyEditModal() {
  const P = getDB().leavePolicy.filter(p => p.active !== false && p.t !== 'Comp-off');
  const onSubmit = d => {
    const items = P.map((p, i) => ({ type: p.t, days: +d['d' + i], ...(p.t === 'Earned leave' ? { carry: +d['c' + i] || 0 } : {}), ...(p.t === 'Sick leave' ? { docAfter: +d.sickDoc || 0 } : {}) }));
    return submit(() => leavesApi.setPolicy(items), { reload: ['leaves'] });
  };
  return (
    <Modal title="Edit leave policy" sub="Changes apply to balances straight away and are written to the audit log." submit="Save policy" onSubmit={onSubmit}>
      <FieldGrid>
        {P.flatMap((p, i) => [
          <Field key={'d' + i} name={'d' + i} label={`${p.t}: days a year`} type="number" req min={0} step={0.5} value={p.days} />,
          p.t !== 'Earned leave' ? <div key={'c' + i} className="text-[12px] text-muted self-end pb-2">{p.yearEnd || 'Lapses at year-end'}</div> : <Field key={'c' + i} name={'c' + i} label={`${p.t}: carry forward (max days)`} type="number" min={0} max={60} value={p.carry} />
        ])}
        <Field name="sickDoc" label="Sick leave: document needed after (days)" type="number" min={0} span value={(P.find(p => p.t === 'Sick leave') || {}).docAfter || 0} />
      </FieldGrid>
    </Modal>
  );
}

export function DelegateModal() {
  const onSubmit = d => {
    if (d.end < d.start) { toast('“To” must be on or after “From”'); return false; }
    return submit(() => leavesApi.delegate({ to: d.to, start: d.start, end: d.end, note: d.note }), { reload: ['leaves', 'core'] });
  };
  return (
    <Modal title="Delegate my approvals" sub="While you are away, this person approves leave, overtime and claims for your team." submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="to" label="Delegate to" type="select" span options={(getDB().delegateTo || []).map(e => [e.employeeId, `${e.name} · ${e.designation}`])} hint="Managers, HR and Admin outside your own team (from the server)" />
        <Field name="start" label="From" type="date" req value={TODAY} />
        <Field name="end" label="To" type="date" req value={addDays(TODAY, 3)} />
        <Field name="note" label="Reason" span ph="e.g. Sales offsite" />
      </FieldGrid>
    </Modal>
  );
}

export function YearEndModal() {
  // HR-062 (decided 15 Dec 2026): a year is closed once it is over (from 1 January); this year can be previewed as it stands
  const now = +TODAY.slice(0, 4), [year, setYear] = useState(now - 1), open = year < now;
  const [d, setD] = useState({ loading: true });
  const load = () => { setD({ loading: true }); return leavesApi.yearEnd(year).then(setD).catch(err => setD({ error: errorText(err) })); };
  useEffect(() => { load(); }, [year]);
  const run = () => window.confirm(`Close the ${year} leave year for everyone? It runs once and cannot be undone.`) && submit(() => leavesApi.runYearEnd(year), { reload: ['leaves'] }).then(m => { toast(m); load(); }).catch(err => toast(errorText(err)));
  const rows = d.rows || [];
  return (
    <Modal title={`Leave year-end processing · ${year}`} wide footer={<><button type="button" className="btn btn-s" onClick={closeModal}>Close</button>{d.done || !open || d.laterClosed ? null : <Button kind="p" icon="calendar-check" onClick={run}>Run year-end close</Button>}</>}>
      <div className="flex items-center gap-2 mb-3" data-ye-year><Seg uiKey="ye-year" options={[[String(now - 1), String(now - 1)], [`${now} (preview)`, String(now)]]} value={String(year)} onChange={v => setYear(+v)} />{open ? null : <span className="text-[11.5px] text-muted">{`${now} can be closed from 1 Jan ${now + 1}, when its leave is final.`}</span>}</div>
      {d.loading ? <p className="text-[12.5px] text-muted">Loading…</p> : d.error ? <p className="text-[12.5px] x-bad">{d.error}</p> : <>
        {d.laterClosed && !d.done ? <p className="text-[12.5px] t-warn rounded-[9px] p-3 mb-3" data-ye-later>{year} can no longer be closed: {d.laterClosed} is already closed. This is a preview only.</p> : null}
        <p className="text-[12.5px] text-muted mb-3">{d.rules}{d.done ? ` Closed by ${d.ranBy} on ${fmtD(String(d.ranAt).slice(0, 10))}.` : ''}</p>
        <Table cols={['Employee', { t: 'Earned left', r: 1 }, { t: 'Carry forward', r: 1 }, { t: 'Encash (days)', r: 1 }, { t: 'Lapse', r: 1 }]}>
          {rows.map(r => <tr key={r.employeeId}><Td><PersonCell name={r.name} /></Td><Td className="text-right num">{r.earnedLeft}</Td><Td className="text-right num">{r.carry}</Td><Td className="text-right num">{r.encash}</Td><Td className="text-right num text-muted">{r.lapse}</Td></tr>)}
        </Table>
        <p className="text-[12.5px] mt-3">Total: <b className="num">{rows.reduce((a, r) => a + r.carry, 0)}</b> days carried forward, <b className="num">{rows.reduce((a, r) => a + r.encash, 0)}</b> days encashed with January payroll.</p>
      </>}
    </Modal>
  );
}
