import { Link } from 'react-router-dom';
import { useStore } from '../../store/store.js';
import { empByName, payEmps, payslipFor, runOf, runTotals, loanBal, nextMonth } from '../../utils/hr.js';
import { PAY_STEPS } from '../../data/constants.js';
import { addDays, fmtD, fmtMY, inr } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import { downloadPayslip } from '../../utils/payslip.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import { SecLabel } from '../../components/common/misc.jsx';
import { PayAddModal, LoanModal } from '../../components/modals/PayrollModals.jsx';
import { payStep, payNew, payDel, payLopDel, payBank, payJournal, payRegister, journalRows } from './payrollActions.js';

const slip = (name, ym) => { downloadPayslip(name, ym); toast('Payslip downloaded. Open it to print or save as PDF'); };

// Five-step workflow strip: done steps get a tick, the current one is highlighted.
function Steps({ r }) {
  return (
    <div className="panel p-4 mb-3"><ol className="grid grid-cols-2 md:grid-cols-5 gap-3">
      {PAY_STEPS.map(([todo, done], i) => { const st = i < r.step ? 1 : i === r.step ? 0 : -1; return (
        <li key={i} className="flex items-start gap-3">
          <span className={`w-8 h-8 shrink-0 rounded-full grid place-items-center text-[11.5px] font-bold ${st === 1 ? 'bg-good text-white' : st === 0 ? 'bg-acc text-accfg' : 'bg-ink/[.07] text-muted'}`}>{st === 1 ? <Icon name="check" className="w-4 h-4" /> : i + 1}</span>
          <div><div className={`text-[12.5px] font-semibold ${st === -1 ? 'text-muted' : ''}`}>{st === 1 ? done : todo}</div><div className="text-[11.5px] text-muted">{st === 1 ? (i === 4 && r.paidOn ? 'Paid ' + fmtD(r.paidOn) : 'Done') : st === 0 ? 'Next step' : 'Waiting'}</div></div>
        </li>); })}
    </ol></div>
  );
}

const Line = ({ a, b, bold }) => <div className={`flex justify-between py-1.5 ${bold ? 'font-semibold border-t border-line mt-1 pt-2' : ''}`}><span className={bold ? '' : 'text-muted'}>{a}</span><span className="num">{b}</span></div>;

export default function PayrollPage() {
  const { db, role } = useStore();
  const yms = db.payruns.map(r => r.ym).sort().reverse();
  const [ymPick, setYm] = useUiKey('pay-ym', yms[0]);
  const ym = yms.includes(ymPick) ? ymPick : yms[0];
  const [empPick, setEmp] = useUiKey('pay-emp', 'Priya Sharma');
  const [cols, setCols] = useUiKey('pay-cols', 'Summary');
  const r = runOf(ym), t = runTotals(r), open = r.step < 5, editable = open && r.step <= 2;
  const pick = empByName(empPick) && payEmps().some(e => e.name === empPick) ? empPick : 'Priya Sharma';
  const ps = payslipFor(pick, ym), pe = empByName(pick);
  const prev = yms[yms.indexOf(ym) + 1];

  const next = open
    ? (r.step === 3 && role !== 'admin' ? <span className="text-[12px] text-muted">Waiting for Finance (Admin) approval</span> : <Button kind="p" icon={r.step === 4 ? 'banknote' : 'check'} onClick={() => payStep(ym, r.step)}>{PAY_STEPS[r.step][0]}</Button>)
    : ym === yms[0] ? <Button kind="p" icon="plus" onClick={payNew}>Start {fmtMY(nextMonth(ym))} payroll</Button> : null;

  const adds = [...r.adds.map((a, i) => [a.name, a.type, inr(a.amt), a.note, () => payDel(ym, i)]), ...Object.entries(r.lop || {}).map(([n, d]) => [n, 'Loss of pay', `${d} day${d > 1 ? 's' : ''}`, '', () => payLopDel(ym, n)])];
  const hist = db.payruns.filter(x => x.step >= 5).sort((a, b) => b.ym.localeCompare(a.ym));
  const J = journalRows(ym), dr = J.reduce((a, x) => a + x[1], 0), cr = J.reduce((a, x) => a + x[2], 0);
  const vari = prev ? payEmps().map(e => { const a = payslipFor(e.name, prev).net, b = payslipFor(e.name, ym).net; return { e, a, b, pct: a ? (b - a) / a * 100 : 100 }; }).filter(x => Math.abs(x.pct) >= 5) : [];

  return (
    <>
      <PageHead title={`Payroll · ${fmtMY(ym)}`} sub={`${t.n} employees · ${open ? 'pay date ' + fmtD(addDays(nextMonth(ym) + '-01', -1)) : 'paid on ' + fmtD(r.paidOn)} · sales incentives come from CRM won deals`}>
        <Seg uiKey="pay-ym" options={yms.slice(0, 4).map(y => [fmtMY(y), y])} value={ym} onChange={setYm} />
        {editable ? <Button icon="plus" onClick={() => openModal(<PayAddModal ym={ym} />)}>Add incentive, bonus or LOP</Button> : null}
        {next}
      </PageHead>
      <Steps r={r} />
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mb-3">
        {[['Gross pay', t.g], ['PF (employee)', t.pf], ['Professional tax', t.pt], ['TDS', t.tds], ['LOP and loan EMIs', t.other], ['Net pay', t.net]].map(([a, b], i) => (
          <div key={a} className={`rounded-[12px] p-4 ${i === 5 ? 'btn-p !h-auto !block' : 'panel'}`}><div className={`text-[11.5px] font-semibold ${i === 5 ? 'opacity-80' : 'text-muted'}`}>{a}</div><div className="font-display text-[15px] font-semibold num mt-1">{inr(b)}</div></div>
        ))}
      </div>
      <div className="grid xl:grid-cols-[1fr_330px] gap-3 items-start">
        <div className="flex flex-col gap-3 min-w-0">
          <Card title="Employee pay" sub="Click a row to preview the payslip" flush action={<div className="flex items-center gap-2"><Seg uiKey="pay-cols" options={['Summary', 'Breakdown']} value={cols} onChange={setCols} /><Button icon="download" onClick={() => payBank(ym)}>Bank file</Button></div>}>
            {cols === 'Summary' ? (
              <Table cols={['Employee', 'Paid days', { t: 'Gross', r: 1 }, { t: 'PF', r: 1 }, { t: 'PT', r: 1 }, { t: 'TDS', r: 1 }, { t: 'LOP', r: 1 }, { t: 'Net pay', r: 1 }, '']}>
                {payEmps().map(e => {
                  const s = payslipFor(e.name, ym), dv = k => (s.ded.find(([x]) => x.startsWith(k)) || [0, 0])[1], oth = s.ded.filter(([x]) => x.startsWith('Loss')).reduce((a, [, v]) => a + v, 0);
                  return (
                    <tr key={e.id} className={`hover:bg-ink/[.02] cursor-pointer ${e.name === pick ? 'bg-acc/[.05]' : ''}`} onClick={() => setEmp(e.name)}>
                      <Td><div className="flex items-center gap-2.5 whitespace-nowrap"><Avatar name={e.name} className="w-7 h-7 text-[10px]" /><div><div className="font-semibold">{e.name}</div><div className="text-[11px] text-muted font-mono">{e.id}</div></div></div></Td>
                      <Td className="num whitespace-nowrap">{s.days}{s.days < 30 ? <> <span className="x-warn text-[11px] font-semibold">{30 - s.days} LOP</span></> : null}</Td>
                      <Td className="text-right num">{inr(s.g)}</Td>
                      <Td className="text-right num text-muted">{inr(dv('Provident'))}</Td>
                      <Td className="text-right num text-muted">{inr(dv('Professional'))}</Td>
                      <Td className="text-right num text-muted">{dv('Income') ? inr(dv('Income')) : '—'}</Td>
                      <Td className="text-right num text-muted">{oth ? inr(oth) : '—'}</Td>
                      <Td className="text-right num font-semibold">{inr(s.net)}</Td>
                      <Td><span onClick={ev => ev.stopPropagation()}><IconButton icon="download" label="Download payslip" onClick={() => slip(e.name, ym)} /></span></Td>
                    </tr>);
                })}
              </Table>
            ) : (
              <Table cols={['Employee', 'Department', { t: 'Basic', r: 1 }, { t: 'Allowances', r: 1 }, { t: 'Gross', r: 1 }, { t: 'Deductions', r: 1 }, { t: 'Net pay', r: 1 }]}>
                {payEmps().map(e => {
                  const s = payslipFor(e.name, ym), basic = s.earn[0][1], allow = s.g - basic;
                  return (
                    <tr key={e.id} className={`hover:bg-ink/[.02] cursor-pointer ${e.name === pick ? 'bg-acc/[.05]' : ''}`} onClick={() => setEmp(e.name)}>
                      <Td><div className="flex items-center gap-2.5 whitespace-nowrap"><Avatar name={e.name} className="w-7 h-7 text-[10px]" /><div><div className="font-semibold">{e.name}</div><div className="text-[11px] text-muted"><span className="font-mono">{e.id}</span> · {e.des}</div></div></div></Td>
                      <Td className="whitespace-nowrap">{e.dep}</Td>
                      <Td className="text-right num">{inr(basic)}</Td>
                      <Td className="text-right num" title="HRA, conveyance, special allowance, incentives, bonuses and overtime">{inr(allow)}</Td>
                      <Td className="text-right num">{inr(s.g)}</Td>
                      <Td className="text-right num text-muted">{inr(s.g - s.net)}</Td>
                      <Td className="text-right num font-semibold">{inr(s.net)}</Td>
                    </tr>);
                })}
              </Table>
            )}
          </Card>
          <Card title="Incentives, bonuses and loss of pay" sub={editable ? 'Editable until HR review is complete' : 'Locked'} flush>
            {adds.length ? <Table cols={['Employee', 'Type', { t: 'Amount', r: 1 }, 'Note', '']}>
              {adds.map(([n, ty, a, note, del], i) => <tr key={i}><Td><PersonCell name={n} /></Td><Td>{ty}</Td><Td className="text-right num font-semibold">{a}</Td><Td><span className="text-muted">{note || ''}</span></Td><Td>{editable ? <IconButton icon="trash-2" label="Remove" onClick={del} /> : null}</Td></tr>)}
            </Table> : <EmptyRow>Nothing added for this month.</EmptyRow>}
          </Card>
          <Card title="Payroll history" flush>
            {hist.length ? <Table cols={['Month', { t: 'Employees' }, { t: 'Gross', r: 1 }, { t: 'Net paid', r: 1 }, 'Paid on', '']}>
              {hist.map(x => { const tt = runTotals(x); return <tr key={x.ym}><Td><span className="font-semibold">{fmtMY(x.ym)}</span></Td><Td className="num text-center">{tt.n}</Td><Td className="text-right num">{inr(tt.g)}</Td><Td className="text-right num font-semibold">{inr(tt.net)}</Td><Td className="num text-muted whitespace-nowrap">{x.paidOn ? fmtD(x.paidOn) : '—'}</Td><Td><IconButton icon="file-spreadsheet" label="Download bank file" onClick={() => payBank(x.ym)} /></Td></tr>; })}
            </Table> : <EmptyRow>No completed payroll yet.</EmptyRow>}
          </Card>
        </div>
        <Card title="Payslip preview" sub={fmtMY(ym)}>
          <div className="flex items-center gap-3 pb-3 border-b border-line"><Avatar name={pick} className="w-10 h-10 text-xs" /><div><div className="font-semibold text-[13px]">{pick}</div><div className="text-[11.5px] text-muted">{pe.des} · {pe.id}</div></div></div>
          <div className="mt-3"><SecLabel>Earnings</SecLabel></div><div className="text-[12.5px]">{ps.earn.map(([a, b]) => <Line key={a} a={a} b={inr(b)} />)}<Line a="Gross" b={inr(ps.g)} bold /></div>
          <div className="mt-3"><SecLabel>Deductions</SecLabel></div><div className="text-[12.5px]">{ps.ded.map(([a, b]) => <Line key={a} a={a} b={inr(b)} />)}<Line a="Total deductions" b={inr(ps.g - ps.net)} bold /></div>
          <div className="mt-3 rounded-[12px] bg-acc/10 p-3 flex justify-between items-center"><span className="text-[12.5px] font-semibold">Net pay</span><span className="font-display text-[17px] font-semibold text-acc num">{inr(ps.net)}</span></div>
          <button type="button" className="btn btn-s w-full justify-center mt-3" onClick={() => slip(pick, ym)}><Icon name="file-down" />Download payslip</button>
          <Link to={`/hr-payslip/${pe.id}/${ym}`} className="btn btn-g w-full justify-center mt-1.5"><Icon name="file-text" />Open full payslip</Link>
          <p className="text-[11px] text-muted mt-2">{open ? 'Employees see this payslip once salaries are marked paid.' : 'Released to the employee under My workspace.'}</p>
        </Card>
      </div>
      <div className="grid xl:grid-cols-3 gap-3 mt-3 items-start">
        <Card title="Loans and advances" sub="EMIs are deducted in payroll automatically" flush action={<Button icon="plus" onClick={() => openModal(<LoanModal />)}>New</Button>}>
          {db.loans.length ? <Table cols={['Employee', 'Type', { t: 'Amount', r: 1 }, { t: 'EMI', r: 1 }, { t: 'Balance', r: 1 }]}>
            {db.loans.map(l => <tr key={l.id}><Td><PersonCell name={l.name} /></Td><Td>{l.type}<div className="text-[11px] text-muted">from {fmtMY(l.start)}</div></Td><Td className="text-right num">{inr(l.amt)}</Td><Td className="text-right num">{inr(l.emi)}</Td><Td className="text-right num font-semibold">{loanBal(l) ? inr(loanBal(l)) : <Pill tone="good">Closed</Pill>}</Td></tr>)}
          </Table> : <EmptyRow>No loans or advances.</EmptyRow>}
        </Card>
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
        <Card title="Variance check" sub={prev ? `Net pay ${fmtMY(ym)} against ${fmtMY(prev)}, flagged at 5%` : ''}>
          {prev ? (vari.length ? <ul className="divide-y divide-line -my-1">{vari.map(x => <li key={x.e.id} className="flex items-center gap-3 py-2"><PersonCell name={x.e.name} /><span className="flex-1 text-[11.5px] text-muted text-right num">{inr(x.a)} → {inr(x.b)}</span><Pill tone={Math.abs(x.pct) >= 15 ? 'bad' : 'warn'}>{(x.pct > 0 ? '+' : '') + x.pct.toFixed(1) + '%'}</Pill></li>)}</ul> : <div className="text-[12.5px] text-muted">No net pay moved by 5% or more.</div>) : <div className="text-[12.5px] text-muted">No earlier month to compare.</div>}
        </Card>
      </div>
    </>
  );
}
