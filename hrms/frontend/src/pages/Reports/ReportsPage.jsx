import { reload } from '../../store/sync.js';
import { useEffect, useState } from 'react';
import { useStore } from '../../store/store.js';
import { empByName, leaveLiability, probEnd, runTotals } from '../../utils/hr.js';
import { DEPTS, EMP_TYPES, GRADE_LIST, LOCS, MON, TODAY } from '../../data/constants.js';
import { daysBetween, fmtDY, fmtMY, inr, pad2 } from '../../utils/format.js';
import { openModal, useUiKey } from '../../utils/ui.js';
import { attFlags } from '../../utils/attendance.js';
import { tkActive } from '../../utils/helpdesk.js';
import { EX_TONE } from '../../utils/exit.js';
import { REC_STAGES, jobOf, lk } from '../../utils/recruit.js';
import { KPI_DEFS, REP_NAMES, TENURE, exportReport, tenureYears } from '../../utils/reports.js';
import { act as run } from '../../utils/act.js';
import { reportsApi, attendanceApi, payrollApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Tile from '../../components/common/Tile.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import { Progress, StatRow } from '../../components/common/misc.jsx';
import SchedModal from '../../components/modals/SchedModal.jsx';

// labelled bars, like barList() in the original. rows: [label, value, note]
function BarList({ rows, max, cls = 'bg-acc' }) {
  return <div className="flex flex-col gap-3">{rows.map(([a, v, note]) => <div key={a}><div className="flex justify-between text-[12.5px] mb-1"><span className="font-semibold">{a}</span><span className="num text-muted">{note ?? v}</span></div><Progress pct={v / Math.max(1, max) * 100} className={cls} /></div>)}</div>;
}
const X = ({ k }) => <IconButton icon="download" label="Export CSV" onClick={() => exportReport(k)} />;
const mx = rows => Math.max(1, ...rows.map(r => r[1]));

// HR-052: overtime for one month from the server (GET /api/attendance/overtime/report): paid hours and their cost by the
// payroll rule (from the payslips once the month is frozen), comp-off kept apart (not paid), pending claims
function OvertimeCard({ dep }) {
  const [month, setMonth] = useState(TODAY.slice(0, 7)), [r, setR] = useState(null), [err, setErr] = useState('');
  useEffect(() => { setR(null); setErr(''); attendanceApi.overtimeReport(month).then(setR).catch(e => setErr(errorText(e))); }, [month]);
  const items = r ? r.items.filter(x => dep === 'All' || x.department === dep) : [];
  const t = k => items.reduce((a, x) => a + (x[k] || 0), 0);
  const deps = [...new Set(items.map(x => x.department || '—'))].map(d => [d, items.filter(x => (x.department || '—') === d).reduce((a, x) => a + x.paidHours, 0)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  const from = r && r.payroll.frozen ? 'from the payslips' : 'estimate by the payroll rule';
  return (
    <Card title="Overtime" sub={fmtMY(month + '-01')} action={<div className="flex items-center gap-1"><input type="month" aria-label="Overtime month" className="field !h-7 !w-[130px] text-[12px]" value={month} max={TODAY.slice(0, 7)} onChange={e => e.target.value && setMonth(e.target.value)} /><IconButton icon="download" label="Export CSV" onClick={() => exportReport('overtime', month)} /></div>}>
      {err ? <div className="text-[12.5px] x-bad">{err}</div> : !r ? <div className="text-[12.5px] text-muted">Loading…</div> : <div data-ot-report>
        <div className="font-display text-[21px] font-semibold num">{`${t('paidHours')} h`}</div>
        <div className="text-[11.5px] text-muted">{`paid overtime · ${inr(t('amount'))} ${from}`}</div>
        <div className="text-[11.5px] text-muted mt-1">{`Comp-off: ${t('compHours')} h (${t('compDays')} day${t('compDays') === 1 ? '' : 's'}, not paid) · Pending: ${t('pendingHours')} h in ${t('pending')} claim${t('pending') === 1 ? '' : 's'}`}</div>
        {deps.length ? <div className="mt-3"><BarList rows={deps} max={mx(deps)} cls="bg-warn" /></div> : null}
        {items.filter(x => x.paidHours).length ? <ul className="mt-3 divide-y divide-line text-[12px]">{items.filter(x => x.paidHours).slice(0, 8).map(x => <li key={x.employeeId} className="flex items-center gap-2 py-1.5" title={x.note || undefined}><span className="flex-1 truncate">{x.name}</span><span className="num text-muted">{x.paidHours} h</span><span className="num font-semibold w-20 text-right">{inr(x.amount)}</span></li>)}</ul> : <p className="text-[12px] text-muted mt-3">No paid overtime this month.</p>}
      </div>}
    </Card>
  );
}
// HR-061: loss of pay by employee for a month (GET /api/payroll/lop): approved LOP leave and unauthorised absences, as payroll
// counts them (from the payslips once the month is frozen; absences count once attendance is locked)
function LopCard({ dep }) {
  const [month, setMonth] = useState(TODAY.slice(0, 7)), [r, setR] = useState(null), [err, setErr] = useState('');
  useEffect(() => { setR(null); setErr(''); payrollApi.lop(month).then(setR).catch(e => setErr(errorText(e))); }, [month]);
  const items = r ? r.items.filter(x => dep === 'All' || x.department === dep) : [];
  const t = k => Math.round(items.reduce((a, x) => a + (x[k] || 0), 0) * 100) / 100;
  return (
    <Card title="Loss of pay by employee" sub={fmtMY(month + '-01')} action={<div className="flex items-center gap-1"><input type="month" aria-label="Loss of pay month" className="field !h-7 !w-[130px] text-[12px]" value={month} onChange={e => e.target.value && setMonth(e.target.value)} /><IconButton icon="download" label="Export CSV" onClick={() => exportReport('lop', month)} /></div>}>
      {err ? <div className="text-[12.5px] x-bad">{err}</div> : !r ? <div className="text-[12.5px] text-muted">Loading…</div> : <div data-lop-report>
        <div className="font-display text-[21px] font-semibold num">{`${t('lopDays')} days`}</div>
        <div className="text-[11.5px] text-muted">{`${items.length} employee${items.length === 1 ? '' : 's'} · ${inr(t('amount'))} ${r.payroll.frozen ? 'from the payslips' : 'estimate by the payroll engine'}`}</div>
        <div className="text-[11.5px] text-muted mt-1">{`Approved LOP leave ${t('lopLeaveDays')} · Unauthorised absence ${t('absenceDays')} · Entered by HR ${t('hrDays')}`}</div>
        {r.note ? <p className="text-[11.5px] text-amber-700 mt-1">{r.note}</p> : null}
        {items.length ? <ul className="mt-3 divide-y divide-line text-[12px]">{items.slice(0, 8).map(x => <li key={x.employeeId} className="flex items-center gap-2 py-1.5" data-lop-row={x.employeeId} title={[x.leaveRequests && `Leave: ${x.leaveRequests}`, x.absenceDates.length && `Absent: ${x.absenceDates.join(', ')}`].filter(Boolean).join(' · ') || undefined}><span className="flex-1 truncate">{x.name}</span><span className="num text-muted">{`${x.lopLeaveDays ?? '–'} + ${x.absenceDays}${x.hrDays ? ` + ${x.hrDays}` : ''}`}</span><span className="num font-semibold w-14 text-right">{`${x.lopDays} d`}</span><span className="num w-20 text-right">{inr(x.amount)}</span></li>)}</ul> : <p className="text-[12px] text-muted mt-3">No loss of pay this month.</p>}
      </div>}
    </Card>
  );
}
const stopSched = id => run(() => reportsApi.stopSchedule(id), { reload: ['reports'] });
const sendNow = id => run(() => reportsApi.runSchedule(id), { reload: ['reports'] });
const YEAR = TODAY.slice(0, 4);
const when = d => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
// days from the opening going live to the hire, for hired candidates
const fillDays = db => db.cands.filter(c => c.hiredOn && (jobOf(c.job) || {}).posted).map(c => daysBetween(jobOf(c.job).posted, c.hiredOn)).filter(n => n >= 0);
const avg = a => Math.round(a.reduce((x, y) => x + y, 0) / a.length);

// departments or offices: the masters order first, then any other value the employees carry
const namesOf = (db, key, fallback, emps, field) => { const m = (db.masters && db.masters[key] && db.masters[key].length) ? db.masters[key] : fallback; return [...new Set([...m, ...emps.map(e => e[field]).filter(Boolean)])].filter(x => emps.some(e => e[field] === x)); };

// first layer: standard workforce reports
function Standard({ db }) {
  const act = db.emp.filter(e => e.st !== 'Exited');
  const byDep = namesOf(db, 'departments', DEPTS, act, 'dep').map(d => [d, act.filter(e => e.dep === d).length]).filter(x => x[1]);
  const byLoc = namesOf(db, 'offices', LOCS, act, 'loc').map(l => [l, act.filter(e => e.loc === l).length]).filter(x => x[1]);
  const joiners = db.emp.filter(e => (e.j || '').endsWith(YEAR)).length, leavers = db.exits.filter(x => x.status === 'Completed' && x.lwd.startsWith(YEAR)).length;
  // HR-117: leave utilisation from the server (per-person balances), the same numbers as the CSV and the Leave page
  const [luRows, setLu] = useState(null);
  useEffect(() => { reportsApi.rows('leave').then(r => setLu(r.rows.slice(1).filter(x => typeof x[1] === 'number').map(x => [x[0], x[1], x[2]]))).catch(() => setLu([])); }, []);
  const lu = luRows || [];
  // HR-118: the funnel and turnover from the server (furthest stage reached; leavers ÷ average headcount), as the CSVs
  const [fnRows, setFn] = useState(null), [tvRows, setTv] = useState(null);
  useEffect(() => { reportsApi.rows('funnel').then(r => setFn(r.rows)).catch(() => setFn([])); reportsApi.rows('turnover').then(r => setTv(r.rows)).catch(() => setTv([])); }, []);
  const funnel = REC_STAGES.map((st, i) => [st, (fnRows || []).slice(1).reduce((a, r) => a + (Number(r[2 + i]) || 0), 0)]);
  const tvMonths = (tvRows || []).filter(r => /^\d{4}-\d{2}$/.test(String(r[0]))), tvYear = (tvRows || []).find(r => / total$/.test(String(r[0])));
  const runs = db.payruns.slice().sort((a, b) => a.ym.localeCompare(b.ym)).map(r => [r, runTotals(r)]);
  const pmax = Math.max(...runs.map(([, t]) => t.g));
  return (
    <>
      <StatRow items={[['Active employees', act.length, `${act.filter(e => e.st === 'Probation').length} on probation`], [`Joined in ${YEAR}`, joiners], [`Left in ${YEAR}`, leavers], [`Turnover in ${YEAR}`, tvYear && tvYear[8] !== '' ? tvYear[8] + '%' : '—', 'Leavers ÷ average headcount']]} />
      <div className="grid lg:grid-cols-3 gap-3">
        <Card title="Headcount by department" action={<X k="headcount" />}><BarList rows={byDep} max={Math.max(...byDep.map(d => d[1]))} /></Card>
        <Card title="Headcount by location" action={<X k="headcount" />}><BarList rows={byLoc} max={Math.max(...byLoc.map(d => d[1]))} cls="bg-good" /></Card>
        <Card title="Attendance trend" sub="Days present ÷ recorded working days" action={<X k="attendance" />}>
          {(db.attTrend || []).some(t => t.pct !== null) ? <div className="flex items-end justify-around gap-3 h-40 pt-4">{db.attTrend.map(t => <div key={t.month} className="flex-1 max-w-[48px] h-full flex flex-col justify-end items-center gap-1" title={`${t.days} recorded days`}><span className="text-[11px] font-semibold num">{t.pct === null ? '—' : `${t.pct}%`}</span><div className="w-full rounded-t-[6px] bg-acc" style={{ height: `${(t.pct || 0) * .75}%` }} /><span className="text-[11px] text-muted">{MON[+t.month.slice(5, 7) - 1]}</span></div>)}</div> : <div className="text-[12.5px] text-muted">No attendance recorded in the last six months.</div>}
          <p className="text-[11px] text-muted mt-2">{`From the attendance records; months without records show —. Late check-ins this month: ${db.attLog.filter(a => attFlags(a).late).length}; early departures: ${db.attLog.filter(a => attFlags(a).early).length}.`}</p>
        </Card>
      </div>
      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <Card title="Leave utilisation" sub={`Policy year ${YEAR}, all employees`} action={<X k="leave" />}><BarList rows={lu.map(([t, e, u]) => [t, u, `${u} of ${e} days · ${Math.round(u / Math.max(1, e) * 100)}%`])} max={Math.max(...lu.map(r => r[1]))} cls="bg-warn" /></Card>
        <Card title="Recruitment funnel" sub={`Candidates who reached each stage${fillDays(db).length ? ` · average time to fill ${avg(fillDays(db))} days` : ''}`} action={<X k="recruitment" />}><BarList rows={funnel} max={funnel[0][1]} cls="bg-vio" /></Card>
        <Card title="Payroll summary" sub="Last months, all employees" action={<X k="payroll" />}><BarList rows={runs.map(([r, t]) => [fmtMY(r.ym), t.g, `${lk(t.g)} gross · ${lk(t.net)} net${r.step < 5 ? ' · in progress' : ''}`])} max={pmax} cls="bg-info" /></Card>
      </div>
      <div className="mt-3">
        <Card title="Turnover" sub={`${YEAR}: leavers ÷ average headcount each month`} flush action={<X k="turnover" />}>
          {tvMonths.length ? <div data-turnover><Table cols={['Month', { t: 'Average headcount' }, { t: 'Leavers' }, { t: 'Voluntary' }, { t: 'Involuntary' }, { t: 'Turnover %' }]}>
            {[...tvMonths, ...(tvYear ? [tvYear] : [])].map(r => <tr key={r[0]} className={/ total$/.test(r[0]) ? 'font-semibold' : ''}><Td>{/ total$/.test(r[0]) ? r[0] : fmtMY(r[0] + '-01')}</Td><Td className="num text-center">{r[3]}</Td><Td className="num text-center">{r[4]}</Td><Td className="num text-center">{r[5]}</Td><Td className="num text-center">{r[6]}</Td><Td className="num text-center">{r[8] === '' ? '—' : r[8] + '%'}</Td></tr>)}
          </Table></div> : <EmptyRow>{tvRows ? 'No figures yet.' : 'Loading…'}</EmptyRow>}
        </Card>
      </div>
    </>
  );
}

// 5.10 layer: more reports by department, schedules and KPI definitions
function More({ db }) {
  const [dep, setDep] = useUiKey('rep-dep', 'All');
  const act = db.emp.filter(e => e.st !== 'Exited' && (dep === 'All' || e.dep === dep));
  const byGrade = GRADE_LIST.map(g => [g, act.filter(e => e.grade === g).length]).filter(r => r[1]);
  const byType = EMP_TYPES.map(t => [t, act.filter(e => e.type === t).length]).filter(r => r[1]);
  const ten = TENURE.map(([l, a, b]) => [l, act.filter(e => { const y = tenureYears(e); return y >= a && y < b; }).length]);
  const depOf = n => (empByName(n) || {}).dep;
  const liab = leaveLiability().filter(l => dep === 'All' || l.e.dep === dep);
  const srcs = [...new Set(db.cands.map(c => c.src))].map(s => [s, db.cands.filter(c => c.src === s).length, db.cands.filter(c => c.src === s && c.stage === 'Hired').length]);
  const ttf = fillDays(db);
  const ageB = [['0–1 days', 0, 1], ['2–3 days', 2, 3], ['4–7 days', 4, 7], ['8+ days', 8, 999]].map(([l, a, b]) => [l, db.tickets.filter(t => tkActive(t) && daysBetween(t.created, TODAY) >= a && daysBetween(t.created, TODAY) <= b).length]);
  const jl = MON.slice(0, +TODAY.slice(5, 7)).map((m, i) => { const j = db.emp.filter(e => e.j === `${m} ${YEAR}` && (dep === 'All' || e.dep === dep)).length, l = db.exits.filter(x => x.status === 'Completed' && x.lwd.startsWith(`${YEAR}-${pad2(i + 1)}`) && (dep === 'All' || x.dep === dep)).length; return [m, j, l]; }).filter(([, j, l]) => j || l);
  // review completion needs the Performance module (HR-037/038/039), which is not restored; probation completion only
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mt-6 mb-3"><h2 className="font-display text-[17px] font-semibold flex-1">More reports</h2><span className="text-[12px] text-muted">Department</span>
        <Seg uiKey="rep-dep" options={[['All', 'All'], ...namesOf(db, 'departments', DEPTS, db.emp.filter(e => e.st !== 'Exited'), 'dep').map(d => [d, d])]} value={dep} onChange={setDep} /></div>
      <div className="grid lg:grid-cols-3 gap-3">
        <Card title="Grade and employment type" action={<X k="grade" />}><BarList rows={byGrade} max={mx(byGrade)} /><div className="mt-4"><BarList rows={byType} max={mx(byType)} cls="bg-good" /></div></Card>
        <Card title="Tenure" sub={`Average ${(act.reduce((a, e) => a + tenureYears(e), 0) / Math.max(1, act.length)).toFixed(1)} years`} action={<X k="tenure" />}><BarList rows={ten} max={mx(ten)} cls="bg-vio" /></Card>
        <OvertimeCard dep={dep} />
        <LopCard dep={dep} />
      </div>
      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <Card title="Leave liability" action={<X k="liability" />}><div className="font-display text-[21px] font-semibold num">{inr(liab.reduce((a, l) => a + l.amt, 0))}</div><div className="text-[11.5px] text-muted">{`${liab.reduce((a, l) => a + l.bal, 0)} unused earned-leave days`}</div></Card>
        <Card title="Hiring sources and time to fill" action={<X k="sources" />}><BarList rows={srcs.map(([s, n, h]) => [s, n, `${n} candidates · ${h} hired`])} max={mx(srcs)} cls="bg-info" /><p className="text-[11.5px] text-muted mt-3">Average time to fill: <b className="text-ink">{ttf.length ? Math.round(ttf.reduce((a, b) => a + b, 0) / ttf.length) + ' days' : '—'}</b>{` (${ttf.length} hire${ttf.length === 1 ? '' : 's'})`}</p></Card>
        <Card title="Helpdesk ageing" sub="Open and in-progress requests by age" action={<X k="helpdesk" />}><BarList rows={ageB} max={mx(ageB)} cls="bg-bad" /></Card>
      </div>
      <div className="grid lg:grid-cols-2 gap-3 mt-3 items-start">
        <Card title={`Joiners and leavers · ${YEAR}`} flush action={<X k="joiners" />}>
          <Table cols={['Month', { t: 'Joined' }, { t: 'Left' }, { t: 'Net' }]}>{jl.map(([m, j, l]) => <tr key={m}><Td>{m}</Td><Td className="num text-center">{j}</Td><Td className="num text-center">{l}</Td><Td className="num text-center font-semibold">{(j - l > 0 ? '+' : '') + (j - l)}</Td></tr>)}</Table>
        </Card>
        <Card title="Probation and review completion" flush action={<X k="probation" />}>
          <Table cols={['Employee', 'Probation ends', 'Review']}>{act.filter(e => e.st === 'Probation').map(e => <tr key={e.id}><Td><PersonCell name={e.name} /></Td><Td className="whitespace-nowrap">{probEnd(e)}</Td><Td>{e.probEnd ? <Pill tone="warn">Extended</Pill> : <Pill tone="info">Due</Pill>}</Td></tr>)}</Table>
          {(() => { const k = (db.kpis || []).find(x => x.name === 'Review completion %'); return k && k.cycle
            ? <div className="px-4 py-3 border-t border-line" data-review-completion={k.value}><div className="flex justify-between text-[12.5px] mb-1"><span className="font-semibold">{`${k.cycle} reviews completed`}</span><span className="num text-muted">{`${k.completed} of ${k.total} (${k.value}%)`}</span></div><Progress pct={k.value} className="bg-good" /><div className="flex justify-end mt-2"><X k="reviews" /></div></div>
            : <div className="px-4 py-3 border-t border-line text-[11.5px] text-muted">No review cycle started yet.</div>; })()}
        </Card>
      </div>
      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-3 mt-3 items-start">
        <Card title="All reports (CSV from the server)" sub="Each file is built from the database when you download it">
          <div className="flex flex-wrap gap-1.5">{Object.entries(REP_NAMES).map(([k, n]) => <button key={k} type="button" className="btn btn-s !h-7" data-report={k} onClick={() => exportReport(k)}>{n}</button>)}</div>
        </Card>
        <Card title="KPI definitions" flush sub="One agreed meaning for each management number">
          <Table cols={['KPI', 'Now', 'How it is calculated', 'Owner', 'Refresh']}>{(db.kpis && db.kpis.length ? db.kpis.map(k => [k.name, k.value === null ? '—' : `${k.value}${k.unit === '%' ? '%' : ' ' + k.unit}`, k.definition, k.owner, k.frequency]) : KPI_DEFS.map(([a, b, c, d]) => [a, '…', b, c, d])).map(([a, v, b, c, d]) => <tr key={a}><Td className="font-semibold whitespace-nowrap">{a}</Td><Td className="num whitespace-nowrap">{v}</Td><Td><span className="text-muted">{b}</span></Td><Td className="whitespace-nowrap">{c}</Td><Td>{d}</Td></tr>)}</Table>
        </Card>
        <Card title="Scheduled reports" sub={db.reportEmailOn ? 'Sent as CSV by email' : 'Email is switched off on the server: nothing is sent until it is set up'} action={<Button icon="plus" onClick={() => openModal(<SchedModal />)}>Add</Button>}>
          {db.schedules.length ? <ul className="divide-y divide-line -my-1">{db.schedules.map(s => <li key={s.id} className="flex items-center gap-3 py-2"><Tile icon="calendar-clock" color="blue" /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold">{s.name}</div><div className="text-[11.5px] text-muted">{`${s.freq} · to ${s.to}`}</div><div className="text-[11.5px] text-muted">{`Next: ${when(s.nextRunAt)}${s.lastRunAt ? ` · last ${when(s.lastRunAt)}: ${s.lastResult}` : ''}`}</div></div><IconButton icon="send" label="Send now" onClick={() => sendNow(s.id)} /><IconButton icon="trash-2" label="Stop this schedule" onClick={() => stopSched(s.id)} /></li>)}</ul> : <div className="text-[12.5px] text-muted">No schedules.</div>}
        </Card>
      </div>
    </>
  );
}

export default function ReportsPage() {
  // KPIs, schedules and the trend are read fresh each time the page is opened
  useEffect(() => { reload('reports'); }, []);
  const { db } = useStore();
  return (
    <>
      <PageHead title="HR reports" sub="Standard workforce reports. Every report exports to CSV for Excel or Tally." />
      <Standard db={db} />
      <More db={db} />
    </>
  );
}
