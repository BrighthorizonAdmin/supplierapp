// Income tax (HR-086): choose the old or new regime, declare investments (80C, 80D, rent, home loan, NPS), upload
// proofs, see the yearly tax and monthly TDS, download Form 16. HR and Admin also get the employee TDS table and the
// declaration window. Saving uses /api/tax (HR-084/085, hrms/docs/frontend-api-requests.md); until the server has it,
// the estimates still work and saving says that nothing was saved.
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../store/store.js';
import { isHR, empByName, salary } from '../../utils/hr.js';
import { inr, fmtDY } from '../../utils/format.js';
import { toast, useUiKey } from '../../utils/ui.js';
import { downloadCSV } from '../../utils/csv.js';
import { saveResponse } from '../../utils/docs.js';
import { taxApi } from '../../api/services.js';
import { errorText, serverPending, PENDING_TEXT } from '../../api/client.js';
import { FY, SECTIONS, taxFor, better } from '../../utils/tax.js';
import { TODAY } from '../../data/constants.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Button from '../../components/common/Button.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';

const METROS = ['Mumbai', 'Delhi', 'New Delhi', 'Kolkata', 'Chennai'];
const PROOF_TONE = { 'Not uploaded': 'neu', Submitted: 'info', Verified: 'good', Rejected: 'bad' };

// yearly pay used for the estimate: the server's salary figures, else this month's salary structure × 12
function payOf(name) {
  const e = empByName(name) || {}, s = salary(name);
  const part = label => ((s.earn || []).find(x => x[0] === label) || [0, 0])[1];
  return { gross: (s.g || 0) * 12, basic: part('Basic') * 12, hra: part('HRA') * 12, metro: METROS.includes(e.loc), loc: e.loc || '' };
}

export default function TaxPage() {
  const hr = isHR();
  const [tab, setTab] = useUiKey('tax-tab', 'mine');
  return (
    <>
      <PageHead title="Income tax" sub={`Financial year ${FY.label} (1 Apr ${FY.start} to 31 Mar ${FY.start + 1}). Choose your regime, declare investments and upload proofs; TDS is spread over the remaining months.`} />
      {hr ? <Seg className="mb-3" options={[['My tax', 'mine'], ['Employee TDS', 'team']]} value={tab} onChange={setTab} /> : null}
      {hr && tab === 'team' ? <TeamTax /> : <MyTax />}
    </>
  );
}

function MyTax() {
  const { user } = useStore();
  const pay = payOf(user.name);
  const [st, setSt] = useState({ loading: true });
  const [regime, setRegime] = useState('new');
  const [dec, setDec] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    taxApi.mine().then(r => { setSt({ server: r }); setRegime(r.regime || 'new'); setDec(r.declarations || {}); })
      .catch(err => setSt(serverPending(err) ? { pending: true } : { error: errorText(err) }));
  }, []);
  const srv = st.server || {}, win = srv.window || null, locked = win ? !win.open : false;
  const proofs = srv.proofs || {};
  const p2 = { ...pay, metro: dec.metro ?? pay.metro }, est = { old: taxFor('old', p2, dec), new: taxFor('new', p2, dec) }, best = better(est.old, est.new);

  const save = () => {
    if (st.pending) return toast(PENDING_TEXT);
    setBusy(true);
    taxApi.saveMine({ regime, declarations: dec }).then(r => toast(r.message || 'Declarations saved')).catch(err => toast(errorText(err))).finally(() => setBusy(false));
  };
  const upload = (key, file) => {
    if (!file) return;
    if (st.pending) return toast(PENDING_TEXT);
    if (file.size > 5 * 1024 * 1024) return toast('The proof must be 5 MB or smaller');
    const fd = new FormData(); fd.append('file', file);
    taxApi.uploadProof(key, fd).then(r => { toast(r.message || 'Proof uploaded'); setSt(s => ({ ...s, server: { ...s.server, proofs: { ...(s.server || {}).proofs, [key]: { status: 'Submitted', file: file.name } } } })); }).catch(err => toast(errorText(err)));
  };
  const form16 = async fy => {
    if (st.pending) return toast('Form 16 downloads need the server update that is still being built.');
    try { toast('Downloading ' + await saveResponse(await taxApi.form16(fy), `Form16-${fy}.pdf`)); } catch (err) { toast(errorText(err)); }
  };
  const num = (k, c) => <input type="number" min={0} step={1000} className="field !h-9 w-40 text-right" aria-label={k} disabled={locked} value={dec[k] ?? ''} placeholder="0" onChange={e => setDec(d => ({ ...d, [k]: e.target.value === '' ? '' : Math.max(0, +e.target.value) }))} title={c ? `Counts up to ${inr(c)}` : undefined} />;

  return (
    <div className="flex flex-col gap-3">
      {st.pending ? <div className="panel p-3 text-[12.5px]" role="status">Saving declarations, uploading proofs and Form 16 need the server update that is still being built. The estimates below already work.</div> : null}
      {st.error ? <div className="panel p-3 text-[12.5px] x-bad">{st.error}</div> : null}
      {win ? <div className="panel p-3 text-[12.5px]">{win.open ? <>Declarations are open{win.closesOn ? ` until ${fmtDY(win.closesOn)}` : ''}.</> : <>Declarations are locked for {FY.label}. Ask HR if something needs to change.</>}</div> : null}
      {!pay.gross ? <div className="panel p-3 text-[12.5px] text-muted">Your salary is not set up yet, so there is nothing to estimate. HR adds it under Settings → Salary.</div> : null}

      <Card title="Choose your regime" sub={`Yearly gross ${inr(pay.gross)} · estimate including 4% cess, without surcharge`}>
        <div className="grid sm:grid-cols-2 gap-3" data-regimes>
          {['new', 'old'].map(k => { const t = est[k]; return (
            <label key={k} className={`rounded-[10px] border p-3.5 cursor-pointer ${regime === k ? 'border-acc ring-2 ring-acc/30' : 'border-line'}`} data-regime={k}>
              <div className="flex items-center gap-2"><input type="radio" name="regime" value={k} checked={regime === k} disabled={locked} onChange={() => setRegime(k)} /><span className="font-semibold text-[13.5px]">{k === 'new' ? 'New regime' : 'Old regime'}</span>{pay.gross && best.regime === k ? <Pill tone="good">Lower tax</Pill> : null}</div>
              <div className="grid grid-cols-3 gap-2 mt-2.5 text-[12px]"><div><div className="text-muted">Deductions</div><div className="num font-semibold">{inr(t.deductions)}</div></div><div><div className="text-muted">Taxable</div><div className="num font-semibold">{inr(t.taxable)}</div></div><div><div className="text-muted">Tax a year</div><div className="num font-semibold">{inr(t.tax)}</div></div></div>
              <div className="text-[12px] text-muted mt-1.5">About {inr(t.monthly)} TDS a month{k === 'new' ? ' · standard deduction ₹75,000; most deductions do not apply' : ' · standard deduction ₹50,000 plus your declarations'}</div>
            </label>
          ); })}
        </div>
      </Card>

      <Card title="Investment declarations" sub={regime === 'new' ? 'They do not lower tax in the new regime, but you can still declare them to compare.' : 'Counted up to each limit. Upload proofs before the window closes.'}
        action={<Button kind="p" icon="save" onClick={save} disabled={busy || locked}>{busy ? 'Saving…' : 'Save'}</Button>}>
        <ul className="divide-y divide-line -my-1" data-declarations>
          {SECTIONS.map(s => (
            <li key={s.key} className="flex flex-wrap items-center gap-3 py-2.5">
              <div className="flex-1 min-w-[220px] text-[12.5px]"><div className="font-medium">{s.label}</div><div className="text-[11.5px] text-muted">{s.cap ? `Limit ${inr(s.cap)}` : `HRA exemption works out at ${inr(Math.max(0, Math.min(pay.hra, (+dec.rent || 0) - pay.basic * 0.1, pay.basic * (dec.metro ?? pay.metro ? 0.5 : 0.4))))} a year`}</div></div>
              {s.key === 'rent' ? <label className="text-[12px] flex items-center gap-1.5"><input type="checkbox" disabled={locked} checked={!!(dec.metro ?? pay.metro)} onChange={e => setDec(d => ({ ...d, metro: e.target.checked }))} />Metro city</label> : null}
              {num(s.key, s.cap)}
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Proofs" sub="PDF, JPG or PNG, up to 5 MB each. HR verifies them before the last quarter's TDS.">
        {SECTIONS.filter(s => +dec[s.key] > 0).length ? <ul className="divide-y divide-line -my-1" data-proofs>
          {SECTIONS.filter(s => +dec[s.key] > 0).map(s => { const p = proofs[s.key] || { status: 'Not uploaded' }; return (
            <li key={s.key} className="flex flex-wrap items-center gap-3 py-2.5 text-[12.5px]">
              <div className="flex-1 min-w-[200px]"><div className="font-medium">{s.label.split(' · ')[0]}</div><div className="text-[11.5px] text-muted">Declared {inr(+dec[s.key])}{p.file ? ` · ${p.file}` : ''}</div></div>
              <Pill tone={PROOF_TONE[p.status] || 'neu'}>{p.status}</Pill>
              <label className={`btn btn-s !h-8 ${locked ? 'opacity-50 pointer-events-none' : ''}`}>Upload<input type="file" className="hidden" accept=".pdf,.jpg,.jpeg,.png" onChange={e => { upload(s.key, e.target.files[0]); e.target.value = ''; }} /></label>
            </li>
          ); })}
        </ul> : <EmptyRow>Declare an amount above to upload its proof.</EmptyRow>}
      </Card>

      <Card title="Form 16" sub="Issued by HR after the financial year ends (by 15 June).">
        <ul className="divide-y divide-line -my-1">
          {[FY.start - 1, FY.start - 2, FY.start - 3].map(y => { const fy = `${y}-${String(y + 1).slice(2)}`, ready = (srv.form16 || []).includes(fy); return (
            <li key={fy} className="flex items-center gap-3 py-2 text-[12.5px]"><span className="flex-1 font-medium">FY {fy}</span>{st.server ? <Pill tone={ready ? 'good' : 'neu'}>{ready ? 'Ready' : 'Not issued'}</Pill> : null}<Button icon="download" onClick={() => form16(fy)} disabled={!!st.server && !ready}>Download</Button></li>
          ); })}
        </ul>
      </Card>
    </div>
  );
}

function TeamTax() {
  const { db } = useStore();
  const [st, setSt] = useState({ loading: true });
  const [q, setQ] = useState('');
  const [closes, setCloses] = useState(`${FY.start + 1}-01-31`);
  useEffect(() => { taxApi.employees().then(r => setSt({ server: r })).catch(err => setSt(serverPending(err) ? { pending: true } : { error: errorText(err) })); }, []);
  const srv = st.server || {}, byEmp = new Map((srv.items || []).map(x => [x.employeeId, x]));

  const rows = useMemo(() => db.emp.filter(e => e.st !== 'Exited').map(e => {
    const x = byEmp.get(e.id) || {}, pay = payOf(e.name), regime = x.regime || 'new', d = x.declarations || {};
    const t = x.tax != null ? { tax: x.tax, monthly: x.monthly, taxable: x.taxable } : taxFor(regime, pay, d);
    const declared = SECTIONS.reduce((a, s) => a + (+d[s.key] || 0), 0), pr = Object.values(x.proofs || {});
    return { id: e.id, name: e.name, dep: e.dep, gross: pay.gross, regime, chosen: !!x.regime, declared, ...t, proofs: pr.length ? `${pr.filter(p => p.status === 'Verified').length} of ${pr.length} verified` : '—', toCheck: pr.filter(p => p.status === 'Submitted').length };
  }), [db.emp, st]);
  const list = rows.filter(r => matches(q, r.name, r.dep, r.id));
  const total = list.reduce((a, r) => a + (r.monthly || 0), 0);

  const setWindow = open => {
    if (st.pending) return toast(PENDING_TEXT);
    taxApi.setWindow({ open, closesOn: closes }).then(r => { toast(r.message || (open ? 'Declarations opened' : 'Declarations locked')); setSt(s => ({ ...s, server: { ...s.server, window: { open, closesOn: closes } } })); }).catch(err => toast(errorText(err)));
  };
  const exportIt = () => { downloadCSV(`tds-${FY.label}.csv`, [['Employee ID', 'Employee', 'Department', 'Yearly gross', 'Regime', 'Declared', 'Taxable', 'Tax a year', 'TDS a month', 'Proofs'], ...list.map(r => [r.id, r.name, r.dep, r.gross, r.regime === 'new' ? 'New' : 'Old', r.declared, r.taxable, r.tax, r.monthly, r.proofs])]); toast(`Downloaded tds-${FY.label}.csv`); };
  const win = srv.window;

  return (
    <div className="flex flex-col gap-3">
      {st.pending ? <div className="panel p-3 text-[12.5px]" role="status">Employees' regimes, declarations and proofs come from the server update that is still being built. Until then each person is shown in the new regime with no declarations.</div> : null}
      {st.error ? <div className="panel p-3 text-[12.5px] x-bad">{st.error}</div> : null}
      <Card title="Declaration window" sub={win ? (win.open ? `Open${win.closesOn ? ` until ${fmtDY(win.closesOn)}` : ''}` : 'Locked: employees cannot change their regime or declarations') : 'Employees declare investments while it is open; locking it fixes the figures for TDS.'}>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[12px]"><span className="block font-medium mb-1">Closes on</span><input type="date" className="field !h-9" value={closes} min={TODAY} onChange={e => setCloses(e.target.value)} /></label>
          <Button kind="p" icon="lock-open" onClick={() => setWindow(true)}>Open declarations</Button>
          <Button icon="lock" onClick={() => setWindow(false)}>Lock declarations</Button>
        </div>
      </Card>
      <Card flush title="Employee TDS" sub={`${list.length} employees · ${inr(total)} TDS a month in total`} action={<div className="flex items-center gap-2"><SearchBox placeholder="Search employee" id="taxSearch" value={q} onChange={setQ} /><Button icon="download" onClick={exportIt}>Export</Button></div>}>
        {list.length ? <Table cols={['Employee', 'Yearly gross', 'Regime', 'Declared', 'Taxable', 'Tax a year', 'TDS a month', 'Proofs']}>
          {list.map(r => <tr key={r.id} data-tax-row={r.id}><Td><PersonCell name={r.name} /></Td><Td className="num">{r.gross ? inr(r.gross) : '—'}</Td><Td><Pill tone={r.regime === 'new' ? 'info' : 'vio'}>{r.regime === 'new' ? 'New' : 'Old'}</Pill>{r.chosen ? null : <div className="text-[11px] text-muted">default</div>}</Td><Td className="num">{r.declared ? inr(r.declared) : '—'}</Td><Td className="num">{inr(r.taxable || 0)}</Td><Td className="num">{inr(r.tax || 0)}</Td><Td className="num font-semibold">{inr(r.monthly || 0)}</Td><Td>{r.proofs}{r.toCheck ? <div className="text-[11px] x-warn">{r.toCheck} to check</div> : null}</Td></tr>)}
        </Table> : <EmptyRow>No employees match.</EmptyRow>}
      </Card>
    </div>
  );
}
