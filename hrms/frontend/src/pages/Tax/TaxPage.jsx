// Income tax (HR-086): choose the old or new regime, declare investments (80C, 80D, rent, home loan, NPS), upload
// proofs, see the yearly tax and monthly TDS, download Form 16. HR and Admin also get the employee TDS table and the
// declaration window. Saving uses /api/tax (HR-084/085, hrms/docs/frontend-api-requests.md); until the server has it,
// the estimates still work and saving says that nothing was saved.
import { useEffect, useMemo, useState } from 'react';
import { useStore, store } from '../../store/store.js';
import { isHR, empByName, salary } from '../../utils/hr.js';
import { inr, fmtDY } from '../../utils/format.js';
import { toast, useUiKey, openModal } from '../../utils/ui.js';
import RejectModal from '../../components/modals/RejectModal.jsx';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';
import { submit } from '../../utils/act.js';
import { downloadCSV } from '../../utils/csv.js';
import { recordExport } from '../../utils/exportLog.js';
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
  const srv = st.server || {}, win = srv.window || null, locked = win ? !win.open : false, proofsLocked = win ? !win.proofsOpen : false;
  const proofs = srv.proofs || {};
  // HR-084: the server's sections and, once the year's rules are confirmed by the CA, the server's figures; otherwise the screen's estimate
  const SEC = srv.rules && srv.rules.sections && srv.rules.sections.length ? srv.rules.sections : SECTIONS, confirmed = !!(srv.rules && srv.rules.status === 'Verified');
  const p2 = { ...pay, metro: dec.metro ?? pay.metro }, est = srv.regimes ? { old: srv.regimes.old, new: srv.regimes.new } : { old: taxFor('old', p2, dec), new: taxFor('new', p2, dec) }, best = better(est.old, est.new);
  const viewProof = async key => { try { await saveResponse(await taxApi.proofFile(key), `proof-${key}`); } catch (err) { toast(errorText(err)); } };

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
  const form16 = async (fy, part) => {
    if (st.pending) return toast('Form 16 downloads need the server update that is still being built.');
    try { toast('Downloading ' + await saveResponse(await taxApi.form16(fy, part), `Form16-${part === 'A' ? 'PartA' : 'PartB'}-${fy}.pdf`)); } catch (err) { toast(errorText(err)); }
  };
  const num = (k, c) => <input type="number" min={0} step={1000} className="field !h-9 w-40 text-right" aria-label={k} disabled={locked} value={dec[k] ?? ''} placeholder="0" onChange={e => setDec(d => ({ ...d, [k]: e.target.value === '' ? '' : Math.max(0, +e.target.value) }))} title={c ? `Counts up to ${inr(c)}` : undefined} />;

  return (
    <div className="flex flex-col gap-3">
      {st.pending ? <div className="panel p-3 text-[12.5px]" role="status">Saving declarations, uploading proofs and Form 16 need the server update that is still being built. The estimates below already work.</div> : null}
      {st.error ? <div className="panel p-3 text-[12.5px] x-bad">{st.error}</div> : null}
      {srv.rulesNote ? <div className="panel p-3 text-[12.5px] t-warn" role="status" data-tax-rules-note>{srv.rulesNote}</div> : confirmed ? <div className="panel p-3 text-[12.5px]" data-tax-rules-note>Tax worked out with the {srv.fy} rules confirmed by {srv.rules.verified.confirmedBy}. Payroll TDS is still entered by HR.</div> : null}
      {win ? <div className="panel p-3 text-[12.5px]" data-tax-window>{win.open ? <>Declarations are open{win.closesOn ? ` until ${fmtDY(win.closesOn)}` : ''}.</> : <>Declarations are not open for {FY.label}. Ask HR if something needs to change.</>}{win.proofsOpen ? <> Proofs are accepted{win.proofClosesOn ? ` until ${fmtDY(win.proofClosesOn)}` : ''}.</> : null}</div> : null}
      {!pay.gross ? <div className="panel p-3 text-[12.5px] text-muted">Your salary is not set up yet, so there is nothing to estimate. HR adds it under Settings → Salary.</div> : null}

      <Card title="Choose your regime" sub={srv.regimes ? `Yearly gross ${inr(srv.regimes.new.taxable !== undefined ? (srv.regimes.pay ? srv.regimes.pay.gross : pay.gross) : pay.gross)} · worked out by the server with the confirmed rules` : `Yearly gross ${inr(pay.gross)} · estimate only (rules not confirmed), including 4% cess, without surcharge`}>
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
          {SEC.map(s => (
            <li key={s.key} className="flex flex-wrap items-center gap-3 py-2.5" data-section={s.key}>
              <div className="flex-1 min-w-[220px] text-[12.5px]"><div className="font-medium">{s.label}</div><div className="text-[11.5px] text-muted">{s.cap ? `Limit ${inr(s.cap)}` : `HRA exemption works out at ${inr(Math.max(0, Math.min(pay.hra, (+dec.rent || 0) - pay.basic * 0.1, pay.basic * (dec.metro ?? pay.metro ? 0.5 : 0.4))))} a year`}</div></div>
              {s.key === 'rent' && srv.rules ? <input className="field !h-8 !w-40 text-[12px]" aria-label="City where you rent" placeholder="City where you rent" disabled={locked} value={dec.rentCity || ''} onChange={e => setDec(d => ({ ...d, rentCity: e.target.value }))} title={`Metro (50% of basic): ${(srv.rules.metroCities || []).join(', ')}`} /> : s.key === 'rent' ? <label className="text-[12px] flex items-center gap-1.5"><input type="checkbox" disabled={locked} checked={!!(dec.metro ?? pay.metro)} onChange={e => setDec(d => ({ ...d, metro: e.target.checked }))} />Metro city</label> : null}
              {s.key === 's80dParents' ? <label className="text-[12px] flex items-center gap-1.5"><input type="checkbox" disabled={locked} checked={!!dec.parentsSenior} onChange={e => setDec(d => ({ ...d, parentsSenior: e.target.checked }))} />A parent is 60 or older</label> : null}
              {s.key === 'rent' && +dec.rent > 0 ? <span className="flex gap-2 w-full"><input className="field !h-8 flex-1 text-[12px]" aria-label="Landlord name" placeholder="Landlord name" disabled={locked} value={dec.landlordName || ''} onChange={e => setDec(d => ({ ...d, landlordName: e.target.value }))} /><input className="field !h-8 !w-40 text-[12px] uppercase" aria-label="Landlord PAN" placeholder="Landlord PAN" disabled={locked} value={dec.landlordPan || ''} onChange={e => setDec(d => ({ ...d, landlordPan: e.target.value.toUpperCase() }))} /></span> : null}
              {s.hrEntered ? <span className="num text-[12.5px] w-40 text-right" title="Entered by HR">{dec[s.key] ? inr(dec[s.key]) : '—'}</span> : num(s.key, s.cap)}
            </li>
          ))}
        </ul>
        {srv.rules && srv.rules.landlordPanAbove != null && +dec.rent > srv.rules.landlordPanAbove ? <p className="text-[11.5px] text-muted mt-2">Rent above {inr(srv.rules.landlordPanAbove)} a year: the landlord's name and PAN are required.</p> : null}
        {srv.joinedThisYear && srv.rules && srv.rules.previousEmployer ? <div className="mt-3 border-t border-line pt-3" data-prev-employer><div className="font-medium text-[12.5px] mb-2">Previous employer this year (Form 12B)</div>
          <div className="flex flex-wrap gap-2 text-[12px]"><input className="field !h-8 flex-1 min-w-[180px]" aria-label="Previous employer" placeholder="Previous employer's name" disabled={locked} value={dec.prevEmployerName || ''} onChange={e => setDec(d => ({ ...d, prevEmployerName: e.target.value }))} />
            {[['prevSalary', 'Salary paid'], ['prevTds', 'TDS deducted'], ['prevPt', 'Professional tax']].map(([k, l]) => <input key={k} type="number" min={0} className="field !h-8 !w-36 text-right" aria-label={l} placeholder={l} disabled={locked} value={dec[k] ?? ''} onChange={e => setDec(d => ({ ...d, [k]: e.target.value === '' ? '' : Math.max(0, +e.target.value) }))} />)}</div></div> : null}
        {srv.final ? <p className="text-[12px] mt-3" data-final-tax>With only HR-verified proofs counted: <b className="num">{inr(srv.final[regime].tax)}</b> a year{srv.final[regime].previousEmployerTds ? ` (${inr(srv.final[regime].taxAfterPreviousTds)} after the previous employer's TDS)` : ''}.</p> : null}
      </Card>

      <Card title="Proofs" sub="PDF, JPG or PNG, up to 5 MB each. HR verifies them before the last quarter's TDS.">
        {[...SEC, ...(+dec.prevSalary > 0 ? [{ key: 'prevEmployer', label: 'Previous employer · Form 12B / Form 16', proof: true }] : [])].filter(s => +dec[s.key === 'prevEmployer' ? 'prevSalary' : s.key] > 0 && s.proof !== false).length ? <ul className="divide-y divide-line -my-1" data-proofs>
          {[...SEC, ...(+dec.prevSalary > 0 ? [{ key: 'prevEmployer', label: 'Previous employer · Form 12B / Form 16', proof: true }] : [])].filter(s => +dec[s.key === 'prevEmployer' ? 'prevSalary' : s.key] > 0 && s.proof !== false).map(s => { const p = proofs[s.key] || { status: 'Not uploaded' }; return (
            <li key={s.key} className="flex flex-wrap items-center gap-3 py-2.5 text-[12.5px]">
              <div className="flex-1 min-w-[200px]"><div className="font-medium">{s.label.split(' · ')[0]}</div><div className="text-[11.5px] text-muted">Declared {inr(+dec[s.key === 'prevEmployer' ? 'prevSalary' : s.key])}{p.file ? ` · ${p.file}` : ''}</div></div>
              <Pill tone={PROOF_TONE[p.status] || 'neu'}>{p.status}</Pill>{p.note ? <span className="text-[11.5px] text-muted">{p.note}</span> : null}
              {p.file && st.server ? <Button kind="s !h-8" icon="eye" onClick={() => viewProof(s.key)}>View</Button> : null}
              <label className={`btn btn-s !h-8 ${proofsLocked || p.status === 'Verified' ? 'opacity-50 pointer-events-none' : ''}`}>Upload<input type="file" className="hidden" accept=".pdf,.jpg,.jpeg,.png" onChange={e => { upload(s.key, e.target.files[0]); e.target.value = ''; }} /></label>
            </li>
          ); })}
        </ul> : <EmptyRow>Declare an amount above to upload its proof.</EmptyRow>}
      </Card>

      {srv.projection ? <Card title="This month's TDS" sub={srv.payrollTds ? 'Payroll suggests this figure to HR each month' : 'Worked out with the confirmed rules; payroll TDS is still entered by HR'}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]" data-tds-projection><div><div className="text-muted">Tax for the year</div><div className="num font-semibold">{inr(srv.projection.tax)}</div></div><div><div className="text-muted">Deducted so far</div><div className="num font-semibold">{inr(srv.projection.tdsSoFar + srv.projection.previousEmployerTds)}</div></div><div><div className="text-muted">Months left</div><div className="num font-semibold">{srv.projection.monthsLeft}</div></div><div><div className="text-muted">TDS a month</div><div className="num font-semibold">{inr(srv.projection.suggested)}</div></div></div>
        <div className="text-[11.5px] text-muted mt-2">{srv.projection.basis === 'final' ? 'Only proofs HR verified count now that the proof window has closed.' : 'Based on what you declared; after the proof window only verified proofs count.'}{srv.projection.notes.length ? ' ' + srv.projection.notes.join(' ') : ''}</div>
      </Card> : null}

      <Card title="Form 16" sub="Issued by HR after the financial year ends (by 15 June). Part B / the Form 130 statement is made from your payslips; Part A comes from the income-tax site (TRACES).">
        {(srv.form16Detail || []).length ? <ul className="divide-y divide-line -my-1" data-form16>
          {srv.form16Detail.map(f => (
            <li key={f.fy} className="flex flex-wrap items-center gap-2 py-2 text-[12.5px]" data-form16-fy={f.fy}><span className="flex-1 font-medium">FY {f.fy}{f.revised ? <span className="text-[11px] text-muted"> · revised</span> : null}<div className="text-[11px] text-muted font-normal">Issued {fmtDY(String(f.issuedAt).slice(0, 10))}</div></span>
              <Button kind="s !h-7" icon="download" onClick={() => form16(f.fy, 'B')}>{+f.fy.slice(0, 4) >= 2026 ? 'Form 130 statement' : 'Part B'}</Button>
              {f.partA ? <Button kind="s !h-7" icon="download" onClick={() => form16(f.fy, 'A')}>Part A</Button> : <Pill tone="neu">Part A not uploaded yet</Pill>}</li>))}
        </ul> : <EmptyRow>{st.server ? 'No Form 16 issued to you yet.' : 'Form 16 appears here once HR issues it.'}</EmptyRow>}
      </Card>
    </div>
  );
}

function TeamTax() {
  const { db } = useStore();
  const [st, setSt] = useState({ loading: true });
  const [q, setQ] = useState('');
  const [opens, setOpens] = useState(''), [closes, setCloses] = useState(`${FY.start + 1}-01-31`), [proofOpens, setProofOpens] = useState(''), [proofCloses, setProofCloses] = useState('');
  useEffect(() => { taxApi.employees().then(r => setSt({ server: r })).catch(err => setSt(serverPending(err) ? { pending: true } : { error: errorText(err) })); }, []);
  const srv = st.server || {}, byEmp = new Map((srv.items || []).map(x => [x.employeeId, x]));

  const rows = useMemo(() => db.emp.filter(e => e.st !== 'Exited').map(e => {
    const x = byEmp.get(e.id) || {}, pay = payOf(e.name), regime = x.regime || 'new', d = x.declarations || {};
    const t = x.tax != null ? { tax: x.tax, monthly: x.monthly, taxable: x.taxable, server: true } : taxFor(regime, pay, d);
    const declared = SECTIONS.reduce((a, s) => a + (+d[s.key] || 0), 0), pr = Object.values(x.proofs || {});
    return { id: e.id, name: e.name, dep: e.dep, gross: pay.gross, regime, chosen: !!x.regime, declared, ...t, x, proofs: pr.length ? `${pr.filter(p => p.status === 'Verified').length} of ${pr.length} verified` : '—', toCheck: pr.filter(p => p.status === 'Submitted').length };
  }), [db.emp, st]);
  const list = rows.filter(r => matches(q, r.name, r.dep, r.id));
  const total = list.reduce((a, r) => a + (r.monthly || 0), 0);

  const setWindow = open => {
    if (st.pending) return toast(PENDING_TEXT);
    taxApi.setWindow({ open, ...(opens ? { opensOn: opens } : {}), closesOn: closes, ...(proofOpens || proofCloses ? { proofOpensOn: proofOpens, proofClosesOn: proofCloses } : {}) }).then(r => { toast(r.message || (open ? 'Declarations opened' : 'Declarations locked')); setSt(s => ({ ...s, server: { ...s.server, window: r.window || { open, closesOn: closes } } })); }).catch(err => toast(errorText(err)));
  };
  const exportIt = () => recordExport('tds', FY.label, list.length).then(() => { downloadCSV(`tds-${FY.label}.csv`, [['Employee ID', 'Employee', 'Department', 'Yearly gross', 'Regime', 'Declared', 'Taxable', 'Tax a year', 'TDS a month', 'Proofs'], ...list.map(r => [r.id, r.name, r.dep, r.gross, r.regime === 'new' ? 'New' : 'Old', r.declared, r.taxable, r.tax, r.monthly, r.proofs])]); toast(`Downloaded tds-${FY.label}.csv`); }).catch(err => toast(errorText(err)));
  const win = srv.window;

  return (
    <div className="flex flex-col gap-3">
      {st.pending ? <div className="panel p-3 text-[12.5px]" role="status">Employees' regimes, declarations and proofs come from the server update that is still being built. Until then each person is shown in the new regime with no declarations.</div> : null}
      {st.error ? <div className="panel p-3 text-[12.5px] x-bad">{st.error}</div> : null}
      {srv.rulesNote ? <div className="panel p-3 text-[12.5px] t-warn" role="status" data-tax-rules-note>{srv.rulesNote} Figures below marked "estimate" come from the screen, not from confirmed rules.</div> : null}
      <TaxRulesCard />
      <Card title="Declaration window" sub={win ? (win.open ? `Open${win.closesOn ? ` until ${fmtDY(win.closesOn)}` : ''}` : 'Locked: employees cannot change their regime or declarations') : 'Employees declare investments while it is open; locking it fixes the figures for TDS.'}>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[12px]"><span className="block font-medium mb-1">Declarations from</span><input type="date" className="field !h-9" aria-label="Declarations from" value={opens} onChange={e => setOpens(e.target.value)} /></label>
          <label className="text-[12px]"><span className="block font-medium mb-1">Closes on</span><input type="date" className="field !h-9" value={closes} min={TODAY} onChange={e => setCloses(e.target.value)} /></label>
          <label className="text-[12px]"><span className="block font-medium mb-1">Proofs from</span><input type="date" className="field !h-9" aria-label="Proofs from" value={proofOpens} onChange={e => setProofOpens(e.target.value)} /></label>
          <label className="text-[12px]"><span className="block font-medium mb-1">Proofs until</span><input type="date" className="field !h-9" aria-label="Proofs until" value={proofCloses} min={proofOpens || undefined} onChange={e => setProofCloses(e.target.value)} /></label>
          <Button kind="p" icon="lock-open" onClick={() => setWindow(true)}>Open declarations</Button>
          <Button icon="lock" onClick={() => setWindow(false)}>Lock declarations</Button>
        </div>
      </Card>
      <Card flush title="Employee TDS" sub={`${list.length} employees · ${inr(total)} TDS a month in total`} action={<div className="flex items-center gap-2"><SearchBox placeholder="Search employee" id="taxSearch" value={q} onChange={setQ} /><Button icon="download" disabled={!list.length} title={list.length ? undefined : 'Nothing to export'} onClick={exportIt}>Export</Button></div>}>
        {list.length ? <Table cols={['Employee', 'Yearly gross', 'Regime', 'Declared', 'Taxable', 'Tax a year', 'TDS a month', 'Proofs', '']}>
          {list.map(r => <tr key={r.id} data-tax-row={r.id}><Td><PersonCell name={r.name} /></Td><Td className="num">{r.gross ? inr(r.gross) : '—'}</Td><Td><Pill tone={r.regime === 'new' ? 'info' : 'vio'}>{r.regime === 'new' ? 'New' : 'Old'}</Pill>{r.chosen ? null : <div className="text-[11px] text-muted">default</div>}</Td><Td className="num">{r.declared ? inr(r.declared) : '—'}</Td><Td className="num">{inr(r.taxable || 0)}</Td><Td className="num">{inr(r.tax || 0)}</Td><Td className="num font-semibold">{inr(r.monthly || 0)}</Td><Td>{r.proofs}{r.toCheck ? <div className="text-[11px] x-warn">{r.toCheck} to check</div> : null}{r.server ? null : <div className="text-[11px] text-muted">estimate</div>}</Td><Td>{Object.keys((r.x && r.x.proofs) || {}).length || (srv.rules && srv.rules.employerNps) ? <Button kind="s !h-7" icon="file-check" onClick={() => openModal(<ProofReviewModal row={r} nps={!!(srv.rules && srv.rules.employerNps)} onDone={() => taxApi.employees().then(x => setSt({ server: x }))} />)}>Review</Button> : null}</Td></tr>)}
        </Table> : <EmptyRow>No employees match.</EmptyRow>}
      </Card>
      <Form16Card />
    </div>
  );
}

// HR-085: Form 16 after the year ends. Part B / the Form 130 statement is made from the frozen payslips with the CA-confirmed
// rules; Part A is the TRACES PDF HR uploads for each person. Nobody issues or uploads their own.
function Form16Card() {
  const years = [FY.start - 1, FY.start - 2].map(y => `${y}-${String(y + 1).slice(2)}`);
  const [fy, setFy] = useUiKey('tax-f16-fy', years[0]);
  const [d, setD] = useState(null), [busy, setBusy] = useState(false);
  const load = () => taxApi.form16List(fy).then(setD).catch(err => setD({ error: errorText(err) }));
  useEffect(() => { setD(null); load(); }, [fy]); // eslint-disable-line react-hooks/exhaustive-deps
  const issue = ids => { setBusy(true); taxApi.issueForm16(fy, ids).then(r => { toast(r.message); load(); }).catch(err => toast(errorText(err))).finally(() => setBusy(false)); };
  const upload = (id, file) => { if (!file) return; const fd = new FormData(); fd.append('file', file); taxApi.uploadPartA(id, fy, fd).then(r => { toast(r.message); load(); }).catch(err => toast(errorText(err))); };
  const view = async (id, part) => { try { await saveResponse(await taxApi.employeeForm16(id, fy, part), `Form16-${part}-${fy}-${id}.pdf`); } catch (err) { toast(errorText(err)); } };
  return (
    <Card flush title="Form 16" sub={d && d.title ? `${d.title} for ${fy}, from the frozen payslips; Part A from TRACES` : 'Issued after the year ends'}
      action={<div className="flex items-center gap-2"><select aria-label="Form 16 year" className="field !h-8 !w-[110px] text-[12px]" value={fy} onChange={e => setFy(e.target.value)}>{years.map(y => <option key={y} value={y}>FY {y}</option>)}</select>{d && d.canIssue && d.items.length ? <Button kind="p" icon="file-check" disabled={busy} onClick={() => issue()}>Issue to all</Button> : null}</div>}>
      {!d ? <div className="p-4 text-[12.5px] text-muted">Loading…</div> : d.error ? <div className="p-4 text-[12.5px] x-bad">{d.error}</div> : <>
        {d.blocks.length ? <div className="px-4 py-3 text-[12px] t-warn border-b border-line" data-form16-blocks><b className="font-semibold">Cannot issue yet:</b><ul className="list-disc pl-4 mt-1">{d.blocks.map(b => <li key={b}>{b}</li>)}</ul></div> : null}
        {d.items.length ? <Table cols={['Employee', 'Status', { t: 'Tax', r: 1 }, { t: 'TDS', r: 1 }, 'Part A', '']}>
          {d.items.map(x => <tr key={x.employeeId} data-form16-row={x.employeeId}><Td><PersonCell name={x.name} />{x.exited ? <div className="text-[11px] text-muted">left</div> : null}</Td>
            <Td>{x.issued ? <><Pill tone="good">Issued</Pill><div className="text-[11px] text-muted">{fmtDY(String(x.issuedAt).slice(0, 10))}{x.revised ? ' · revised' : ''}</div></> : <Pill tone="neu">Not issued</Pill>}</Td>
            <Td className="text-right num">{x.tax != null ? inr(x.tax) : '—'}</Td><Td className="text-right num">{x.tds != null ? inr(x.tds) : '—'}</Td>
            <Td>{x.partA ? <Pill tone="good">Uploaded</Pill> : <label className="btn-s !h-7 cursor-pointer text-[12px]">Upload PDF<input type="file" accept="application/pdf" className="hidden" aria-label={`Part A for ${x.name}`} onChange={e => upload(x.employeeId, e.target.files[0])} /></label>}</Td>
            <Td className="text-right whitespace-nowrap">{x.issued ? <Button kind="s !h-7" icon="eye" onClick={() => view(x.employeeId, 'B')}>Part B</Button> : null}{x.partA ? <Button kind="s !h-7" icon="eye" onClick={() => view(x.employeeId, 'A')}>Part A</Button> : null}{d.canIssue ? <Button kind="s !h-7" icon="file-check" disabled={busy} onClick={() => issue([x.employeeId])}>{x.issued ? 'Re-issue' : 'Issue'}</Button> : null}</Td></tr>)}
        </Table> : <EmptyRow>Nobody has a frozen payslip in {fy}.</EmptyRow>}
      </>}
    </Card>
  );
}

// HR-084: HR / Admin check an employee's proofs (never their own: the server refuses it)
function ProofReviewModal({ row, onDone, nps }) {
  const [npsAmt, setNpsAmt] = useState(((row.x && row.x.declarations) || {}).s80ccd2 || '');
  const proofs = (row.x && row.x.proofs) || {};
  const view = async key => { try { await saveResponse(await taxApi.employeeProofFile(row.id, key), `proof-${row.id}-${key}`); } catch (err) { toast(errorText(err)); } };
  const decide = (key, status) => status === 'Rejected'
    ? openModal(<RejectModal title={`Reject the ${key} proof of ${row.name}`} submit="Reject proof" onReject={note => taxApi.verifyProof(row.id, key, 'Rejected', note).then(r => { onDone(); return r.message; })} />)
    : taxApi.verifyProof(row.id, key, 'Verified').then(r => { toast(r.message); onDone(); }).catch(err => toast(errorText(err)));
  return (
    <Modal title={`Tax proofs · ${row.name}`} sub="Opening a proof is written to the audit log.">
      <ul className="divide-y divide-line -my-1" data-proof-review>{Object.entries(proofs).map(([k, p]) => (
        <li key={k} className="flex flex-wrap items-center gap-2 py-2 text-[12.5px]"><span className="flex-1 font-medium">{k}</span><span className="text-muted">{p.file}</span><Pill tone={PROOF_TONE[p.status] || 'neu'}>{p.status}</Pill>
          <Button kind="s !h-7" icon="eye" onClick={() => view(k)}>View</Button>
          {p.status === 'Submitted' ? <><Button kind="s !h-7" icon="check" onClick={() => decide(k, 'Verified')}>Verify</Button><Button kind="s !h-7" icon="x" onClick={() => decide(k, 'Rejected')}>Reject</Button></> : null}</li>))}
      </ul>
      {nps ? <div className="flex items-end gap-2 mt-3 border-t border-line pt-3" data-employer-nps><label className="text-[12px] flex-1"><span className="block font-medium mb-1">Employer NPS contribution for the year (80CCD(2))</span><input type="number" min={0} className="field !h-9" aria-label="Employer NPS" value={npsAmt} onChange={e => setNpsAmt(e.target.value)} /></label>
        <Button icon="save" onClick={() => taxApi.setEmployerNps(row.id, +npsAmt || 0).then(r => { toast(r.message); onDone(); }).catch(err => toast(errorText(err)))}>Save</Button></div> : null}
    </Modal>
  );
}

// HR-084: the tax rules per year are data. They stay a draft until Admin records the CA's confirmation; only then are they used.
function TaxRulesCard() {
  const [d, setD] = useState(null);
  const load = () => taxApi.rules().then(setD).catch(err => setD({ error: errorText(err) }));
  useEffect(() => { load(); }, []);
  if (!d) return null;
  if (d.error) return <div className="panel p-3 text-[12.5px] x-bad">{d.error}</div>;
  const admin = store.role === 'admin';
  return (
    <Card flush title="Tax rules" sub="Slabs, rebate, deductions and HRA cities per year. A draft is never used for anyone's tax. Once confirmed, Admin can let payroll suggest monthly TDS; HR still accepts it.">
      <Table cols={['Year', 'Law', 'Status', 'Version', 'Payroll TDS', '']}>{d.items.map(y => (
        <tr key={y.fy} data-tax-rules={y.fy}><Td className="font-semibold">{y.fy}{y.fy === d.current ? <span className="text-[11px] text-muted"> (current)</span> : null}</Td><Td>Income-tax Act {y.act}</Td>
          <Td>{y.status === 'Verified' ? <><Pill tone="good">Confirmed</Pill><div className="text-[11px] text-muted">by {y.verified.confirmedBy}</div></> : <Pill tone="warn">Draft – not confirmed</Pill>}</Td><Td className="num">{y.version}</Td>
          <Td data-payroll-tds={y.fy}>{y.payrollTds && y.payrollTds.active ? <Pill tone="good">Suggested to HR</Pill> : <Pill tone="neu">Entered by HR</Pill>}{admin && y.status === 'Verified' ? <div><button type="button" className="text-[11px] underline text-acc" onClick={() => openModal(<PayrollTdsModal y={y} onDone={load} />)}>{y.payrollTds && y.payrollTds.enabled ? 'Switch off' : 'Switch on'}</button></div> : null}</Td>
          <Td className="text-right whitespace-nowrap">{admin ? <span className="inline-flex gap-1">
            <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<RulesEditModal y={y} onDone={load} />)}>Edit</Button>
            {y.status === 'Verified' ? <Button kind="s !h-7" icon="undo-2" onClick={() => openModal(<RejectModal title={`Withdraw the confirmation of ${y.fy}`} submit="Withdraw" onReject={note => taxApi.withdrawRules(y.fy, { note }).then(r => { load(); return r.message; })} />)}>Withdraw</Button>
              : <Button kind="s !h-7" icon="badge-check" onClick={() => openModal(<RulesVerifyModal y={y} onDone={load} />)}>Record CA confirmation</Button>}</span> : null}</Td></tr>))}
      </Table>
    </Card>
  );
}
// HR-085: Admin lets payroll suggest the projected TDS for a year (only with CA-confirmed rules); HR still accepts each month
function PayrollTdsModal({ y, onDone }) {
  const on = !!(y.payrollTds && y.payrollTds.enabled);
  const onSubmit = f => submit(() => taxApi.setPayrollTds(y.fy, !on, f.note), {}).then(r => { onDone(); return r; });
  return (
    <Modal title={`${on ? 'Stop' : 'Start'} TDS suggestions in payroll · ${y.fy}`} sub={on ? 'Payroll stops suggesting TDS; what HR already accepted stays.' : 'Each month payroll shows the projected TDS: (yearly tax − TDS deducted so far) ÷ months left. HR accepts it before HR review; nothing is deducted without that.'} submit={on ? 'Switch off' : 'Switch on'} onSubmit={onSubmit}>
      <FieldGrid><Field name="note" label="Why (e.g. approved by Finance on …)" req span /></FieldGrid>
    </Modal>
  );
}
function RulesVerifyModal({ y, onDone }) {
  const onSubmit = f => submit(() => taxApi.verifyRules(y.fy, { confirmedBy: f.who, note: f.note }), {}).then(r => { onDone(); return r; });
  return (
    <Modal title={`Confirm the ${y.fy} tax rules (version ${y.version})`} sub="Record only what the company's CA / payroll consultant has confirmed in writing. From then on tax figures use these rules (payroll TDS is not changed)." submit="Record confirmation" onSubmit={onSubmit}>
      <FieldGrid><Field name="who" label="Confirmed by (CA / consultant, firm)" req span /><Field name="note" label="How and when (e.g. email of 5 Jan 2027, reference)" type="textarea" req span /></FieldGrid>
    </Modal>
  );
}
function RulesEditModal({ y, onDone }) {
  const onSubmit = f => { let rules; try { rules = JSON.parse(f.rules); } catch { toast('The rules are not valid JSON'); return false; } return submit(() => taxApi.saveRules(y.fy, { rules, note: f.note }), {}).then(r => { onDone(); return r; }); };
  return (
    <Modal title={`Edit the ${y.fy} tax rules`} sub="Saving makes a new version and sets it back to Draft until the CA confirms it again." submit="Save as draft" onSubmit={onSubmit} wide>
      <FieldGrid><Field name="rules" label="Rules (slabs, rebate, surcharge, cess, HRA cities, sections)" type="textarea" span value={JSON.stringify(y.rules, null, 2)} /><Field name="note" label="What changed and why" req span /></FieldGrid>
    </Modal>
  );
}
