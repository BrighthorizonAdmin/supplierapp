import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../../store/store.js';
import { empById, empByName, isHR, payEmps, payslipFor, runOf } from '../../utils/hr.js';
import { fmtD, fmtMY, inr } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';
import { COMPANY, canSeePayslip, downloadPayslip, paidRuns } from '../../utils/payslip.js';
import PageHead from '../../components/common/PageHead.jsx';
import Pill from '../../components/common/Pill.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button from '../../components/common/Button.jsx';
import Tile from '../../components/common/Tile.jsx';
import { SecLabel } from '../../components/common/misc.jsx';

// /hr-payslip with no month opens your latest released payslip
export function MyPayslip() {
  const { user } = useStore();
  const me = empByName(user.name), ym = paidRuns()[0];
  return me && ym ? <Navigate to={`/hr-payslip/${me.id}/${ym}`} replace /> : <PayslipMissing text="No payslips have been released yet." />;
}

function PayslipMissing({ text }) {
  return (
    <>
      <PageHead title="Payslip" sub="Payslips are generated from processed payroll." />
      <div className="panel p-10 text-center text-[12.5px] text-muted">{text}<div className="mt-3"><Link to="/hr-me" className="text-acc hover:underline">Back to My workspace</Link></div></div>
    </>
  );
}

const Row = ({ a, b, bold }) => <tr className={bold ? 'font-semibold' : ''}><td className={`py-2 ${bold ? '' : 'text-muted'}`}>{a}</td><td className="py-2 text-right num">{b}</td></tr>;

export default function PayslipPage() {
  const { db } = useStore();
  const { empId, ym } = useParams(), go = useNavigate();
  const e = empById(empId);
  if (!e || !runOf(ym) || !canSeePayslip(e.name, ym)) return <PayslipMissing text={isHR() ? 'There is no processed payroll for this employee and month.' : 'You can only open your own payslips, once salaries for the month are marked paid.'} />;
  const r = runOf(ym), s = payslipFor(e.name, ym), paid = r.step >= 5;
  const months = (isHR() ? db.payruns.map(x => x.ym).sort().reverse() : paidRuns());
  const people = isHR() ? payEmps() : [e];
  const dl = () => { downloadPayslip(e.name, ym); toast('Payslip downloaded. Open it to print or save as PDF'); };
  const kv = [['Employee', e.name], ['Employee ID', e.id], ['Designation', e.des], ['Department', e.dep], ['Location', e.loc], ['Date of joining', e.doj ? fmtD(e.doj) + ' ' + e.doj.slice(0, 4) : e.j], ['Bank', e.bank], ['PAN', e.pan], ['UAN', e.uan], ['Paid days', `${s.days} of 30`]];

  return (
    <>
      <div className="no-print">
        <PageHead title={`Payslip · ${fmtMY(ym)}`} sub={isHR() ? 'Generated from the processed payroll run' : 'Your salary statement for the month'}>
          {isHR() ? <Link to="/hr-payroll" className="btn btn-s"><Icon name="arrow-left" />Payroll</Link> : null}
          {people.length > 1 ? <select aria-label="Employee" className="field !h-9 !w-auto" value={e.id} onChange={ev => go(`/hr-payslip/${ev.target.value}/${ym}`)}>{people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : null}
          <select aria-label="Month" className="field !h-9 !w-auto" value={ym} onChange={ev => go(`/hr-payslip/${e.id}/${ev.target.value}`)}>{months.map(m => <option key={m} value={m}>{fmtMY(m)}</option>)}</select>
          <Button icon="printer" onClick={() => window.print()}>Print</Button>
          <Button kind="p" icon="file-down" onClick={dl}>Download</Button>
        </PageHead>
      </div>
      <article id="payslip" className="panel p-6 max-w-3xl">
        <header className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-line">
          <div className="flex items-center gap-3"><Tile icon="building-2" color="blue" size="w-10 h-10" iconClass="w-5 h-5" /><div><div className="font-display text-[17px] font-semibold">{COMPANY.name}</div><div className="text-[11.5px] text-muted">{COMPANY.city} · GSTIN {COMPANY.gstin}</div></div></div>
          <div className="text-right"><div className="text-[11px] font-semibold uppercase tracking-[.06em] text-muted">Payslip for</div><div className="font-display text-[17px] font-semibold">{fmtMY(ym)}</div>
            <div className="mt-1">{paid ? <Pill tone="good" icon="circle-check">Paid {fmtD(r.paidOn)}</Pill> : <Pill tone="warn">Draft · not yet released</Pill>}</div></div>
        </header>
        <dl className="grid sm:grid-cols-2 gap-x-8 py-3 border-b border-line text-[12.5px]">
          {kv.map(([a, b]) => <div key={a} className="flex justify-between gap-4 py-1.5"><dt className="text-muted">{a}</dt><dd className="font-medium text-right">{b || '—'}</dd></div>)}
        </dl>
        <div className="grid sm:grid-cols-2 gap-x-8 pt-4">
          <section><SecLabel>Earnings</SecLabel><table className="w-full text-[12.5px]"><tbody className="divide-y divide-line">{s.earn.map(([a, b]) => <Row key={a} a={a} b={inr(b)} />)}<Row a="Gross earnings" b={inr(s.g)} bold /></tbody></table></section>
          <section className="mt-4 sm:mt-0"><SecLabel>Deductions</SecLabel><table className="w-full text-[12.5px]"><tbody className="divide-y divide-line">{s.ded.map(([a, b]) => <Row key={a} a={a} b={inr(b)} />)}<Row a="Total deductions" b={inr(s.g - s.net)} bold /></tbody></table></section>
        </div>
        <div className="mt-4 rounded-[12px] bg-acc/10 p-4 flex justify-between items-center"><span className="text-[13px] font-semibold">Net pay</span><span className="font-display text-[20px] font-semibold text-acc num">{inr(s.net)}</span></div>
        <p className="text-[11px] text-muted mt-3">Sample payslip from the Buvvas One mockup. Figures are illustrative. This is a computer-generated statement.</p>
      </article>
    </>
  );
}
