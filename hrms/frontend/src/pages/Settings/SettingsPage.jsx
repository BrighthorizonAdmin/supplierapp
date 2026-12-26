// HR settings (Admin, HR): offices, the company leave policy, payroll rules and each employee's salary structure.
// Every tab reads and saves through the server; nothing is calculated or stored only in the browser.
import { atOffice } from '../../utils/attendance.js';
import BankFormatsTab from './BankFormatsTab.jsx';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Button from '../../components/common/Button.jsx';
import Icon from '../../components/common/Icon.jsx';
import Pill from '../../components/common/Pill.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';
import { SecLabel } from '../../components/common/misc.jsx';
import { useStore, getDB, store } from '../../store/store.js';
import { officesApi, leavesApi, payrollApi, employeesApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act, submit } from '../../utils/act.js';
import { TODAY } from '../../data/constants.js';
import { fmtDY, fmtMY, inr } from '../../utils/format.js';
import { openModal, toast } from '../../utils/ui.js';

const TABS = [['offices', 'Offices', 'building-2'], ['leave', 'Leave policy', 'plane'], ['payroll', 'Payroll', 'wallet'], ['salary', 'Salary structure', 'indian-rupee'], ['banks', 'Bank formats', 'landmark']];

export default function SettingsPage() {
  const { role } = useStore();
  const [sp, setSp] = useSearchParams();
  const tab = TABS.some(t => t[0] === sp.get('tab')) ? sp.get('tab') : 'offices';
  return (
    <>
      <PageHead title="Settings" sub="Company rules that HR and Admin keep up to date. Changes are recorded in the audit log." />
      <nav className="flex gap-1 mb-3 border-b border-line overflow-x-auto" aria-label="Settings sections">
        {TABS.map(([k, label, ic]) => <button key={k} type="button" onClick={() => setSp(k === 'offices' ? {} : { tab: k }, { replace: true })} className={`px-3 py-2 text-[13px] font-medium whitespace-nowrap border-b-2 -mb-px inline-flex items-center gap-1.5 ${tab === k ? 'border-acc text-ink' : 'border-transparent text-muted hover:text-ink'}`}><Icon name={ic} className="w-4 h-4" />{label}</button>)}
      </nav>
      {tab === 'leave' ? <LeaveTab /> : tab === 'payroll' ? <PayrollTab admin={role === 'admin'} /> : tab === 'salary' ? <SalaryTab /> : tab === 'banks' ? <BankFormatsTab admin={role === 'admin'} /> : <OfficesTab />}
    </>
  );
}

/* ── Offices: name, state (decides the holiday list and professional tax), open or closed ── */
function OfficeModal({ o }) {
  const states = getDB().states || [];
  const geo = d => ({ lat: d.lat.trim(), lng: d.lng.trim(), radius: d.radius }); // empty latitude and longitude: Office check-ins are not measured
  const onSubmit = d => submit(() => (o ? officesApi.update(o.name, { name: d.name, state: d.state, city: d.city, address: d.address, ...geo(d) }) : officesApi.create({ name: d.name, state: d.state, city: d.city, address: d.address, ...geo(d) })), { reload: ['schedule', 'core'] });
  return (
    <Modal title={o ? `Edit ${o.name}` : 'Add an office'} sub="The state decides which holiday list and professional tax slabs apply." submit={o ? 'Save' : 'Add office'} onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Office name" req ph="e.g. Hyderabad HQ" value={o ? o.name : ''} hint={o ? 'Renaming also moves the people, openings and joiners of this office' : undefined} />
        <Field name="state" label="State" type="select" req options={[['', 'Choose a state'], ...states]} value={o ? o.state || '' : ''} />
        <Field name="city" label="City" value={o ? o.city || '' : ''} />
        <Field name="address" label="Address" type="textarea" span value={o ? o.address || '' : ''} />
        <Field name="lat" label="Office latitude" ph="e.g. 17.45113" value={o && o.lat != null ? String(o.lat) : ''} hint="For Office check-ins: copy it from Google Maps (right-click the building)" />
        <Field name="lng" label="Office longitude" ph="e.g. 78.39298" value={o && o.lng != null ? String(o.lng) : ''} />
        <Field name="radius" label="Office radius (metres)" type="number" min={20} max={5000} step={1} value={o ? o.radius || 200 : 200} hint="Office check-ins further away show a warning; they are never blocked" />
      </FieldGrid>
    </Modal>
  );
}
function OfficesTab() {
  const { db } = useStore();
  const list = db.offices || [];
  const [pt, setPt] = useState(null);
  useEffect(() => { payrollApi.settings().then(r => setPt(Object.keys((r.item && r.item.pt && r.item.pt.slabs) || {}))).catch(() => setPt([])); }, []);
  const yr = TODAY.slice(0, 4);
  const hols = (st, office) => (db.holidays || []).filter(h => h.state === st && atOffice(h, office) && String(h.date).startsWith(yr) && h.type !== 'Optional').length;
  const setActive = (o, active) => act(() => officesApi.update(o.name, { active }), { reload: ['schedule', 'core'] });
  const missing = (text, to, label) => <span className="inline-flex items-center gap-1.5"><Pill tone="warn">{text}</Pill><Link to={to} className="text-[11.5px] text-acc hover:underline">{label}</Link></span>;
  return (
    <Card title="Offices" sub="Where people work. The state decides the holiday list and professional tax. An office with people in it cannot be closed." flush action={<Button kind="p" icon="plus" onClick={() => openModal(<OfficeModal />)}>Add office</Button>}>
      {list.length ? <Table cols={['Office', 'State', { t: 'People', r: 1 }, `Holidays ${yr}`, 'Professional tax', 'Check-in location', 'Status', '']}>{list.map(o => { const h = o.state ? hols(o.state, o.name) : 0; return (
        <tr key={o.name} data-office={o.name}>
          <Td><div className="font-semibold">{o.name}</div>{o.city || o.address ? <div className="text-[11.5px] text-muted max-w-[260px] truncate" title={[o.address, o.city].filter(Boolean).join(', ')}>{[o.city, o.address].filter(Boolean).join(' · ')}</div> : null}</Td><Td>{o.state || <span className="x-warn">No state set</span>}</Td>
          <Td className="num text-right">{o.employees ? <Link to="/hr-employees" className="hover:underline">{o.employees}</Link> : 0}</Td>
          <Td>{!o.state ? <span className="text-muted">—</span> : h ? <Pill tone="good">{h} holidays</Pill> : missing('No list', '/hr-holidays', 'Add holidays')}</Td>
          <Td>{!o.state ? <span className="text-muted">—</span> : pt === null ? <span className="text-muted">…</span> : pt.includes(o.state) ? <Pill tone="good">Slabs set</Pill> : missing('No slabs', '/hr-settings?tab=payroll', 'Payroll settings')}</Td>
          <Td><span data-office-geo={o.name}>{o.lat != null && o.lng != null ? <a href={`https://www.google.com/maps?q=${o.lat},${o.lng}`} target="_blank" rel="noopener noreferrer" className="text-[12px] text-acc hover:underline whitespace-nowrap">{`${o.lat}, ${o.lng} · ${o.radius || 200} m`}</a> : <Pill tone="warn">Not set</Pill>}</span></Td>
          <Td><Pill tone={o.active === false ? 'neu' : 'good'}>{o.active === false ? 'Closed' : 'Open'}</Pill></Td>
          <Td className="text-right whitespace-nowrap"><span className="inline-flex gap-1.5">
            <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<OfficeModal o={o} />)}>Edit</Button>
            {o.active === false ? <Button kind="s !h-7" icon="rotate-ccw" onClick={() => setActive(o, true)}>Reopen</Button> : <Button kind="s !h-7 disabled:opacity-40 disabled:cursor-not-allowed" icon="circle-x" disabled={o.employees > 0} title={o.employees > 0 ? 'Move the people first' : undefined} onClick={() => setActive(o, false)}>Close</Button>}
          </span></Td>
        </tr>); })}</Table> : <EmptyRow>No offices yet.</EmptyRow>}
    </Card>
  );
}

/* ── Leave policy: yearly days, carry forward and when a document is needed, per leave type; custom quotas per employee ── */
function LeaveTab() {
  const { db } = useStore();
  const pol = db.leavePolicy || [];
  const [busy, setBusy] = useState(false);
  const save = ev => {
    ev.preventDefault();
    const f = ev.currentTarget, v = (t, k) => f.elements[`${t}|${k}`].value;
    const items = pol.map(p => p.t === 'Comp-off' ? { type: p.t, expires: Number(v(p.t, 'expires')), halfDay: f.elements[`${p.t}|halfDay`].checked } : ({ type: p.t, days: Number(v(p.t, 'days')), docAfter: Number(v(p.t, 'docAfter')), credit: v(p.t, 'credit'), halfDay: f.elements[`${p.t}|halfDay`].checked, ...(p.custom ? { active: f.elements[`${p.t}|active`].checked } : {}), ...(p.t === 'Earned leave' ? { carry: Number(v(p.t, 'carry')) } : {}) }));
    setBusy(true); act(() => leavesApi.setPolicy(items), { reload: ['leaves'] }).finally(() => setBusy(false));
  };
  const custom = db.emp.filter(e => e.st !== 'Exited' && e.leaveOv && Object.keys(e.leaveOv).length);
  return (
    <>
      <Card title="Leave types" sub="Balances follow these numbers straight away. Monthly: a twelfth is credited on the 1st of each month, from the joining month" flush action={<Button icon="plus" onClick={() => openModal(<LeaveTypeModal />)}>Add leave type</Button>}>
        {pol.length ? <form onSubmit={save} key={JSON.stringify(pol)}>
          <Table cols={['Leave type', { t: 'Days a year', r: 1 }, { t: 'Carry forward (max days)', r: 1 }, { t: 'Document needed after (days)', r: 1 }, 'Credited', 'Half days', 'In use', 'At year-end']}>{pol.map(p => p.t === 'Comp-off' ? (
            <tr key={p.t}><Td className="font-semibold">{p.t}</Td><td colSpan={4} className="px-4 py-2 text-[12.5px]">Earned by approved work on a weekly off or holiday, never paid: half a day from 4 hours, a full day from 8. Use within <input type="number" name={`${p.t}|expires`} aria-label="Comp-off days to use" className="field !h-8 !w-20 text-right inline-block mx-1" min={1} max={365} defaultValue={p.expires || 90} /> days of the day worked.</td>
              <Td><input type="checkbox" name={`${p.t}|halfDay`} aria-label={`${p.t} half days`} defaultChecked={p.halfDay !== false} /></Td><Td><span className="text-[11.5px] text-muted">Always</span></Td><Td className="text-[12px] text-muted"><span data-year-end={p.t}>{p.yearEnd}</span></Td></tr>
          ) : (
            <tr key={p.t}><Td className="font-semibold">{p.t}</Td>
              {[['days', 0.5, 60], ['carry', 1, 60], ['docAfter', 1, 30]].map(([k, step, max]) => (k === 'carry' && p.t !== 'Earned leave') ? <Td key={k} className="text-right text-muted" title="Only Earned leave carries forward">—</Td> : <Td key={k} className="text-right"><input type="number" name={`${p.t}|${k}`} aria-label={`${p.t} ${k}`} className="field !h-8 !w-24 text-right inline-block" min={0} max={max} step={step} defaultValue={p[k] ?? 0} /></Td>)}
              <Td><select name={`${p.t}|credit`} aria-label={`${p.t} credited`} className="field !h-8 !w-auto text-[12.5px]" defaultValue={p.credit || 'Yearly'}><option>Yearly</option><option>Monthly</option></select></Td>
              <Td><input type="checkbox" name={`${p.t}|halfDay`} aria-label={`${p.t} half days`} defaultChecked={p.halfDay !== false} /></Td>
              <Td>{p.custom ? <input type="checkbox" name={`${p.t}|active`} aria-label={`${p.t} in use`} defaultChecked={p.active !== false} /> : <span className="text-[11.5px] text-muted">Always</span>}</Td>
              <Td className="text-[12px] text-muted"><span data-year-end={p.t}>{p.yearEnd}</span></Td>
            </tr>
          ))}</Table>
          <div className="flex justify-end p-3 border-t border-line"><button type="submit" className="btn btn-p" disabled={busy}><Icon name="save" />Save leave policy</button></div>
        </form> : <EmptyRow>Loading the leave policy…</EmptyRow>}
      </Card>
      <div className="mt-3"><Card title="Custom leave quotas" sub="People who get a different number of days than the company policy" flush action={<Button icon="user-cog" onClick={() => openModal(<LeaveOverrideModal />)}>Set for an employee</Button>}>
        {custom.length ? <Table cols={['Employee', 'Custom quota', '']}>{custom.map(e => (
          <tr key={e.id}><Td><div className="font-semibold">{e.name}</div><div className="font-mono">{e.id}</div></Td><Td>{Object.entries(e.leaveOv).map(([k, n]) => `${k} ${n}`).join(' · ')}</Td>
            <Td className="text-right">{ownQuota(e.id) ? <span className="text-[11.5px] text-muted">Your own: another HR user or Admin changes it</span> : <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<LeaveOverrideModal id={e.id} />)}>Change</Button>}</Td></tr>
        ))}</Table> : <EmptyRow>Everyone follows the company policy.</EmptyRow>}
      </Card></div>
    </>
  );
}
// HR-065: a new paid leave type; it appears in Apply leave and in everyone's balance
function LeaveTypeModal() {
  const onSubmit = d => submit(() => leavesApi.setPolicy([{ type: d.type.trim(), days: Number(d.days), docAfter: Number(d.docAfter) || 0, credit: d.credit, halfDay: d.halfDay === 'yes' }]), { reload: ['leaves'] });
  return (
    <Modal title="Add a leave type" sub="A paid leave type everyone can apply for. It can be switched off later, not deleted." submit="Add type" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="type" label="Name" req ph="e.g. Bereavement leave" />
        <Field name="days" label="Days a year" type="number" req min={0} max={60} step={0.5} />
        <Field name="credit" label="Credited" type="select" options={['Yearly', 'Monthly']} />
        <Field name="halfDay" label="Half days" type="select" options={[['yes', 'Allowed'], ['no', 'Full days only']]} />
        <Field name="docAfter" label="Document needed after (days)" type="number" min={0} max={30} value={0} hint="0 = never" />
      </FieldGrid>
    </Modal>
  );
}
// HR-066 (decided 15 Dec 2026): HR does not set their own quota (Admin may); the server refuses it too
const ownQuota = id => store.role !== 'admin' && !!store.self && store.self.id === id;
function LeaveOverrideModal({ id }) {
  const db = getDB(), pol = (db.leavePolicy || []).filter(p => p.active !== false && p.t !== 'Comp-off');
  const [emp, setEmp] = useState(id || '');
  const e = db.emp.find(x => x.id === emp), ov = (e && e.leaveOv) || {};
  const onSubmit = d => {
    if (!emp) { toast('Choose an employee'); return false; }
    const overrides = {};
    pol.forEach(p => { const v = String(d['ov|' + p.t] ?? '').trim(); if (v !== '') overrides[p.t] = Number(v); });
    return submit(() => employeesApi.leavePolicy(emp, overrides, d.note), { reload: ['core', 'leaves'] });
  };
  return (
    <Modal title="Custom leave quota" sub="Leave a box empty to use the company policy for that type. Empty everywhere = back to the policy. A quota cannot go below leave already approved." submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        {id ? null : <Field name="emp" label="Employee" type="select" span req options={[['', 'Choose an employee'], ...db.emp.filter(x => x.st !== 'Exited' && !ownQuota(x.id)).map(x => [x.id, `${x.name} · ${x.id}`])]} onChange={ev => setEmp(ev.target.value)} />}
      </FieldGrid>
      <div key={emp} className="grid grid-cols-2 gap-3 mt-3">{pol.map(p => (
        <Field key={p.t} name={'ov|' + p.t} label={`${p.t} (policy ${p.days})`} type="number" min={0} max={365} step={0.5} value={ov[p.t] ?? ''} />
      ))}</div>
      <div className="mt-3"><Field name="note" label="Reason (shown in the employee's history)" ph="e.g. Agreed in the offer letter" /></div>
    </Modal>
  );
}

// HR-091: who ticked "checked against the current rules", and when
const Checked = ({ v }) => (v && v.verified && v.verifiedBy ? <span className="text-[11px] text-muted" data-checked-by>by {v.verifiedBy}{v.verifiedAt ? ` on ${fmtDY(String(v.verifiedAt).slice(0, 10))}` : ''}</span> : null);

// HR-092: professional tax slabs per state – add a state, add or remove a slab row, remove a state (the server refuses a state
// that an active office is in). Values are read by the payroll form through the input names and the two hidden fields.
function PtEditor({ slabs0, admin }) {
  const [rows, setRows] = useState(() => JSON.parse(JSON.stringify(slabs0))), [removed, setRemoved] = useState([]), [add, setAdd] = useState('');
  const states = (getDB().states || []).filter(x => !rows[x]);
  const set = (st, i, k, v) => setRows(r => ({ ...r, [st]: r[st].map((x, j) => (j === i ? { ...x, [k]: v === '' ? '' : Number(v) } : x)) }));
  const addRow = st => setRows(r => { const l = r[st], prev = l.length > 1 ? l[l.length - 2].upTo || 0 : 0; return { ...r, [st]: [...l.slice(0, -1), { upTo: prev + 5000, amount: l[l.length - 1].amount }, l[l.length - 1]] }; });
  const delRow = (st, i) => setRows(r => ({ ...r, [st]: r[st].filter((_, j) => j !== i) }));
  return (
    <>
      <input type="hidden" name="ptRows" value={JSON.stringify(Object.fromEntries(Object.entries(rows).map(([st, l]) => [st, l.length])))} />
      <input type="hidden" name="ptRemove" value={JSON.stringify(removed)} />
      <div className="grid md:grid-cols-2 gap-4" data-pt-editor>{Object.entries(rows).map(([st, l]) => (
        <div key={st} data-pt-state={st}><div className="flex items-center gap-2"><SecLabel>{st}</SecLabel><span className="flex-1" />{admin ? <button type="button" className="text-[11.5px] text-acc underline" onClick={() => { setRows(r => { const n = { ...r }; delete n[st]; return n; }); if (slabs0[st]) setRemoved(x => [...x, st]); }}>Remove state</button> : null}</div>
          <table className="w-full text-[12.5px]"><thead><tr><th className="text-left font-medium text-muted py-1">Monthly gross up to (₹)</th><th className="text-left font-medium text-muted py-1">Tax (₹)</th><th /></tr></thead><tbody>{l.map((r, i) => (
            <tr key={i}><td className="py-1 pr-3">{i === l.length - 1 ? <span className="text-muted">Above that</span> : <input type="number" name={`pt|${st}|${i}|upTo`} aria-label={`${st} slab ${i + 1} limit`} value={r.upTo ?? ''} onChange={e => set(st, i, 'upTo', e.target.value)} disabled={!admin} className="field !h-8" min={0} />}</td>
              <td className="py-1"><input type="number" name={`pt|${st}|${i}|amount`} aria-label={`${st} slab ${i + 1} amount`} value={r.amount ?? ''} onChange={e => set(st, i, 'amount', e.target.value)} disabled={!admin} className="field !h-8" min={0} max={2500} /></td>
              <td className="py-1 pl-1 w-6">{admin && l.length > 1 && i < l.length - 1 ? <button type="button" aria-label={`Remove ${st} slab ${i + 1}`} className="text-muted hover:text-ink" onClick={() => delRow(st, i)}>×</button> : null}</td></tr>
          ))}</tbody></table>
          {admin ? <button type="button" className="text-[11.5px] text-acc underline mt-1" onClick={() => addRow(st)}>Add slab row</button> : null}
        </div>
      ))}</div>
      {admin ? <div className="flex items-center gap-2 mt-3"><select aria-label="State to add" className="field !h-8 !w-[220px] text-[12px]" value={add} onChange={e => setAdd(e.target.value)}><option value="">Add a state…</option>{states.map(x => <option key={x} value={x}>{x}</option>)}</select>
        <button type="button" className="btn btn-s !h-8" disabled={!add} onClick={() => { setRows(r => ({ ...r, [add]: [{ upTo: 15000, amount: 0 }, { upTo: null, amount: 200 }] })); setRemoved(x => x.filter(y => y !== add)); setAdd(''); }}>Add state</button>
        <span className="text-[11px] text-muted">A state without professional tax: one slab of ₹0.</span></div> : null}
    </>
  );
}

// HR-092 (decided 16 Dec 2026): people who would get no professional tax; HR review waits until each is fixed or has an exception
function PtGapsCard() {
  const [g, setG] = useState(null), [why, setWhy] = useState({});
  const load = () => payrollApi.ptGaps().then(setG).catch(e => setG({ error: errorText(e) }));
  useEffect(() => { load(); }, []);
  if (!g) return null;
  const hr = ['admin', 'hr'].includes(store.role);
  const ex = (id, exempt) => payrollApi.setPtExemption(id, exempt, why[id] || '').then(r => { toast(r.message); load(); }).catch(e => toast(errorText(e)));
  return (
    <div className="mt-3"><Card flush title="People without professional tax" sub="HR review is not completed while someone here has no exception. Fix the office or its state, add the state's slabs, or record why no PT is deducted.">
      {g.error ? <div className="p-4 text-[12.5px] x-bad">{g.error}</div> : <>
        {g.people.length ? <Table cols={['Employee', 'Office', 'Why', '']}>{g.people.map(p => <tr key={p.employeeId} data-pt-gap={p.employeeId}><Td>{p.name}<div className="text-[11px] text-muted font-mono">{p.employeeId}</div></Td><Td>{p.office || '—'}</Td><Td className="x-warn">{p.why}</Td>
          <Td>{hr ? <div className="flex items-center gap-1.5"><input className="field !h-7 text-[12px] !w-[220px]" placeholder="Reason for no PT (e.g. exempt by law)" aria-label={`PT exception reason for ${p.name}`} value={why[p.employeeId] || ''} onChange={e => setWhy(w => ({ ...w, [p.employeeId]: e.target.value }))} /><Button kind="s !h-7" disabled={(why[p.employeeId] || '').trim().length < 5} onClick={() => ex(p.employeeId, true)}>Record exception</Button></div> : null}</Td></tr>)}</Table> : <EmptyRow>Everyone has professional tax slabs or a recorded exception.</EmptyRow>}
        {g.exempt.length ? <div className="px-4 py-3 border-t border-line text-[12px]"><div className="font-medium mb-1">Recorded exceptions</div>{g.exempt.map(p => <div key={p.employeeId} className="flex items-center gap-2 py-0.5" data-pt-exempt={p.employeeId}><span className="flex-1">{p.name} · {p.reason} <span className="text-muted">({p.by}{p.at ? `, ${fmtDY(String(p.at).slice(0, 10))}` : ''})</span></span>{hr ? <button type="button" className="text-[11.5px] text-acc underline" onClick={() => ex(p.employeeId, false)}>Remove</button> : null}</div>)}</div> : null}
      </>}
    </Card></div>
  );
}

/* ── Payroll: company salary split, PF and professional tax (Admin changes them; HR can see them) ── */
function PayrollTab({ admin }) {
  const [s, setS] = useState(null), [err, setErr] = useState('');
  const load = () => payrollApi.settings().then(r => setS(r.item)).catch(e => setErr(errorText(e)));
  useEffect(() => { load(); }, []);
  if (err) return <Card><p className="text-[12.5px] x-bad">{err}</p></Card>;
  if (!s) return <Card><p className="text-[12.5px] text-muted" role="status">Loading payroll settings…</p></Card>;
  const save = ev => {
    ev.preventDefault();
    const f = ev.currentTarget.elements, n = k => Number(f[k].value);
    // HR-092: the professional tax editor keeps its states and row counts in hidden fields (states can be added and removed)
    const ptRows = JSON.parse(f.ptRows.value || '{}'), ptRemove = JSON.parse(f.ptRemove.value || '[]');
    const slabs = Object.fromEntries(Object.entries(ptRows).map(([st, count]) => [st, Array.from({ length: count }, (_, i) => ({ upTo: i === count - 1 ? null : n(`pt|${st}|${i}|upTo`), amount: n(`pt|${st}|${i}|amount`) }))]));
    const body = { structure: { basicPct: n('basicPct'), hraPct: n('hraPct'), conveyance: n('conveyance') }, pf: { enabled: f.pfOn.checked, ratePct: n('pfRate'), wageCeiling: n('pfCeil'), verified: f.pfVer.checked }, pt: { slabs, verified: f.ptVer.checked, ...(ptRemove.length ? { remove: ptRemove } : {}) },
      overtime: { enabled: f.otOn.checked, multiplier: n('otMult'), base: f.otBase.value, daysDivisor: n('otDays'), hoursPerDay: n('otHours'), excludeGrades: f.otExcl.value.split(',').map(x => x.trim()).filter(Boolean), verified: f.otVer.checked },
      esi: { enabled: f.esiOn.checked, employeeRatePct: n('esiEe'), employerRatePct: n('esiEr'), wageCeiling: n('esiCeil'), lowWagePerDay: n('esiLow'), verified: f.esiVer.checked },
      gratuity: { enabled: f.grOn.checked, minYears: n('grMin'), daysPerYear: n('grDays'), divisor: n('grDiv'), cap: n('grCap'), verified: f.grVer.checked },
      absenceLop: f.absLop.checked, lopBasis: f.lopBasis.value,
      company: { name: f.coName.value, city: f.coCity.value, address: f.coAddr.value, gstin: f.coGstin.value, pan: f.coPan.value, tan: f.coTan.value, signatoryName: f.coSigName.value, signatoryDesignation: f.coSigDes.value, signatoryPlace: f.coSigPlace.value, phone: f.coPhone.value, email: f.coEmail.value } };
    act(() => payrollApi.saveSettings(body), { reload: ['payroll'] }).then(r => { if (r && r.item) setS(r.item); });
  };
  const num = (name, label, v, props) => <label className="block"><span className="block text-[12px] font-medium mb-1">{label}</span><input type="number" name={name} defaultValue={v} disabled={!admin} className="field !h-9" {...props} /></label>;
  return (
    <form onSubmit={save} key={JSON.stringify(s)}>
      {!admin ? <div className="rounded-[10px] t-info p-3 text-[12.5px] mb-3 flex items-center gap-2"><Icon name="lock" className="w-4 h-4" />Only Admin can change payroll settings. You can see them here.</div> : null}
      <div className="grid lg:grid-cols-2 gap-3 items-start">
        <Card title="Salary split" sub="Share of the monthly gross; the rest is the special allowance">
          <div className="grid grid-cols-3 gap-3">{num('basicPct', 'Basic (% of gross)', s.structure.basicPct, { min: 10, max: 100 })}{num('hraPct', 'HRA (% of gross)', s.structure.hraPct, { min: 0, max: 60 })}{num('conveyance', 'Conveyance (₹)', s.structure.conveyance, { min: 0 })}</div>
        </Card>
        <Card title="Provident fund">
          <div className="grid grid-cols-2 gap-3">{num('pfRate', 'Employee share (%)', s.pf.ratePct, { min: 0, max: 20, step: 0.5 })}{num('pfCeil', 'Wage ceiling (₹)', s.pf.wageCeiling, { min: 0 })}</div>
          <div className="flex flex-wrap gap-4 mt-3 text-[12.5px]"><label className="inline-flex items-center gap-2"><input type="checkbox" name="pfOn" defaultChecked={s.pf.enabled} disabled={!admin} />Deduct PF</label><label className="inline-flex items-center gap-2"><input type="checkbox" name="pfVer" defaultChecked={s.pf.verified} disabled={!admin} />Checked against the current rules</label><Checked v={s.pf} /></div>
        </Card>
      </div>
      <div className="grid lg:grid-cols-2 gap-3 items-start mt-3">
        <Card title="Overtime pay" sub="Approved overtime hours × hourly rate × multiplier">
          <div className="grid grid-cols-2 gap-3">{num('otMult', 'Multiplier (× hourly rate)', s.overtime.multiplier, { min: 1, max: 4, step: 0.25 })}
            <label className="block"><span className="block text-[12px] font-medium mb-1">Hourly rate from</span><select name="otBase" defaultValue={s.overtime.base} disabled={!admin} className="field !h-9"><option value="Gross">Monthly gross</option><option value="Basic">Basic</option></select></label>
            {num('otDays', 'Days divisor', s.overtime.daysDivisor, { min: 20, max: 31 })}{num('otHours', 'Hours a day', s.overtime.hoursPerDay, { min: 4, max: 12, step: 0.5 })}</div>
          <label className="block mt-3"><span className="block text-[12px] font-medium mb-1">Grades not paid overtime (comma separated)</span><input name="otExcl" defaultValue={(s.overtime.excludeGrades || []).join(', ')} disabled={!admin} className="field !h-9" /></label>
          <div className="flex flex-wrap gap-4 mt-3 text-[12.5px]"><label className="inline-flex items-center gap-2"><input type="checkbox" name="otOn" defaultChecked={s.overtime.enabled} disabled={!admin} />Pay overtime</label><label className="inline-flex items-center gap-2"><input type="checkbox" name="otVer" defaultChecked={s.overtime.verified} disabled={!admin} />Confirmed as company policy</label><Checked v={s.overtime} /></div>
        </Card>
        <Card title="ESI" sub="Covered when the monthly gross at the start of the contribution period (Apr–Sep, Oct–Mar) is within the ceiling">
          <div className="grid grid-cols-2 gap-3">{num('esiEe', 'Employee share (%)', s.esi.employeeRatePct, { min: 0, max: 10, step: 0.01 })}{num('esiEr', 'Employer share (%)', s.esi.employerRatePct, { min: 0, max: 10, step: 0.01 })}{num('esiCeil', 'Wage ceiling (₹ a month)', s.esi.wageCeiling, { min: 0 })}{num('esiLow', 'No employee share at or below (₹ a day)', s.esi.lowWagePerDay, { min: 0 })}</div>
          <div className="flex flex-wrap gap-4 mt-3 text-[12.5px]"><label className="inline-flex items-center gap-2"><input type="checkbox" name="esiOn" defaultChecked={s.esi.enabled} disabled={!admin} />Deduct ESI</label><label className="inline-flex items-center gap-2"><input type="checkbox" name="esiVer" defaultChecked={s.esi.verified} disabled={!admin} />Checked against the current rules</label><Checked v={s.esi} /></div>
          <label className="inline-flex items-center gap-2 mt-4 text-[12.5px]"><input type="checkbox" name="absLop" defaultChecked={s.absenceLop} disabled={!admin} />Unauthorised absences become loss of pay once attendance is locked</label>
        </Card>
      </div>
      {s.company ? <div className="grid lg:grid-cols-2 gap-3 items-start mt-3">
        <Card title="Company details on payslips and letters" sub="Printed on every payslip; the letterhead of the experience and relieving letters and the F&F statement">
          <div className="grid grid-cols-2 gap-3">
            {[['coName', 'Company name', s.company.name], ['coCity', 'City', s.company.city], ['coGstin', 'GSTIN', s.company.gstin], ['coPan', 'PAN', s.company.pan], ['coTan', 'TAN', s.company.tan], ['coSigName', 'Form 16 signatory (name)', s.company.signatoryName || ''], ['coSigDes', 'Signatory designation', s.company.signatoryDesignation || ''], ['coSigPlace', 'Place (for Form 16)', s.company.signatoryPlace || ''], ['coPhone', 'Phone (letterhead footer)', s.company.phone || ''], ['coEmail', 'Email (letterhead footer)', s.company.email || '']].map(([n, l, v]) => <label key={n} className="block"><span className="block text-[12px] font-medium mb-1">{l}</span><input name={n} defaultValue={v} disabled={!admin} className="field !h-9" /></label>)}
            <label className="block col-span-2"><span className="block text-[12px] font-medium mb-1">Address</span><textarea name="coAddr" defaultValue={s.company.address} disabled={!admin} rows={2} className="field !h-auto py-2" /></label>
          </div>
          <LogoBox logo={s.company.logo} admin={admin} onChange={setS} />
        </Card>
        <Card title="Loss of pay" sub="Per-day rate for unpaid days">
          <label className="block"><span className="block text-[12px] font-medium mb-1">Monthly gross divided by</span><select name="lopBasis" defaultValue={s.lopBasis} disabled={!admin} className="field !h-9"><option value="Days in month">Days in the month</option><option value="Working days">The person's working days that month</option><option value="26 days">26 days</option></select></label>
        </Card>
      </div> : null}
      {s.gratuity ? <div className="mt-3"><Card title="Gratuity (full and final settlement)" sub="Last basic × days a year ÷ divisor × years of service; a part-year over six months counts as a year">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{num('grMin', 'Minimum service (years)', s.gratuity.minYears, { min: 0, max: 10 })}{num('grDays', 'Days a year', s.gratuity.daysPerYear, { min: 0, max: 31 })}{num('grDiv', 'Divisor', s.gratuity.divisor, { min: 20, max: 31 })}{num('grCap', 'Cap (₹)', s.gratuity.cap, { min: 0 })}</div>
        <div className="flex flex-wrap gap-4 mt-3 text-[12.5px]"><label className="inline-flex items-center gap-2"><input type="checkbox" name="grOn" defaultChecked={s.gratuity.enabled} disabled={!admin} />Include gratuity in settlements</label><label className="inline-flex items-center gap-2"><input type="checkbox" name="grVer" defaultChecked={s.gratuity.verified} disabled={!admin} />Checked against the current rules</label><Checked v={s.gratuity} /></div>
      </Card></div> : null}
      <div className="mt-3"><Card title="Professional tax" sub="Monthly slabs by the office's state. The last slab has no upper limit.">
        <PtEditor slabs0={s.pt.slabs || {}} admin={admin} />
        <label className="inline-flex items-center gap-2 mt-3 text-[12.5px]"><input type="checkbox" name="ptVer" defaultChecked={s.pt.verified} disabled={!admin} />Checked against the current rules</label><Checked v={s.pt} />
        {Array.isArray(s.statutoryNotes) && s.statutoryNotes.length ? <ul className="mt-3 text-[11.5px] text-muted list-disc pl-5">{s.statutoryNotes.map((x, i) => <li key={i}>{typeof x === 'string' ? x : JSON.stringify(x)}</li>)}</ul> : null}
      </Card></div>
      <PtGapsCard admin={admin} />
      <div className="flex items-center justify-end gap-3 mt-3"><span className="text-[11.5px] text-muted">{s.updatedBy ? `Last changed by ${s.updatedBy}` : ''}</span>{admin ? <button type="submit" className="btn btn-p"><Icon name="save" />Save payroll settings</button> : null}</div>
    </form>
  );
}

/* ── Salary structure: each person's pay, CTC history and their own split when it differs from the company one ── */
function SalaryTab() {
  const { db } = useStore();
  const people = db.emp.filter(e => e.st !== 'Exited').sort((a, b) => a.name.localeCompare(b.name));
  const [id, setId] = useState(people[0] ? people[0].id : '');
  const e = db.emp.find(x => x.id === id);
  const revs = e ? (db.salRev || []).filter(r => r.emp === e.name).sort((a, b) => (b.fromDate || b.from + '-01').localeCompare(a.fromDate || a.from + '-01')) : [];
  const ctcHist = e ? (db.history || []).filter(h => h.emp === e.id && h.type === 'CTC change') : []; // HR-080
  const gross = revs[0] ? revs[0].gross : e && e.ctc ? Math.round(e.ctc / 12) : 0;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <label htmlFor="salEmp" className="text-[12.5px] font-medium">Employee</label>
        <select id="salEmp" className="field !h-9 !w-auto" value={id} onChange={ev => setId(ev.target.value)}>{people.map(p => <option key={p.id} value={p.id}>{p.name} · {p.id}</option>)}</select>
      </div>
      {!e ? <Card><EmptyRow>No employees yet.</EmptyRow></Card> : <div className="grid lg:grid-cols-2 gap-3 items-start">
        <Card title="Pay and CTC history" sub={`Current monthly gross ${gross ? inr(gross) : '—'} · annual CTC ${e.ctc ? inr(e.ctc) : '—'}`} flush action={store.role !== 'admin' && store.self && store.self.id === e.id ? null : <Button kind="p" icon="trending-up" onClick={() => openModal(<RevisionModal e={e} prev={gross} />)}>New revision</Button>}>
          {revs.length ? <Table cols={['From', { t: 'Monthly gross', r: 1 }, { t: 'Change', r: 1 }, 'Note']}>{revs.map((r, i) => { const p = revs[i + 1]; const pct = p && p.gross ? ((r.gross - p.gross) / p.gross * 100).toFixed(1) : null; return (
            <tr key={r.id || r.from}><Td className="whitespace-nowrap">{r.fromDate && r.fromDate.slice(8) !== '01' ? <>{fmtDY(r.fromDate)} <span className="text-[11px] text-muted">(pro-rated)</span></> : fmtMY(r.from + '-01')}</Td><Td className="num text-right font-semibold">{inr(r.gross)}</Td>
              <Td className={`num text-right ${pct > 0 ? 'x-good' : pct < 0 ? 'x-bad' : 'text-muted'}`}>{pct !== null ? `${pct > 0 ? '+' : ''}${pct}%` : 'First'}</Td><Td className="text-muted">{r.note || ''}</Td></tr>); })}</Table>
            : <EmptyRow>No salary revisions recorded yet.</EmptyRow>}
          {ctcHist.length ? <div className="border-t border-line px-4 py-3" data-ctc-history=""><SecLabel>Annual CTC changes</SecLabel>{ctcHist.map(h => <div key={h.id} className="flex justify-between text-[12.5px] py-0.5"><span className="text-muted whitespace-nowrap">{fmtDY(h.date)}</span><span className="num">{h.detail.replace(/^Annual CTC /, '')}</span></div>)}</div> : null}
        </Card>
        <StructureCard key={e.id} e={e} gross={gross} />
      </div>}
    </>
  );
}
function RevisionModal({ e, prev }) {
  const onSubmit = d => submit(() => employeesApi.salaryRevision(e.id, { from: d.from, ...(d.fromDate ? { fromDate: d.fromDate } : {}), gross: Number(d.gross), prevGross: prev, note: d.note }), { reload: ['core'] });
  return (
    <Modal title={`Salary revision · ${e.name}`} sub={prev ? `Current monthly gross ${inr(prev)}` : 'No salary recorded yet'} submit="Save revision" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="from" label="Effective month" type="month" req value={TODAY.slice(0, 7)} />
        <Field name="fromDate" label="Exact date (optional)" type="date" hint="For a change in the middle of the month: that month is paid pro-rata by calendar days" />
        <Field name="gross" label="New monthly gross (₹)" type="number" req min={1} value={prev || ''} />
        <Field name="note" label="Note" span ph="e.g. Annual appraisal" />
      </FieldGrid>
    </Modal>
  );
}
function StructureCard({ e, gross }) {
  const sal = e.sal || null;
  const [rows, setRows] = useState(() => (sal && sal.allow && sal.allow.length ? sal.allow : []).map(a => [a[0], a[1]]));
  const [vals, setVals] = useState({ basicPct: sal ? sal.basicPct : 40, hraPct: sal ? sal.hraPct : 50, conv: sal ? sal.conv : 1600 });
  const basic = Math.round(gross * vals.basicPct / 100), hra = Math.round(basic * vals.hraPct / 100), extra = rows.reduce((a, r) => a + (Number(r[1]) || 0), 0);
  const special = gross - basic - hra - Number(vals.conv || 0) - extra;
  const save = () => act(() => employeesApi.salaryStructure(e.id, { basicPct: Number(vals.basicPct), hraPct: Number(vals.hraPct), conv: Number(vals.conv), allow: rows.filter(r => r[0] && Number(r[1]) > 0).map(r => [r[0], Number(r[1])]) }), { reload: ['core'] });
  const inp = (k, label, props) => <label className="block"><span className="block text-[12px] font-medium mb-1">{label}</span><input type="number" className="field !h-9" value={vals[k]} onChange={ev => setVals(v => ({ ...v, [k]: ev.target.value }))} {...props} /></label>;
  return (
    <Card title="Salary structure" sub={sal ? 'Own structure for this person' : 'Not set: the company split from Payroll settings applies'}>
      <div className="grid grid-cols-3 gap-3">{inp('basicPct', 'Basic (% of gross)', { min: 10, max: 100 })}{inp('hraPct', 'HRA (% of basic)', { min: 0, max: 100 })}{inp('conv', 'Conveyance (₹)', { min: 0 })}</div>
      <div className="mt-4"><SecLabel>Other allowances</SecLabel>
        {rows.map((r, i) => <div key={i} className="flex gap-2 mb-2"><input className="field !h-8 flex-1" aria-label="Allowance name" placeholder="e.g. Internet" value={r[0]} onChange={ev => setRows(x => x.map((y, j) => j === i ? [ev.target.value, y[1]] : y))} /><input type="number" min={0} className="field !h-8 !w-32" aria-label="Monthly amount" placeholder="₹ a month" value={r[1]} onChange={ev => setRows(x => x.map((y, j) => j === i ? [y[0], ev.target.value] : y))} /><button type="button" className="icon-btn" aria-label="Remove allowance" onClick={() => setRows(x => x.filter((_, j) => j !== i))}><Icon name="x" /></button></div>)}
        {rows.length < 10 ? <button type="button" className="btn btn-g !h-8 text-[12px]" onClick={() => setRows(x => [...x, ['', '']])}><Icon name="plus" />Add allowance</button> : null}
      </div>
      {gross ? <div className="mt-4 rounded-[10px] bg-[rgb(var(--fill))] p-3 text-[12.5px]"><SecLabel>Monthly split of {inr(gross)}</SecLabel>
        {[['Basic', basic], ['HRA', hra], ['Conveyance', Number(vals.conv) || 0], ...rows.filter(r => r[0] && Number(r[1]) > 0).map(r => [r[0], Number(r[1])]), ['Special allowance', special]].map(([k, v]) => <div key={k} className="flex justify-between py-0.5"><span className="text-muted">{k}</span><span className={`num ${v < 0 ? 'x-bad' : ''}`}>{inr(v)}</span></div>)}
        {special < 0 ? <p className="x-bad text-[11.5px] mt-1">The parts add up to more than the gross. Lower one of them.</p> : null}
      </div> : null}
      {store.role !== 'admin' && store.self && store.self.id === e.id ? <p className="text-[12px] text-muted mt-3">This is your own pay: another HR user or Admin changes it.</p>
        : <div className="flex justify-end gap-2 mt-3">{sal ? <Button icon="rotate-ccw" onClick={() => window.confirm(`Put ${e.name} back on the company salary structure?`) && act(() => employeesApi.resetSalaryStructure(e.id), { reload: ['core'] })}>Use the company structure</Button> : null}<Button kind="p" icon="save" onClick={save} disabled={special < 0 && gross > 0}>Save structure</Button></div>}
    </Card>
  );
}

// letterhead logo (experience / relieving letters, F&F statement): Admin uploads a PNG or JPG; without one the letters use the
// company mark from the offer letter
function LogoBox({ logo, admin, onChange }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = '';
    if (logo) payrollApi.logo().then(r => r.blob()).then(b => { url = URL.createObjectURL(b); setSrc(url); }).catch(() => setSrc(''));
    else setSrc('');
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [logo && logo.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = e => {
    const file = e.target.files && e.target.files[0]; e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) { toast('Choose a PNG or JPG image'); return; }
    if (file.size > 140 * 1024) { toast('The logo must be 140 KB or smaller'); return; }
    const rd = new FileReader();
    rd.onload = () => act(() => payrollApi.setLogo(rd.result, file.name), { reload: [] }).then(r => { if (r && r.item) onChange(r.item); });
    rd.readAsDataURL(file);
  };
  const remove = () => act(() => payrollApi.removeLogo(), { reload: [] }).then(r => { if (r && r.item) onChange(r.item); });
  return (
    <div className="mt-4 pt-3 border-t border-line" data-logo-box>
      <div className="text-[12px] font-medium mb-1.5">Logo on letters</div>
      <div className="flex items-center gap-3">
        <div className="w-[150px] h-[50px] rounded-[8px] shadow-[0_0_0_1px_var(--hair)] grid place-items-center bg-white overflow-hidden">{src ? <img src={src} alt="Company logo" className="max-w-full max-h-full object-contain" /> : <span className="text-[11px] text-muted px-2 text-center">Company mark (as on the offer letter)</span>}</div>
        <div className="text-[11.5px] text-muted flex-1">{logo ? `${logo.name || 'Uploaded logo'}${logo.by ? ` · uploaded by ${logo.by}` : ''}` : 'No logo uploaded: letters use the company mark.'}<br />PNG or JPG, up to 140 KB.</div>
      </div>
      {admin ? <div className="flex gap-1.5 mt-2"><label className="btn btn-s !h-7 cursor-pointer"><Icon name="image-up" />{logo ? 'Replace logo' : 'Upload logo'}<input type="file" accept="image/png,image/jpeg" className="hidden" onChange={pick} /></label>{logo ? <Button kind="s !h-7" icon="trash-2" onClick={remove}>Remove</Button> : null}</div> : null}
    </div>
  );
}
