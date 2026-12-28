// Buvvas CRM — Masters → Lead Assignment (round robin on/off) and Targets (monthly sales target per salesperson).
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Person, Card, Note, Pill, Seg, Bar } from './kit';
import { useSelector } from 'react-redux';
import { useCrm } from '../store/CrmStore';
import { useCrmAccess } from '../crmAccess';
import { crmApi, errMsg, isQuietError } from '../crmApi';
import { inr } from '../store/leadModel';

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

export const LeadAssignmentMaster = ({ users, teams, canWrite, toast }) => {
  const [on, setOn] = useState(null);
  useEffect(() => { crmApi.assignment().then((r) => setOn(!!r.enabled)).catch(() => setOn(false)); }, []);
  const save = async (v) => {
    try { const r = await crmApi.setAssignment({ enabled: v }); setOn(!!r.enabled); toast(v ? 'Round robin switched on' : 'Round robin switched off'); } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); }
  };
  // who is in the rotation: salespeople with a Sales Team (Masters → Salesperson), grouped by team, in name order
  const byTeam = useMemo(() => {
    const g = {};
    users.filter((u) => teams[u._id] && u.crm !== false).sort((a, b) => a.name.localeCompare(b.name)).forEach((u) => { (g[teams[u._id]] = g[teams[u._id]] || []).push(u); });
    return g;
  }, [users, teams]);
  return (
    <Card t="Who gets a new lead" sub="A new lead without a salesperson goes to the next salesperson in turn (round robin). Leads with a Sales Team rotate inside that team; others rotate across everyone below.">
      <label className="row" style={{ gap: 10, cursor: canWrite ? 'pointer' : 'default' }}>
        <input type="checkbox" checked={!!on} disabled={on === null || !canWrite} onChange={(e) => save(e.target.checked)} />
        <span><b>Assign new leads automatically (round robin)</b><span className="sm muted" style={{ display: 'block' }}>Covers leads added by hand, Excel import and website enquiries. A salesperson picked by hand is always kept.</span></span>
      </label>
      <div className="mt" />
      {!Object.keys(byTeam).length
        ? <Note tone="warn" ic="users">Nobody is in the rotation yet. Give each salesperson a Sales Team in Masters → Salesperson.</Note>
        : (
          <div className="tw"><table className="tbl">
            <thead><tr><th>Sales Team</th><th>Rotation order</th></tr></thead>
            <tbody>{Object.entries(byTeam).map(([t, list]) => (
              <tr key={t}><td><b>{t}</b></td><td><span className="row wrap" style={{ gap: 8 }}>{list.map((u, i) => <span key={u._id} className="row" style={{ gap: 4 }}><span className="sm muted">{i + 1}.</span><Person n={u.name} /></span>)}</span></td></tr>
            ))}</tbody>
          </table></div>
        )}
      <p className="sm muted" style={{ marginTop: 10 }}>Skipping people on leave comes once HRMS is connected.</p>
    </Card>
  );
};

/* Masters → Targets. Two tabs:
 *  Monthly targets: pick a month and year, set each salesperson's target and see what they achieved that month.
 *  Salesperson performance: pick a person and a year, see every month up to today (target, achieved, deals, %).
 * Achieved = opportunities moved to Won in that month (the Sales Order amount before GST, else the Expected Revenue). */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mLabel = (k) => { const [y, m] = String(k).split('-'); return `${MONTHS[Number(m) - 1]} ${y}`; };
const pctTone = (p) => (p == null ? '' : p >= 100 ? 'good' : p >= 60 ? 'warn' : 'bad');
const Pct = ({ p }) => (p == null ? <span className="muted">No target</span> : <Pill t={`${p}%`} tone={pctTone(p)} />);
const Progress = ({ p }) => <Bar p={p == null ? 0 : p} tone={pctTone(p)} />;
const WinsList = ({ wins, onOpen }) => (wins && wins.length
  ? <div className="sm" style={{ display: 'grid', gap: 2 }}>{wins.map((w) => <a key={w._id} style={{ cursor: 'pointer', color: 'var(--acc)' }} onClick={() => onOpen(w._id)}><span className="mono">{w.oppCode}</span> · {w.name}{w.order ? ` · ${w.order}` : ''} · {inr(w.value)}</a>)}</div>
  : <span className="muted sm">No deals won</span>);

export const TargetsMaster = ({ users, teams, canWrite, toast }) => {
  const navigate = useNavigate();
  const { people } = useCrm();
  const acc = useCrmAccess();
  const myId = useSelector((s) => s.auth.user?._id || s.auth.user?.id) || '';
  const [tab, setTab] = useState('month');
  const openOpp = (id) => navigate(`/crm/opps/${id}`);
  // a salesperson (own records only) sees just their own performance: no monthly targets of others, no name dropdown
  if (acc.scope === 'own') {
    return (
      <Card t="My performance" sub="Your targets and what you achieved, month by month. Achieved = deals moved to Won in that month (Sales Order amount before GST, else the Expected Revenue).">
        <PersonPerformance users={users} people={people} teams={teams} openOpp={openOpp} self={String(myId)} />
      </Card>
    );
  }
  return (
    <Card t="Sales targets" sub="Targets are kept month by month. Achieved = deals moved to Won in that month (Sales Order amount before GST, else the Expected Revenue)."
      act={<Seg opts={[['Monthly targets', 'month'], ['Salesperson performance', 'person']]} value={tab} onChange={setTab} />}>
      {tab === 'month'
        ? <MonthTargets users={users} people={people} teams={teams} canWrite={canWrite} toast={toast} openOpp={openOpp} />
        : <PersonPerformance users={users} people={people} teams={teams} openOpp={openOpp} />}
    </Card>
  );
};

const MonthTargets = ({ users, people, teams, canWrite, toast, openOpp }) => {
  const [month, setMonth] = useState(thisMonth());
  const [rep, setRep] = useState(null);
  const [edit, setEdit] = useState({});
  const [open, setOpen] = useState('');
  const load = (m) => crmApi.targetReport(m).then(setRep).catch((e) => { setRep({ rows: [], total: {} }); if (!isQuietError(e)) toast(errMsg(e)); });
  useEffect(() => { setEdit({}); setOpen(''); setRep(null); load(month); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);
  const byId = Object.fromEntries(((rep && rep.rows) || []).map((r) => [r.user, r]));
  // salespeople (Masters → Salesperson) plus anyone who has a target or a win that month
  const list = [...people('salesperson', ...Object.keys(byId))]
    .sort((a, b) => (teams[a._id] || 'zz').localeCompare(teams[b._id] || 'zz') || a.name.localeCompare(b.name));
  const save = async (u) => {
    const v = edit[u._id];
    const cur = byId[u._id] ? byId[u._id].target : 0;
    if (v === undefined || String(v) === String(cur || '')) return;
    try { await crmApi.setTarget(month, u._id, v === '' ? '' : Number(v)); await load(month); setEdit((x) => { const y = { ...x }; delete y[u._id]; return y; }); toast(`Target for ${mLabel(month)} saved for ${u.name}`); }
    catch (e) { if (!isQuietError(e)) toast(errMsg(e)); }
  };
  const T = (rep && rep.total) || {};
  const future = month > thisMonth();
  return (
    <>
      <div className="row wrap" style={{ gap: 10, padding: '0 0 12px' }}>
        <label className="row sm" style={{ gap: 6 }}>Month and year <input type="month" className="field" style={{ width: 170, height: 30 }} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month and year" /></label>
        <button type="button" className="btn s xs" onClick={() => setMonth(thisMonth())}>This month</button>
        <span className="sp" />
        {rep && <span className="sm muted">{mLabel(month)}: target <b>{inr(T.target || 0)}</b> · achieved <b>{inr(T.achieved || 0)}</b> · {T.deals || 0} deal{T.deals === 1 ? '' : 's'} won {T.pct != null && <Pct p={T.pct} />}</span>}
      </div>
      {future && <div style={{ marginBottom: 10 }}><Note tone="info" ic="calendar">{mLabel(month)} has not started: you can set targets now; achieved fills in as deals are won.</Note></div>}
      <div className="tw"><table className="tbl">
        <thead><tr><th>Salesperson</th><th>Sales Team</th><th className="r" style={{ width: 180 }}>Target (₹)</th><th className="r">Achieved (₹)</th><th className="r">Deals won</th><th style={{ width: 200 }}>Progress</th><th /></tr></thead>
        <tbody>{!rep ? <tr><td colSpan={7} className="muted">Loading…</td></tr> : list.map((u) => {
          const r = byId[u._id] || { target: 0, achieved: 0, deals: 0, pct: null, wins: [] };
          return (
            <Fragment key={u._id}>
              <tr>
                <td><Person n={u.name} /></td>
                <td>{teams[u._id] || <span className="muted">—</span>}</td>
                <td className="r">{canWrite
                  ? <input className="field num" type="number" min="0" step="1000" style={{ width: 150, height: 28, textAlign: 'right' }} placeholder="No target" aria-label={`Target for ${u.name}`}
                      value={edit[u._id] ?? (r.target || '')} onChange={(e) => { const v = e.target.value; setEdit((x) => ({ ...x, [u._id]: v })); }}
                      onBlur={() => save(u)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                  : <span className="num">{r.target ? inr(r.target) : '—'}</span>}</td>
                <td className="r num"><b>{inr(r.achieved)}</b>{r.target > 0 && r.achieved < r.target && <div className="sm muted">{inr(r.target - r.achieved)} to go</div>}</td>
                <td className="r num">{r.deals}</td>
                <td><div className="row" style={{ gap: 8 }}><div style={{ flex: 1 }}><Progress p={r.pct} /></div><Pct p={r.pct} /></div></td>
                <td>{r.deals > 0 && <button type="button" className="btn g xs" onClick={() => setOpen(open === u._id ? '' : u._id)}>{open === u._id ? 'Hide deals' : 'Deals'}</button>}</td>
              </tr>
              {open === u._id && <tr><td /><td colSpan={6}><WinsList wins={r.wins} onOpen={openOpp} /></td></tr>}
            </Fragment>
          );
        })}</tbody>
        <tfoot><tr><td colSpan={2}><b>Total · {mLabel(month)}</b></td><td className="r num"><b>{inr(T.target || 0)}</b></td><td className="r num"><b>{inr(T.achieved || 0)}</b></td><td className="r num"><b>{T.deals || 0}</b></td><td colSpan={2}><Pct p={T.pct ?? null} /></td></tr></tfoot>
      </table></div>
    </>
  );
};

const PersonPerformance = ({ users, people, teams, openOpp, self }) => {
  const Y = new Date().getFullYear();
  const list = self ? [] : people('salesperson').slice().sort((a, b) => a.name.localeCompare(b.name));
  const [who, setWho] = useState(self || '');
  const [year, setYear] = useState(Y);
  const [rep, setRep] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState('');
  useEffect(() => { if (!who && list.length) setWho(list[0]._id); }, [list, who]);
  useEffect(() => {
    if (!who) return;
    setRep(null); setErr(''); setOpen('');
    crmApi.personYear(who, year).then(setRep).catch((e) => setErr(errMsg(e)));
  }, [who, year]);
  const u = users.find((x) => x._id === who);
  const T = (rep && rep.total) || {};
  const years = [Y, Y - 1, Y - 2, Y - 3];
  return (
    <>
      <div className="row wrap" style={{ gap: 10, padding: '0 0 12px' }}>
        {!self && <label className="row sm" style={{ gap: 6 }}>Salesperson
          <select className="field" style={{ width: 220, height: 30 }} value={who} onChange={(e) => setWho(e.target.value)} aria-label="Salesperson">
            {!list.length && <option value="">No salespeople</option>}{list.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
          </select></label>}
        <label className="row sm" style={{ gap: 6 }}>Year
          <select className="field" style={{ width: 110, height: 30 }} value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year">{years.map((y) => <option key={y} value={y}>{y}</option>)}</select></label>
        <span className="sp" />
        {u && <span className="sm muted">{teams[u._id] ? `Sales Team ${teams[u._id]}` : 'No sales team'}</span>}
      </div>
      {err && <Note tone="bad" ic="circle-alert">{err}</Note>}
      {!err && !rep && who && <div className="empty">Loading…</div>}
      {rep && <>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 10, marginBottom: 12 }}>
          {[[`Target ${year === Y ? 'up to date' : year}`, inr(T.target || 0)], [`Achieved ${year === Y ? 'up to date' : year}`, inr(T.achieved || 0)], ['Achievement', T.pct != null ? `${T.pct}%` : 'No target'],
            ['Deals won', String(T.deals || 0)], ['Months target met', `${T.monthsMet || 0} of ${T.monthsWithTarget || 0}`], ['Best month', T.best ? mLabel(T.best) : '—']].map(([l, v]) => (
            <div key={l} className="card" style={{ padding: '10px 12px' }}><div className="sm muted">{l}</div><div style={{ fontSize: 18, fontWeight: 600 }}>{v}</div></div>
          ))}
        </div>
        <div style={{ marginBottom: 12 }}><Progress p={T.pct} /></div>
        <div className="tw"><table className="tbl">
          <thead><tr><th>Month</th><th className="r">Target (₹)</th><th className="r">Achieved (₹)</th><th className="r">Deals won</th><th style={{ width: 180 }}>Progress</th><th className="r">Year to date: target</th><th className="r">Year to date: achieved</th><th /></tr></thead>
          <tbody>{rep.months.map((m) => (
            <Fragment key={m.month}>
              <tr>
                <td><b>{mLabel(m.month)}</b>{m.month === thisMonth() && <> <Pill t="This month" tone="info" /></>}</td>
                <td className="r num">{m.target ? inr(m.target) : <span className="muted">—</span>}</td>
                <td className="r num"><b>{inr(m.achieved)}</b></td>
                <td className="r num">{m.deals}</td>
                <td><div className="row" style={{ gap: 8 }}><div style={{ flex: 1 }}><Progress p={m.pct} /></div><Pct p={m.pct} /></div></td>
                <td className="r num">{inr(m.cumTarget)}</td>
                <td className="r num">{inr(m.cumAchieved)}</td>
                <td>{m.deals > 0 && <button type="button" className="btn g xs" onClick={() => setOpen(open === m.month ? '' : m.month)}>{open === m.month ? 'Hide deals' : 'Deals'}</button>}</td>
              </tr>
              {open === m.month && <tr><td /><td colSpan={7}><WinsList wins={m.wins} onOpen={openOpp} /></td></tr>}
            </Fragment>
          ))}</tbody>
          <tfoot><tr><td><b>{year === Y ? `${year} up to ${mLabel(rep.upTo)}` : `${year} total`}</b></td><td className="r num"><b>{inr(T.target || 0)}</b></td><td className="r num"><b>{inr(T.achieved || 0)}</b></td><td className="r num"><b>{T.deals || 0}</b></td><td colSpan={4}><Pct p={T.pct ?? null} /></td></tr></tfoot>
        </table></div>
      </>}
    </>
  );
};

/* Masters → Quotation Rules: the highest line discount a sales rep can give. Above it the quotation needs a manager's
 * approval before it can be sent or confirmed. Managers (all-records or team access) are not limited. */
export const QuoteRulesMaster = ({ canWrite, toast }) => {
  const [v, setV] = useState('');
  const [cur, setCur] = useState(null);
  useEffect(() => { crmApi.quoteRules().then((r) => { setCur(r.maxDisc); setV(String(r.maxDisc)); }).catch(() => {}); }, []);
  const save = async () => {
    const n = Number(v);
    if (v === '' || !Number.isFinite(n) || n < 0 || n > 100) { toast('Enter a percentage between 0 and 100'); return; }
    try { const r = await crmApi.setQuoteRules({ maxDisc: n }); setCur(r.maxDisc); setV(String(r.maxDisc)); toast(`Discount limit saved: ${r.maxDisc}%`); } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); }
  };
  return (
    <Card t="Quotation Rules" sub="Approval rules for quotations and Sales Orders.">
      <div className="row wrap" style={{ gap: 10, alignItems: 'center' }}>
        <label htmlFor="mst-maxdisc"><b>Maximum discount a sales rep can give</b></label>
        <input id="mst-maxdisc" className="field num" type="number" min="0" max="100" step="any" style={{ width: 100 }} value={v} disabled={!canWrite || cur === null} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <span>% per line</span>
        {canWrite && <button type="button" className="btn p" onClick={save}>Save</button>}
      </div>
      <div className="mt" />
      <Note tone="info" ic="lock">A line discount above this limit sends an approval request to the managers. Until a manager approves, the quotation cannot be emailed or confirmed as a Sales Order. Managers (all-records or team access) are not limited. 100 = no approval needed.</Note>
      <div className="mt" />
      <Note tone="info" ic="ban">Cancelling a confirmed Sales Order is for the super admin and CRM admin: anyone else&apos;s cancel becomes a request with a reason, and one of them approves or rejects it.</Note>
    </Card>
  );
};
