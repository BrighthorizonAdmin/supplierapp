import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../store/store.js';
import { payslipFor, runOf, runTotals, loanBal } from '../../utils/hr.js';
import { PAY_STEPS } from '../../data/constants.js';
import { addDays, fmtD, fmtMY, inr } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import { downloadPayslip } from '../../utils/payslip.js';
import { errorText } from '../../api/client.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import { SecLabel } from '../../components/common/misc.jsx';
import { PayAddModal, LoanModal, StartPayrollModal, LoanEmiModal, LoanPauseModal, LoanCloseModal } from '../../components/modals/PayrollModals.jsx';
import { store } from '../../store/store.js';
import RejectModal from '../../components/modals/RejectModal.jsx';
import { payrollApi } from '../../api/services.js';
import { act } from '../../utils/act.js';
import SalaryFilesCard from './SalaryFiles.jsx';
import { payStep, payDel, payJournal, payRegister } from './payrollActions.js';

const slip = (empId, ym) => downloadPayslip(empId, ym).then(() => toast('Payslip PDF downloaded')).catch(err => toast(errorText(err)));
const nextMonth = ym => { const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

// Five-step workflow strip: done steps get a tick, the current one is highlighted.
// HR-077: gross and net of each person against last month, checked by the server (GET /payroll/runs/:month/variance)
function VarianceCard({ ym, step }) {
  const [th, setTh] = useUiKey('pay-var-th', '5');
  const [d, setD] = useState(null);
  useEffect(() => { let live = true; setD(null); payrollApi.variance(ym, +th).then(r => live && setD(r)).catch(e => live && setD({ error: errorText(e) })); return () => { live = false; }; }, [ym, th, step]);
  const flagged = d && d.items ? d.items.filter(x => x.flagged) : [];
  return (
    <Card title="Variance check" sub={d && d.available ? `Gross and net ${fmtMY(ym)} against ${fmtMY(d.previous)}` : ''} action={<select aria-label="Variance threshold" className="field !h-8 !w-[90px] text-[12px]" value={th} onChange={e => setTh(e.target.value)}>{['5', '10', '15', '20'].map(v => <option key={v} value={v}>{v}%</option>)}</select>}>
      {!d ? <div className="text-[12.5px] text-muted">Checking…</div> : d.error ? <div className="text-[12.5px] x-bad">{d.error}</div> : !d.available ? <div className="text-[12.5px] text-muted">{d.message}</div> : <>
        <div className="text-[12px] text-muted mb-2" data-variance-total="">{`Total net ${inr(d.totals.prevNet)} → ${inr(d.totals.net)} (${d.totals.netPct > 0 ? '+' : ''}${d.totals.netPct ?? 0}%) · ${d.totals.prevPeople} → ${d.totals.people} people · ${d.flagged} flagged`}</div>
        {flagged.length ? <ul className="divide-y divide-line -my-1" data-variance="">{flagged.map(x => <li key={x.employeeId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"><PersonCell name={x.name} /><span className="flex-1 text-[11.5px] text-muted text-right num">{x.prevNet == null ? 'new' : inr(x.prevNet)} → {x.net == null ? 'not paid' : inr(x.net)}</span><Pill tone={x.netPct != null && Math.abs(x.netPct) < 15 ? 'warn' : 'bad'}>{x.reasons.join(' · ')}</Pill></li>)}</ul> : <div className="text-[12.5px] text-muted">{`No one changed by ${d.threshold}% or more.`}</div>}
      </>}
    </Card>
  );
}

// HR-085: TDS worked out by the tax projection ((yearly tax − TDS so far) ÷ months left). Shown only when the year's rules are
// CA-confirmed and Admin switched it on; HR accepts the figures (they become ordinary "TDS (entered by HR)" lines).
function TdsSuggestCard({ ym, step, editable }) {
  const [d, setD] = useState(null), [replace, setReplace] = useState(false), [busy, setBusy] = useState(false);
  const load = () => payrollApi.tdsSuggestions(ym).then(setD).catch(e => setD({ error: errorText(e) }));
  useEffect(() => { setD(null); load(); }, [ym, step]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return null;
  if (d.error) return <Card title="Suggested TDS"><div className="text-[12.5px] x-bad">{d.error}</div></Card>;
  if (!d.active || d.frozen) return <Card title="Suggested TDS"><div className="text-[12.5px] text-muted" data-tds-off>{d.reason}</div></Card>;
  const diff = d.items.filter(x => x.differs);
  const accept = ids => { setBusy(true); act(() => payrollApi.acceptTds(ym, ids, replace), { reload: ['payroll'] }).then(load).finally(() => setBusy(false)); };
  return (
    <Card title="Suggested TDS" sub={`Tax projection with the ${d.fy} rules (version ${d.rulesVersion}): yearly tax less TDS already deducted, spread over the months left`} flush
      action={editable && diff.length ? <div className="flex items-center gap-2"><label className="text-[11.5px] flex items-center gap-1"><input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} />replace TDS entered by hand</label><Button kind="p" icon="check" disabled={busy} onClick={() => accept(diff.map(x => x.employeeId))}>Accept all ({diff.length})</Button></div> : null}>
      {d.items.length ? <Table cols={['Employee', 'Basis', { t: 'Tax a year', r: 1 }, { t: 'TDS so far', r: 1 }, { t: 'Months left', r: 1 }, { t: 'Suggested', r: 1 }, { t: 'Entered', r: 1 }, '']}>
        {d.items.map(x => <tr key={x.employeeId} data-tds-sugg={x.employeeId}><Td><PersonCell name={x.name} />{x.notes.length ? <div className="text-[11px] x-warn">{x.notes.join(' ')}</div> : null}</Td><Td>{x.regime === 'new' ? 'New' : 'Old'} · {x.basis === 'final' ? 'verified proofs' : 'declared'}</Td>
          <Td className="text-right num">{inr(x.tax)}</Td><Td className="text-right num">{inr(x.tdsSoFar + x.previousEmployerTds)}</Td><Td className="text-right num">{x.monthsLeft}</Td><Td className="text-right num font-semibold">{inr(x.suggested)}</Td>
          <Td className="text-right num">{x.entered ? inr(x.entered) : '—'}{x.manual ? <div className="text-[11px] text-muted">by hand</div> : null}</Td>
          <Td className="text-right">{editable && x.differs ? <Button kind="s !h-7" icon="check" disabled={busy} onClick={() => accept([x.employeeId])}>Accept</Button> : !x.differs ? <Pill tone="good">Matches</Pill> : null}</Td></tr>)}
      </Table> : <EmptyRow>Nobody in this payroll.</EmptyRow>}
    </Card>
  );
}

function Steps({ r }) {
  return (
    <div className="panel p-4 mb-3"><ol className="grid grid-cols-2 md:grid-cols-5 gap-3">
      {PAY_STEPS.map(([todo, done], i) => { const st = i < r.step ? 1 : i === r.step ? 0 : -1, log = (r.steps || [])[i] || {}; return (
        <li key={i} className="flex items-start gap-3">
          <span className={`w-8 h-8 shrink-0 rounded-full grid place-items-center text-[11.5px] font-bold ${st === 1 ? 'bg-good text-white' : st === 0 ? 'bg-acc text-accfg' : 'bg-ink/[.07] text-muted'}`}>{st === 1 ? <Icon name="check" className="w-4 h-4" /> : i + 1}</span>
          <div><div className={`text-[12.5px] font-semibold ${st === -1 ? 'text-muted' : ''}`}>{st === 1 ? done : todo}</div><div className="text-[11.5px] text-muted">{st === 1 ? (i === 4 && r.paidOn ? 'Paid ' + fmtD(r.paidOn) : log.by ? `by ${log.by}` : 'Done') : st === 0 ? (i >= 3 ? 'Next step · Admin' : 'Next step') : 'Waiting'}</div></div>
        </li>); })}
    </ol></div>
  );
}

const Line = ({ a, b, bold }) => <div className={`flex justify-between py-1.5 ${bold ? 'font-semibold border-t border-line mt-1 pt-2' : ''}`}><span className={bold ? '' : 'text-muted'}>{a}</span><span className="num">{b}</span></div>;

export default function PayrollPage() {
  const { db, role, loading } = useStore();
  const yms = db.payruns.map(r => r.ym).sort().reverse();
  const [ymPick, setYm] = useUiKey('pay-ym', yms[0]);
  const ym = yms.includes(ymPick) ? ymPick : yms[0];
  const [empPick, setEmp] = useUiKey('pay-emp', '');
  const [cols, setCols] = useUiKey('pay-cols', 'Summary');
  const admin = role === 'admin';
  const loans = (
    <Card title="Loans and advances" sub="EMIs are deducted in payroll from the first month until repaid" flush action={<Button icon="plus" onClick={() => openModal(<LoanModal />)}>New</Button>}>
      {db.loans.length ? <Table cols={['Employee', 'Type', { t: 'Amount', r: 1 }, { t: 'EMI', r: 1 }, { t: 'Balance', r: 1 }, '']}>
        {db.loans.map(l => <tr key={l.id}><Td><PersonCell name={l.name} /></Td><Td>{l.type}<div className="text-[11px] text-muted">from {fmtMY(l.start)}{l.status === 'Closed' ? ' · repaid' : ''}</div></Td><Td className="text-right num">{inr(l.amt)}</Td><Td className="text-right num">{inr(l.emi)}</Td><Td className="text-right num font-semibold">{loanBal(l) ? inr(loanBal(l)) : <Pill tone="good">Repaid</Pill>}{l.pauses && l.pauses.length ? <div className="text-[11px] text-muted font-normal">No EMI: {l.pauses.map(x => fmtMY(x.month)).join(', ')}</div> : null}</Td>
          <Td className="text-right whitespace-nowrap">{l.status === 'Active' && loanBal(l) && !(store.role !== 'admin' && store.self && store.self.id === l.empId) ? <span className="inline-flex"><IconButton icon="pencil" label={`Change EMI of ${l.id}`} onClick={() => openModal(<LoanEmiModal loan={l} />)} /><IconButton icon="calendar-x" label={`Skip an EMI of ${l.id}`} onClick={() => openModal(<LoanPauseModal loan={l} />)} /><IconButton icon="circle-check" label={`Close ${l.id} early`} onClick={() => openModal(<LoanCloseModal loan={l} />)} /></span> : null}</Td></tr>)}
      </Table> : <EmptyRow>No loans or advances.</EmptyRow>}
    </Card>
  );
  if (!yms.length) return (
    <>
      <PageHead title="Payroll" sub="Monthly payroll runs, payslips, bank transfer and journal.">
        <Button kind="p" icon="plus" onClick={() => openModal(<StartPayrollModal month={db.payNextMonth} />)}>Start {db.payNextMonth ? fmtMY(db.payNextMonth) : ''} payroll</Button>
      </PageHead>
      <div className="panel mb-3"><EmptyRow>{!db.payrollLoaded && loading ? 'Loading payroll…' : 'No payroll runs yet. Start the first month; employees without salary information are left out and listed.'}</EmptyRow></div>
      {loans}
    </>
  );
  const r = runOf(ym), t = runTotals(r), open = r.step < 5, editable = r.canAdjust;
  const people = Object.values(db.payEntries[ym] || {});
  const pick = people.find(p => p.name === empPick) ? empPick : (people[0] || {}).name;
  const ps = pick ? payslipFor(pick, ym) : null;
  const prev = yms[yms.indexOf(ym) + 1];
  const next = open
    ? (r.next && !r.next.allowed ? <span className="text-[12px] text-muted">Waiting for {r.next.waitingFor}</span> : <Button kind="p" icon={r.step === 4 ? 'banknote' : 'check'} onClick={() => payStep(ym, r.step)}>{PAY_STEPS[r.step][0]}</Button>)
    : ym === yms[0] ? <Button kind="p" icon="plus" onClick={() => openModal(<StartPayrollModal month={db.payNextMonth || nextMonth(ym)} />)}>Start {fmtMY(db.payNextMonth || nextMonth(ym))} payroll</Button> : null;
  const adds = r.adds.map(a => [a.name, a.type, a.type.startsWith('Loss') ? `${a.amt} day${a.amt === 1 ? '' : 's'}` : inr(a.amt), a.note, r.bonusLocked && ['Sales incentive', 'Performance bonus', 'Spot bonus', 'Arrears'].includes(a.type) ? null : () => payDel(ym, a.id)]);
  const hist = (db.payHistory || []).filter(x => x.step >= 5);
  const J = r.journal || [], dr = J.reduce((a, x) => a + x[1], 0), cr = J.reduce((a, x) => a + x[2], 0);
  const k = (s, kind) => s.ded.filter(d => d[2] === kind).reduce((a, d) => a + d[1], 0);

  return (
    <>
      <PageHead title={`Payroll · ${fmtMY(ym)}`} sub={`${t.n} employees · ${open ? 'pay date ' + fmtD(addDays(nextMonth(ym) + '-01', -1)) : 'paid on ' + fmtD(r.paidOn)} · figures calculated by the server${r.frozen ? ' and frozen at HR review' : ''}`}>
        <Seg uiKey="pay-ym" options={yms.slice(0, 4).map(y => [fmtMY(y), y])} value={ym} onChange={setYm} />
        {editable ? <Button icon="plus" onClick={() => openModal(<PayAddModal ym={ym} bonusLocked={r.bonusLocked} />)}>{r.bonusLocked ? 'Add LOP or TDS' : 'Add incentive, bonus, LOP or TDS'}</Button> : null}
        {next}
      </PageHead>
      <Steps r={r} />
      {r.notes && r.notes.length ? <div className="panel p-3.5 mb-3 text-[12px] flex gap-3"><Icon name="triangle-alert" className="w-4 h-4 x-warn shrink-0 mt-0.5" /><div><b className="font-semibold">Before paying, check:</b><ul className="list-disc pl-4 mt-1 text-muted">{r.notes.map(n => <li key={n}>{n}</li>)}</ul></div></div> : null}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mb-3">
        {[['Gross pay', t.g], ['PF and ESI (employee)', (t.pf || 0) + (t.esi || 0)], ['Professional tax', t.pt], ['TDS (entered)', t.tds], ['LOP and loan EMIs', t.other], ['Net pay', t.net]].map(([a, b], i) => (
          <div key={a} className={`rounded-[12px] p-4 ${i === 5 ? 'btn-p !h-auto !block' : 'panel'}`}><div className={`text-[11.5px] font-semibold ${i === 5 ? 'opacity-80' : 'text-muted'}`}>{a}</div><div className="font-display text-[15px] font-semibold num mt-1">{inr(b)}</div></div>
        ))}
      </div>
      <div className="grid xl:grid-cols-[1fr_330px] gap-3 items-start">
        <div className="flex flex-col gap-3 min-w-0">
          <Card title="Employee pay" sub="Click a row to preview the payslip" flush action={<div className="flex items-center gap-2"><Seg uiKey="pay-cols" options={['Summary', 'Breakdown']} value={cols} onChange={setCols} /></div>}>
            {!people.length ? <EmptyRow>Nobody can be paid this month: nobody has salary information yet.</EmptyRow> : cols === 'Summary' ? (
              <Table cols={['Employee', 'Paid days', { t: 'Gross', r: 1 }, { t: 'PF', r: 1 }, { t: 'ESI', r: 1 }, { t: 'PT', r: 1 }, { t: 'TDS', r: 1 }, { t: 'LOP', r: 1 }, { t: 'Net pay', r: 1 }, '']}>
                {people.map(s => (
                  <tr key={s.empId} className={`hover:bg-ink/[.02] cursor-pointer ${s.name === pick ? 'bg-acc/[.05]' : ''}`} onClick={() => setEmp(s.name)}>
                    <Td><div className="flex items-center gap-2.5 whitespace-nowrap"><Avatar name={s.name} className="w-7 h-7 text-[10px]" /><div><div className="font-semibold">{s.name}</div><div className="text-[11px] text-muted font-mono">{s.empId}</div></div></div></Td>
                    <Td className="num whitespace-nowrap">{s.onHold ? <><Pill tone="warn">On hold</Pill> </> : null}{s.days}{s.lopDays ? <> <span className="x-warn text-[11px] font-semibold">{s.lopDays} LOP</span></> : null}</Td>
                    <Td className="text-right num">{inr(s.gross)}</Td>
                    <Td className="text-right num text-muted">{inr(k(s, 'pf'))}</Td>
                    <Td className="text-right num text-muted">{k(s, 'esi') ? inr(k(s, 'esi')) : '—'}</Td>
                    <Td className="text-right num text-muted">{inr(k(s, 'pt'))}</Td>
                    <Td className="text-right num text-muted">{k(s, 'tds') ? inr(k(s, 'tds')) : '—'}</Td>
                    <Td className="text-right num text-muted">{k(s, 'lop') ? inr(k(s, 'lop')) : '—'}</Td>
                    <Td className="text-right num font-semibold">{inr(s.net)}</Td>
                    <Td><span className="inline-flex gap-1" onClick={ev => ev.stopPropagation()}><IconButton icon="download" label="Download payslip" onClick={() => slip(s.empId, ym)} />{s.onHold
                      ? <IconButton icon="circle-play" label={`Release ${s.name}'s salary`} onClick={() => openModal(<RejectModal title={`Release ${s.name}'s salary`} submit="Release" onReject={reason => act(() => payrollApi.release(ym, s.empId, reason), { reload: ['payroll'] })} />)} />
                      : open ? <IconButton icon="circle-pause" label={`Hold ${s.name}'s salary`} onClick={() => openModal(<RejectModal title={`Hold ${s.name}'s salary`} submit="Hold salary" onReject={reason => act(() => payrollApi.hold(ym, s.empId, reason), { reload: ['payroll'] })} />)} /> : null}</span></Td>
                  </tr>))}
              </Table>
            ) : (
              <Table cols={['Employee', 'Department', { t: 'Basic', r: 1 }, { t: 'Allowances', r: 1 }, { t: 'Gross', r: 1 }, { t: 'Deductions', r: 1 }, { t: 'Net pay', r: 1 }]}>
                {people.map(s => { const basic = (s.earn.find(x => x[2] === 'basic') || [0, 0])[1]; return (
                  <tr key={s.empId} className={`hover:bg-ink/[.02] cursor-pointer ${s.name === pick ? 'bg-acc/[.05]' : ''}`} onClick={() => setEmp(s.name)}>
                    <Td><div className="flex items-center gap-2.5 whitespace-nowrap"><Avatar name={s.name} className="w-7 h-7 text-[10px]" /><div><div className="font-semibold">{s.name}</div><div className="text-[11px] text-muted"><span className="font-mono">{s.empId}</span> · {s.des}</div></div></div></Td>
                    <Td className="whitespace-nowrap">{s.dep}</Td>
                    <Td className="text-right num">{inr(basic)}</Td>
                    <Td className="text-right num" title="HRA, conveyance, special allowance, overtime, incentives and bonuses">{inr(s.gross - basic)}</Td>
                    <Td className="text-right num">{inr(s.gross)}</Td>
                    <Td className="text-right num text-muted">{inr(s.g - s.net)}</Td>
                    <Td className="text-right num font-semibold">{inr(s.net)}</Td>
                  </tr>); })}
              </Table>
            )}
          </Card>
          <TdsSuggestCard ym={ym} step={r.step} editable={editable} />
          <SalaryFilesCard ym={ym} step={r.step} admin={admin} />
          {r.excluded && r.excluded.length ? <Card title="Left out of this payroll" sub="No payslip is made for them until their salary information is added (Employees › CTC or salary revision)" flush>
            <Table cols={['Employee', 'Reason']}>{r.excluded.map(x => <tr key={x.employeeId}><Td><PersonCell name={x.name} /></Td><Td><span className="text-muted">{x.reason}</span></Td></tr>)}</Table>
          </Card> : null}
          <Card title="Incentives, bonuses, loss of pay and TDS" sub={editable ? 'Editable until HR review is complete' : 'Locked'} flush>
            {adds.length ? <Table cols={['Employee', 'Type', { t: 'Amount', r: 1 }, 'Note', '']}>
              {adds.map(([n, ty, a, note, del], i) => <tr key={i}><Td><PersonCell name={n} /></Td><Td>{ty}</Td><Td className="text-right num font-semibold">{a}</Td><Td><span className="text-muted">{note || ''}</span></Td><Td>{editable ? <IconButton icon="trash-2" label="Remove" onClick={del} /> : null}</Td></tr>)}
            </Table> : <EmptyRow>Nothing added for this month.</EmptyRow>}
          </Card>
          <Card title="Payroll history" flush>
            {hist.length ? <Table cols={['Month', { t: 'Employees' }, { t: 'Gross', r: 1 }, { t: 'Net paid', r: 1 }, 'Paid on']}>
              {hist.map(x => <tr key={x.month}><Td><span className="font-semibold">{fmtMY(x.month)}</span></Td><Td className="num text-center">{x.totals.employees}</Td><Td className="text-right num">{inr(x.totals.gross)}</Td><Td className="text-right num font-semibold">{inr(x.totals.net)}</Td><Td className="num text-muted whitespace-nowrap">{fmtD(x.paidOn)}</Td></tr>)}
            </Table> : <EmptyRow>No completed payroll yet.</EmptyRow>}
          </Card>
        </div>
        <Card title="Payslip preview" sub={fmtMY(ym) + (r.frozen ? '' : ' · draft')}>
          {ps && ps.empId ? <>
            <div className="flex items-center gap-3 pb-3 border-b border-line"><Avatar name={pick} className="w-10 h-10 text-xs" /><div><div className="font-semibold text-[13px]">{pick}</div><div className="text-[11.5px] text-muted">{ps.des} · {ps.empId}</div></div></div>
            <div className="mt-3"><SecLabel>Earnings</SecLabel></div><div className="text-[12.5px]">{ps.earn.map(([a, b]) => <Line key={a} a={a} b={inr(b)} />)}<Line a="Total earnings" b={inr(ps.g)} bold /></div>
            <div className="mt-3"><SecLabel>Deductions</SecLabel></div><div className="text-[12.5px]">{ps.ded.length ? ps.ded.map(([a, b]) => <Line key={a} a={a} b={inr(b)} />) : <Line a="None" b="" />}<Line a="Total deductions" b={inr(ps.g - ps.net)} bold /></div>
            <div className="mt-3 rounded-[12px] bg-acc/10 p-3 flex justify-between items-center"><span className="text-[12.5px] font-semibold">Net pay</span><span className="font-display text-[17px] font-semibold text-acc num">{inr(ps.net)}</span></div>
            {ps.notes.length ? <ul className="mt-2 text-[11px] text-muted list-disc pl-4">{ps.notes.map(n => <li key={n}>{n}</li>)}</ul> : null}
            <button type="button" className="btn btn-s w-full justify-center mt-3" onClick={() => slip(ps.empId, ym)}><Icon name="file-down" />Download payslip</button>
            <Link to={`/hr-payslip/${ps.empId}/${ym}`} className="btn btn-g w-full justify-center mt-1.5"><Icon name="file-text" />Open full payslip</Link>
            <p className="text-[11px] text-muted mt-2">{open ? 'Employees see this payslip once salaries are marked paid.' : 'Released to the employee under My workspace.'}</p>
          </> : <div className="text-[12.5px] text-muted">Nobody in this payroll yet.</div>}
        </Card>
      </div>
      <div className="grid xl:grid-cols-3 gap-3 mt-3 items-start">
        {loans}
        <Card title={`Finance journal · ${fmtMY(ym)}`} sub="For reconciliation with accounts (Tally)" flush>
          <Table cols={['Account', { t: 'Debit', r: 1 }, { t: 'Credit', r: 1 }]}>
            {J.map(([a, d, c]) => <tr key={a}><Td>{a}</Td><Td className="text-right num">{d ? inr(d) : ''}</Td><Td className="text-right num">{c ? inr(c) : ''}</Td></tr>)}
            <tr><Td><b className="font-semibold">Total</b></Td><Td className="text-right num"><b className="font-semibold">{inr(dr)}</b></Td><Td className="text-right num"><b className="font-semibold">{inr(cr)}</b></Td></tr>
          </Table>
          <div className="px-4 py-3 border-t border-line flex flex-wrap items-center gap-2 text-[12px]">
            {dr === cr ? <Pill tone="good" icon="circle-check">Balanced with payroll</Pill> : <Pill tone="bad">Difference {inr(dr - cr)}</Pill>}
            <span className="flex-1" />
            <Button kind="s !h-7" icon="download" onClick={() => payJournal(ym)}>Journal</Button>
            <Button kind="s !h-7" icon="download" onClick={() => payRegister(ym)}>Payroll register</Button>
          </div>
        </Card>
        <VarianceCard ym={ym} step={r.step} />
      </div>
    </>
  );
}
