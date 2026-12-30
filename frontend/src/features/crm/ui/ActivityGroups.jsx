// Buvvas CRM — Leads → Group By → Activity: what was done (and what is planned), separated by nature (Call, Email, Online Demo …).
// With Group By → Salesperson also on: salesperson first, then the nature. The server decides whose activities come back.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { I, Pill, Person, Seg, fdt, fdate, iso } from './kit';
import { AICON } from './LeadParts';
import { crmApi, errMsg, isQuietError } from '../crmApi';

const STEP = 50; // rows shown per group before "Show more"
const ICON = { ...AICON, WhatsApp: 'message-circle', SMS: 'message-square', Note: 'sticky-note' };
const PERIOD = [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [0, 'All time']];
const groupBy = (list, key) => { const m = new Map(); list.forEach((x) => { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return [...m.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))); };

// leadIds / oppIds: the records that pass the filters of the Leads screen
export const ActivityGroups = ({ bySp, leadIds, oppIds, refresh, onOpen, toast }) => {
  const [rows, setRows] = useState(null);
  const [days, setDays] = useState(30);
  const [show, setShow] = useState('done');
  const [shut, setShut] = useState({}); const [more, setMore] = useState({});
  useEffect(() => {
    let on = true;
    crmApi.activityList(days).then((r) => on && setRows(r)).catch((e) => { if (!on) return; setRows((x) => x || []); if (!isQuietError(e)) toast(errMsg(e)); });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, refresh]);
  const all = useMemo(() => (rows || []).filter((r) => (r.rec.kind === 'lead' ? leadIds : oppIds).has(String(r.rec.id))), [rows, leadIds, oppIds]);
  const done = all.filter((r) => r.state === 'done'); const open = all.filter((r) => r.state !== 'done');
  const list = show === 'done' ? done : show === 'open' ? open : all;
  const flip = (k) => setShut((x) => ({ ...x, [k]: !x[k] }));
  const cols = bySp ? 4 : 5;

  const types = (items, pre) => groupBy(items, (x) => x.type).map(([t, it]) => {
    const k = `${pre}|${t}`; const lim = more[k] || STEP;
    return (
      <Fragment key={k}>
        <tr className="click" data-act-type={t} onClick={() => flip(k)}><td colSpan={cols} style={{ paddingLeft: bySp ? 34 : 14, fontWeight: 600 }}><span className="row" style={{ gap: 6 }}><I n={shut[k] ? 'chevron-right' : 'chevron-down'} /><I n={ICON[t] || 'calendar'} />{t}<span className="muted">({it.length})</span></span></td></tr>
        {!shut[k] && it.slice(0, lim).map((r) => (
          <tr key={r.id} className="click" onClick={() => onOpen(r.rec)}>
            <td style={{ paddingLeft: bySp ? 58 : 38, whiteSpace: 'nowrap' }}>{r.state === 'done' ? fdt(r.at) : fdate(iso(r.at))}</td>
            {!bySp && <td><Person n={r.who.name || '—'} /></td>}
            <td><b style={{ color: 'var(--ink)' }}>{r.rec.name}</b><div className="mono">{r.rec.code}{r.rec.kind === 'opp' ? ' · Opportunity' : ''}</div></td>
            <td style={{ maxWidth: 420 }}><div style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }} title={r.text}>{r.text || <span className="muted">—</span>}</div></td>
            <td><Pill t={{ done: 'Done', planned: 'Planned', late: 'Overdue' }[r.state]} tone={{ done: 'good', planned: 'info', late: 'bad' }[r.state]} /></td>
          </tr>
        ))}
        {!shut[k] && it.length > lim && <tr><td colSpan={cols} style={{ paddingLeft: bySp ? 58 : 38 }}><button type="button" className="btn s xs" onClick={() => setMore((x) => ({ ...x, [k]: lim + STEP * 4 }))}>Show more ({it.length - lim} left)</button></td></tr>}
      </Fragment>
    );
  });

  return (
    <>
      <div className="row wrap" style={{ gap: 10, padding: '0 14px 12px' }}>
        <Seg opts={[[`Done · ${done.length}`, 'done'], [`Planned · ${open.length}`, 'open'], [`All · ${all.length}`, 'all']]} value={show} onChange={setShow} />
        <select className="field" id="od-act-days" style={{ width: 150, height: 32 }} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period of done activities">{PERIOD.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <span className="sm muted">The period applies to done activities. Click a line to open the record.</span>
      </div>
      <div className="tw" data-fs=""><table className="tbl" id="od-actgroups">
        <thead><tr><th>Date</th>{!bySp && <th>Done by / assigned to</th>}<th>Lead / Opportunity</th><th>Details</th><th>Status</th></tr></thead>
        <tbody>
          {!list.length && <tr><td colSpan={cols}><div className="empty">{rows ? 'No activities found. Try a longer period or remove a filter.' : 'Loading…'}</div></td></tr>}
          {!bySp ? types(list, '') : groupBy(list, (x) => x.who.id).map(([id, it]) => { const nm = (it.find((x) => x.who.name) || it[0]).who.name || 'Unknown'; return [id, nm, it]; }).sort((a, b) => a[1].localeCompare(b[1])).map(([id, nm, it]) => (
            <Fragment key={id}>
              <tr className="click" data-act-person={nm} onClick={() => flip(id)}><td colSpan={cols} style={{ background: 'var(--fill)', fontWeight: 600 }}><span className="row" style={{ gap: 6 }}><I n={shut[id] ? 'chevron-right' : 'chevron-down'} /><Person n={nm} /><span className="muted">({it.length})</span></span></td></tr>
              {!shut[id] && types(it, id)}
            </Fragment>
          ))}
        </tbody>
      </table></div>
    </>
  );
};
export default ActivityGroups;
