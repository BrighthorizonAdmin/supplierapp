// HR settings (Admin, HR): offices, the company leave policy, payroll rules and each employee's salary structure.
// Every tab reads and saves through the server; nothing is calculated or stored only in the browser.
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
import { useStore, getDB } from '../../store/store.js';
import { officesApi, leavesApi, payrollApi, employeesApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act, submit } from '../../utils/act.js';
import { TODAY } from '../../data/constants.js';
import { fmtMY, inr } from '../../utils/format.js';
import { openModal, toast } from '../../utils/ui.js';

const TABS = [['offices', 'Offices', 'building-2'], ['leave', 'Leave policy', 'plane'], ['payroll', 'Payroll', 'wallet'], ['salary', 'Salary structure', 'indian-rupee']];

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
      {tab === 'leave' ? <LeaveTab /> : tab === 'payroll' ? <PayrollTab admin={role === 'admin'} /> : tab === 'salary' ? <SalaryTab /> : <OfficesTab />}
    </>
  );
}

/* ── Offices: name, state (decides the holiday list and professional tax), open or closed ── */
function OfficeModal({ o }) {
  const states = getDB().states || [];
  const onSubmit = d => submit(() => (o ? officesApi.update(o.name, { state: d.state }) : officesApi.create({ name: d.name, state: d.state })), { reload: ['schedule', 'core'] });
  return (
    <Modal title={o ? `Edit ${o.name}` : 'Add an office'} sub="The state decides which holiday list and professional tax slabs apply." submit={o ? 'Save' : 'Add office'} onSubmit={onSubmit}>
      <FieldGrid>
        {o ? null : <Field name="name" label="Office name" req ph="e.g. Hyderabad HQ" />}
        <Field name="state" label="State" type="select" req options={[['', 'Choose a state'], ...states]} value={o ? o.state || '' : ''} />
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
  const hols = st => (db.holidays || []).filter(h => h.state === st && String(h.date).startsWith(yr) && h.type !== 'Optional').length;
  const setActive = (o, active) => act(() => officesApi.update(o.name, { active }), { reload: ['schedule', 'core'] });
  const missing = (text, to, label) => <span className="inline-flex items-center gap-1.5"><Pill tone="warn">{text}</Pill><Link to={to} className="text-[11.5px] text-acc hover:underline">{label}</Link></span>;
  return (
    <Card title="Offices" sub="Where people work. The state decides the holiday list and professional tax. An office with people in it cannot be closed." flush action={<Button kind="p" icon="plus" onClick={() => openModal(<OfficeModal />)}>Add office</Button>}>
      {list.length ? <Table cols={['Office', 'State', { t: 'People', r: 1 }, `Holidays ${yr}`, 'Professional tax', 'Status', '']}>{list.map(o => { const h = o.state ? hols(o.state) : 0; return (
        <tr key={o.name} data-office={o.name}>
          <Td className="font-semibold">{o.name}</Td><Td>{o.state || <span className="x-warn">No state set</span>}</Td>
          <Td className="num text-right">{o.employees ? <Link to="/hr-employees" className="hover:underline">{o.employees}</Link> : 0}</Td>
          <Td>{!o.state ? <span className="text-muted">—</span> : h ? <Pill tone="good">{h} holidays</Pill> : missing('No list', '/hr-holidays', 'Add holidays')}</Td>
          <Td>{!o.state ? <span className="text-muted">—</span> : pt === null ? <span className="text-muted">…</span> : pt.includes(o.state) ? <Pill tone="good">Slabs set</Pill> : missing('No slabs', '/hr-settings?tab=payroll', 'Payroll settings')}</Td>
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
    const items = pol.map(p => ({ type: p.t, days: Number(v(p.t, 'days')), carry: Number(v(p.t, 'carry')), docAfter: Number(v(p.t, 'docAfter')) }));
    setBusy(true); act(() => leavesApi.setPolicy(items), { reload: ['leaves'] }).finally(() => setBusy(false));
  };
  const custom = db.emp.filter(e => e.st !== 'Exited' && e.leaveOv && Object.keys(e.leaveOv).length);
  return (
    <>
      <Card title="Leave types" sub="Balances follow these numbers straight away" flush>
        {pol.length ? <form onSubmit={save} key={JSON.stringify(pol)}>
          <Table cols={['Leave type', { t: 'Days a year', r: 1 }, { t: 'Carry forward (max days)', r: 1 }, { t: 'Document needed after (days)', r: 1 }]}>{pol.map(p => (
            <tr key={p.t}><Td className="font-semibold">{p.t}</Td>
              {[['days', 0.5, 60], ['carry', 1, 60], ['docAfter', 1, 30]].map(([k, step, max]) => <Td key={k} className="text-right"><input type="number" name={`${p.t}|${k}`} aria-label={`${p.t} ${k}`} className="field !h-8 !w-24 text-right inline-block" min={0} max={max} step={step} defaultValue={p[k] ?? 0} /></Td>)}
            </tr>
          ))}</Table>
          <div className="flex justify-end p-3 border-t border-line"><button type="submit" className="btn btn-p" disabled={busy}><Icon name="save" />Save leave policy</button></div>
        </form> : <EmptyRow>Loading the leave policy…</EmptyRow>}
      </Card>
      <div className="mt-3"><Card title="Custom leave quotas" sub="People who get a different number of days than the company policy" flush action={<Button icon="user-cog" onClick={() => openModal(<LeaveOverrideModal />)}>Set for an employee</Button>}>
        {custom.length ? <Table cols={['Employee', 'Custom quota', '']}>{custom.map(e => (
          <tr key={e.id}><Td><div className="font-semibold">{e.name}</div><div className="font-mono">{e.id}</div></Td><Td>{Object.entries(e.leaveOv).map(([k, n]) => `${k} ${n}`).join(' · ')}</Td>
            <Td className="text-right"><Button kind="s !h-7" icon="pencil" onClick={() => openModal(<LeaveOverrideModal id={e.id} />)}>Change</Button></Td></tr>
        ))}</Table> : <EmptyRow>Everyone follows the company policy.</EmptyRow>}
      </Card></div>
    </>
  );
}
function LeaveOverrideModal({ id }) {
  const db = getDB(), pol = db.leavePolicy || [];
  const [emp, setEmp] = useState(id || '');
  const e = db.emp.find(x => x.id === emp), ov = (e && e.leaveOv) || {};
  const onSubmit = d => {
    if (!emp) { toast('Choose an employee'); return false; }
    const overrides = {};
    pol.forEach(p => { const v = String(d['ov|' + p.t] ?? '').trim(); if (v !== '') overrides[p.t] = Number(v); });
    return submit(() => employeesApi.leavePolicy(emp, overrides, d.note), { reload: ['core', 'leaves'] });
  };
  return (
    <Modal title="Custom leave quota" sub="Leave a box empty to use the company policy for that type. Empty everywhere = back to the policy." submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        {id ? null : <Field name="emp" label="Employee" type="select" span req options={[['', 'Choose an employee'], ...db.emp.filter(x => x.st !== 'Exited').map(x => [x.id, `${x.name} · ${x.id}`])]} onChange={ev => setEmp(ev.target.value)} />}
      </FieldGrid>
      <div key={emp} className="grid grid-cols-2 gap-3 mt-3">{pol.map(p => (
        <Field key={p.t} name={'ov|' + p.t} label={`${p.t} (policy ${p.days})`} type="number" min={0} max={365} step={0.5} value={ov[p.t] ?? ''} />
      ))}</div>
      <div className="mt-3"><Field name="note" label="Reason (shown in the employee's history)" ph="e.g. Agreed in the offer letter" /></div>
    </Modal>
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
    const slabs = Object.fromEntries(Object.entries(s.pt.slabs || {}).map(([st, rows]) => [st, rows.map((r, i) => ({ upTo: i === rows.length - 1 ? null : n(`pt|${st}|${i}|upTo`), amount: n(`pt|${st}|${i}|amount`) }))]));
    const body = { structure: { basicPct: n('basicPct'), hraPct: n('hraPct'), conveyance: n('conveyance') }, pf: { enabled: f.pfOn.checked, ratePct: n('pfRate'), wageCeiling: n('pfCeil'), verified: f.pfVer.checked }, pt: { slabs, verified: f.ptVer.checked },
      overtime: { enabled: f.otOn.checked, multiplier: n('otMult'), base: f.otBase.value, daysDivisor: n('otDays'), hoursPerDay: n('otHours'), excludeGrades: f.otExcl.value.split(',').map(x => x.trim()).filter(Boolean), verified: f.otVer.checked },
      esi: { enabled: f.esiOn.checked, employeeRatePct: n('esiEe'), employerRatePct: n('esiEr'), wageCeiling: n('esiCeil'), lowWagePerDay: n('esiLow'), verified: f.esiVer.checked },
      gratuity: { enabled: f.grOn.checked, minYears: n('grMin'), daysPerYear: n('grDays'), divisor: n('grDiv'), cap: n('grCap'), verified: f.grVer.checked },
      absenceLop: f.absLop.checked };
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
          <div className="flex flex-wrap gap-4 mt-3 text-[12.5px]"><label className="inline-flex items-center gap-2"><input type="checkbox" name="pfOn" defaultChecked={s.pf.enabled} disabled={!admin} />Deduct PF</label><label className="inline-flex items-center gap-2"><input type="checkbox" name="pfVer" defaultChecked={s.pf.verified} disabled={!admin} />Checked against the current rules</label></div>
        </Card>
      </div>
      <div className="grid lg:grid-cols-2 gap-3 items-start mt-3">
        <Card title="Overtime pay" sub="Approved overtime hours × hourly rate × multiplier">
          <div className="grid grid-cols-2 gap-3">{num('otMult', 'Multiplier (× hourly rate)', s.overtime.multiplier, { min: 1, max: 4, step: 0.25 })}
            <label className="block"><span className="block text-[12px] font-medium mb-1">Hourly rate from</span><select name="otBase" defaultValue={s.overtime.base} disabled={!admin} className="field !h-9"><option value="Gross">Monthly gross</option><option value="Basic">Basic</option></select></label>
            {num('otDays', 'Days divisor', s.overtime.daysDivisor, { min: 20, max: 31 })}{num('otHours', 'Hours a day', s.overtime.hoursPerDay, { min: 4, max: 12, step: 0.5 })}</div>
          <label className="block mt-3"><span className="block text-[12px] font-medium mb-1">Grades not paid overtime (comma separated)</span><input name="otExcl" defaultValue={(s.overtime.excludeGrades || []).join(', ')} disabled={!admin} className="field !h-9" /></label>
          <div className="flex flex-wrap gap-4 mt-3 text-[12.5px]"><label className="inline-flex items-center gap-2"><input type="checkbox" name="otOn" defaultChecked={s.overtime.enabled} disabled={!admin} />Pay overtime</label><label className="inline-flex items-center gap-2"><input type="checkbox" name="otVer" defaultChecked={s.overtime.verified} disabled={!admin} />Confirmed as company policy</label></div>
        </Card>
        <Card title="ESI" sub="Covered when the monthly gross at the start of the contribution period (Apr–Sep, Oct–Mar) is within the ceiling">
          <div className="grid grid-cols-2 gap-3">{num('esiEe', 'Employee share (%)', s.esi.employeeRatePct, { min: 0, max: 10, step: 0.01 })}{num('esiEr', 'Employer share (%)', s.esi.employerRatePct, { min: 0, max: 10, step: 0.01 })}{num('esiCeil', 'Wage ceiling (₹ a month)', s.esi.wageCeiling, { min: 0 })}{num('esiLow', 'No employee share at or below (₹ a day)', s.esi.lowWagePerDay, { min: 0 })}</div>
          <div className="flex flex-wrap gap-4 mt-3 text-[12.5px]"><label className="inline-flex items-center gap-2"><input type="checkbox" name="esiOn" defaultChecked={s.esi.enabled} disabled={!admin} />Deduct ESI</label><label className="inline-flex items-center gap-2"><input type="checkbox" name="esiVer" defaultChecked={s.esi.verified} disabled={!admin} />Checked against the current rules</label></div>
          <label className="inline-flex items-center gap-2 mt-4 text-[12.5px]"><input type="checkbox" name="absLop" defaultChecked={s.absenceLop} disabled={!admin} />Unauthorised absences become loss of pay once attendance is locked</label>
        </Card>
      </div>
      {s.gratuity ? <div className="mt-3"><Card title="Gratuity (full and final settlement)" sub="Last basic × days a year ÷ divisor × years of service; a part-year over six months counts as a year">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{num('grMin', 'Minimum service (years)', s.gratuity.minYears, { min: 0, max: 10 })}{num('grDays', 'Days a year', s.gratuity.daysPerYear, { min: 0, max: 31 })}{num('grDiv', 'Divisor', s.gratuity.divisor, { min: 20, max: 31 })}{num('grCap', 'Cap (₹)', s.gratuity.cap, { min: 0 })}</div>
        <div className="flex flex-wrap gap-4 mt-3 text-[12.5px]"><label className="inline-flex items-center gap-2"><input type="checkbox" name="grOn" defaultChecked={s.gratuity.enabled} disabled={!admin} />Include gratuity in settlements</label><label className="inline-flex items-center gap-2"><input type="checkbox" name="grVer" defaultChecked={s.gratuity.verified} disabled={!admin} />Checked against the current rules</label></div>
      </Card></div> : null}
      <div className="mt-3"><Card title="Professional tax" sub="Monthly slabs by the office's state. The last slab has no upper limit.">
        <div className="grid md:grid-cols-2 gap-4">{Object.entries(s.pt.slabs || {}).map(([st, rows]) => (
          <div key={st}><SecLabel>{st}</SecLabel><table className="w-full text-[12.5px]"><thead><tr><th className="text-left font-medium text-muted py-1">Monthly gross up to (₹)</th><th className="text-left font-medium text-muted py-1">Tax (₹)</th></tr></thead><tbody>{rows.map((r, i) => (
            <tr key={i}><td className="py-1 pr-3">{i === rows.length - 1 ? <span className="text-muted">Above that</span> : <input type="number" name={`pt|${st}|${i}|upTo`} aria-label={`${st} slab ${i + 1} limit`} defaultValue={r.upTo} disabled={!admin} className="field !h-8" min={0} />}</td>
              <td className="py-1"><input type="number" name={`pt|${st}|${i}|amount`} aria-label={`${st} slab ${i + 1} amount`} defaultValue={r.amount} disabled={!admin} className="field !h-8" min={0} max={2500} /></td></tr>
          ))}</tbody></table></div>
        ))}</div>
        <label className="inline-flex items-center gap-2 mt-3 text-[12.5px]"><input type="checkbox" name="ptVer" defaultChecked={s.pt.verified} disabled={!admin} />Checked against the current rules</label>
        {Array.isArray(s.statutoryNotes) && s.statutoryNotes.length ? <ul className="mt-3 text-[11.5px] text-muted list-disc pl-5">{s.statutoryNotes.map((x, i) => <li key={i}>{typeof x === 'string' ? x : JSON.stringify(x)}</li>)}</ul> : null}
      </Card></div>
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
  const revs = e ? (db.salRev || []).filter(r => r.emp === e.name).sort((a, b) => b.from.localeCompare(a.from)) : [];
  const gross = revs[0] ? revs[0].gross : e && e.ctc ? Math.round(e.ctc / 12) : 0;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <label htmlFor="salEmp" className="text-[12.5px] font-medium">Employee</label>
        <select id="salEmp" className="field !h-9 !w-auto" value={id} onChange={ev => setId(ev.target.value)}>{people.map(p => <option key={p.id} value={p.id}>{p.name} · {p.id}</option>)}</select>
      </div>
      {!e ? <Card><EmptyRow>No employees yet.</EmptyRow></Card> : <div className="grid lg:grid-cols-2 gap-3 items-start">
        <Card title="Pay and CTC history" sub={`Current monthly gross ${gross ? inr(gross) : '—'} · annual CTC ${e.ctc ? inr(e.ctc) : '—'}`} flush action={<Button kind="p" icon="trending-up" onClick={() => openModal(<RevisionModal e={e} prev={gross} />)}>New revision</Button>}>
          {revs.length ? <Table cols={['From', { t: 'Monthly gross', r: 1 }, { t: 'Change', r: 1 }, 'Note']}>{revs.map((r, i) => { const p = revs[i + 1]; const pct = p && p.gross ? ((r.gross - p.gross) / p.gross * 100).toFixed(1) : null; return (
            <tr key={r.id || r.from}><Td className="whitespace-nowrap">{fmtMY(r.from + '-01')}</Td><Td className="num text-right font-semibold">{inr(r.gross)}</Td>
              <Td className={`num text-right ${pct > 0 ? 'x-good' : pct < 0 ? 'x-bad' : 'text-muted'}`}>{pct !== null ? `${pct > 0 ? '+' : ''}${pct}%` : 'First'}</Td><Td className="text-muted">{r.note || ''}</Td></tr>); })}</Table>
            : <EmptyRow>No salary revisions recorded yet.</EmptyRow>}
        </Card>
        <StructureCard key={e.id} e={e} gross={gross} />
      </div>}
    </>
  );
}
function RevisionModal({ e, prev }) {
  const onSubmit = d => submit(() => employeesApi.salaryRevision(e.id, { from: d.from, gross: Number(d.gross), prevGross: prev, note: d.note }), { reload: ['core'] });
  return (
    <Modal title={`Salary revision · ${e.name}`} sub={prev ? `Current monthly gross ${inr(prev)}` : 'No salary recorded yet'} submit="Save revision" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="from" label="Effective month" type="month" req value={TODAY.slice(0, 7)} />
        <Field name="gross" label="New monthly gross (₹)" type="number" req min={1} step={100} value={prev || ''} />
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
      <div className="flex justify-end mt-3"><Button kind="p" icon="save" onClick={save} disabled={special < 0 && gross > 0}>Save structure</Button></div>
    </Card>
  );
}
