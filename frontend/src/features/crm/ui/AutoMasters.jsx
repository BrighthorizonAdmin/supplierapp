// Buvvas CRM — Masters → Lead Assignment (round robin on/off) and Targets (monthly sales target per salesperson).
import { useEffect, useMemo, useState } from 'react';
import { Person, Card, Note, Pill } from './kit';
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
    users.filter((u) => teams[u._id]).sort((a, b) => a.name.localeCompare(b.name)).forEach((u) => { (g[teams[u._id]] = g[teams[u._id]] || []).push(u); });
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

export const TargetsMaster = ({ users, teams, canWrite, toast }) => {
  const [month, setMonth] = useState(thisMonth());
  const [tg, setTg] = useState({});
  const [edit, setEdit] = useState({});
  useEffect(() => { setEdit({}); crmApi.targets(month).then((r) => setTg(r.targets || {})).catch(() => setTg({})); }, [month]);
  const save = async (u) => {
    const v = edit[u._id];
    if (v === undefined || String(v) === String(tg[u._id] || '')) return;
    try { const r = await crmApi.setTarget(month, u._id, v === '' ? '' : Number(v)); setTg(r.targets || {}); setEdit((x) => { const y = { ...x }; delete y[u._id]; return y; }); toast(`Target saved for ${u.name}`); } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); }
  };
  const list = users.slice().sort((a, b) => (teams[a._id] || 'zz').localeCompare(teams[b._id] || 'zz') || a.name.localeCompare(b.name));
  const total = Object.values(tg).reduce((a, b) => a + (Number(b) || 0), 0);
  return (
    <Card t="Sales targets" sub="Monthly sales target per salesperson. Team performance shows won value against this target."
      act={<input type="month" className="field" style={{ width: 160, height: 30 }} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />}>
      <div className="tw"><table className="tbl">
        <thead><tr><th>Salesperson</th><th>Sales Team</th><th className="r" style={{ width: 200 }}>Target (₹)</th></tr></thead>
        <tbody>{list.map((u) => (
          <tr key={u._id}>
            <td><Person n={u.name} /></td>
            <td>{teams[u._id] || <span className="muted">—</span>}</td>
            <td className="r">{canWrite
              ? <input className="field num" type="number" min="0" step="1000" style={{ width: 160, height: 28, textAlign: 'right' }} placeholder="No target" aria-label={`Target for ${u.name}`}
                  value={edit[u._id] ?? (tg[u._id] || '')} onChange={(e) => { const v = e.target.value; setEdit((x) => ({ ...x, [u._id]: v })); }}
                  onBlur={() => save(u)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
              : <span className="num">{tg[u._id] ? inr(tg[u._id]) : '—'}</span>}</td>
          </tr>
        ))}</tbody>
        <tfoot><tr><td colSpan={2}><b>Total</b></td><td className="r num"><b>{inr(total)}</b> <Pill t={`${Object.keys(tg).length} with a target`} /></td></tr></tfoot>
      </table></div>
    </Card>
  );
};
