// Buvvas CRM — activity status (added on request, not in the mockup):
// green = a future activity is planned, orange = nothing planned, red = a planned activity's date has passed.
import { useState } from 'react';
import { I, Btn, fdate, iso, TODAY } from './kit';

export const AST = {
  planned: { label: 'Planned', color: '#28a745', ic: 'calendar' },
  none: { label: 'Not planned', color: '#e9a03b', ic: 'clock' },
  late: { label: 'Overdue', color: '#d23f3a', ic: 'alarm-clock' },
};
export const AST_KEYS = ['planned', 'none', 'late'];

// works for leads and opportunities (activities = open activities with a `due` date)
export const autoState = (x) => {
  const ds = (x.activities || []).filter((a) => !a.done && a.due).map((a) => iso(a.due)).sort();
  if (!ds.length) return 'none';
  return ds[0] < TODAY() ? 'late' : 'planned';
};
// a status picked by hand wins; otherwise automatic
export const actState = (x) => (x.actStatus && AST[x.actStatus] ? x.actStatus : autoState(x));
export const nextAct = (x) => [...(x.activities || [])].filter((a) => !a.done && a.due).sort((a, b) => new Date(a.due) - new Date(b.due))[0] || null;

/* Status card for the right column of the lead / opportunity screen */
export const ActStatusCard = ({ rec, onSchedule, onPick, canWrite, draft, draftAct, setDraftAct, types = [] }) => {
  const manual = rec.actStatus && AST[rec.actStatus] ? rec.actStatus : '';
  const s = manual || (draft ? (draftAct && draftAct.type ? (draftAct.due < TODAY() ? 'late' : 'planned') : 'none') : autoState(rec));
  const st = AST[s];
  const na = draft ? (draftAct && draftAct.type ? { type: draftAct.type, due: draftAct.due, summary: draftAct.summary } : null) : nextAct(rec);
  const [open, setOpen] = useState(false);
  return (
    <section className="card">
      <header><div><h3>Next activity</h3><p>Click a colour to set the status</p></div></header>
      <div className="bd">
        <div className="row" style={{ gap: 6, marginBottom: 10 }}>
          {AST_KEYS.map((k) => (
            <button type="button" key={k} disabled={!canWrite} onClick={() => onPick && onPick(manual === k ? '' : k)} title={manual === k ? 'Click again to go back to automatic' : `Set to ${AST[k].label}`}
              style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: 30, borderRadius: 8, fontSize: 12, fontWeight: 600, color: AST[k].color,
                background: s === k ? `color-mix(in srgb, ${AST[k].color} 18%, transparent)` : `color-mix(in srgb, ${AST[k].color} 6%, transparent)`,
                boxShadow: s === k ? `inset 0 0 0 1.5px ${AST[k].color}` : 'none', cursor: canWrite ? 'pointer' : 'default' }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: AST[k].color }} />{AST[k].label}
            </button>
          ))}
        </div>
        <div className="hstat" style={{ '--ch': st.color, borderTopColor: st.color }}>
          <span className="lb">Status</span>
          <div className="row" style={{ gap: 8, minHeight: 28 }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: st.color, flex: 'none' }} />
            <b style={{ color: st.color }}>{st.label}</b><span className="sm muted">{manual ? '· set by hand' : '· automatic'}</span>
            <span className="sp" />
            {na && <span className="sm muted" style={{ whiteSpace: 'nowrap' }}><b style={{ color: 'var(--ink)' }}>{na.type}</b> · {iso(na.due) === TODAY() ? 'Today' : fdate(iso(na.due))}</span>}
          </div>
          {na && na.summary && na.summary !== na.type && <div className="sm muted" style={{ marginTop: 2 }}>{na.summary}</div>}
        </div>
        {canWrite && !draft && <div className="row" style={{ marginTop: 10, justifyContent: 'flex-end' }}><Btn t={s === 'none' ? 'Plan an activity' : 'Schedule another'} ic="calendar-plus" k={s === 'planned' ? 's xs' : 'p xs'} onClick={onSchedule} /></div>}
        {canWrite && draft && (open || (draftAct && draftAct.type) ? (
          <div className="grid g2" style={{ gap: 8, marginTop: 10 }}>
            <label className="f"><span>Activity</span><select className="field" value={draftAct?.type || ''} onChange={(e) => setDraftAct({ ...draftAct, type: e.target.value })}><option value="">None</option>{types.map((t) => <option key={t}>{t}</option>)}</select></label>
            <label className="f"><span>Due date</span><input type="date" className="field" value={draftAct?.due || TODAY()} onChange={(e) => setDraftAct({ ...draftAct, due: e.target.value })} /></label>
            <label className="f" style={{ gridColumn: '1/-1' }}><span>Summary</span><input className="field" placeholder="e.g. First call" value={draftAct?.summary || ''} onChange={(e) => setDraftAct({ ...draftAct, summary: e.target.value })} /></label>
            <p className="sm muted" style={{ gridColumn: '1/-1', margin: 0 }}>Saved together with the lead when you click Save.</p>
          </div>
        ) : <div className="row" style={{ marginTop: 10, justifyContent: 'flex-end' }}><Btn t="Plan an activity" ic="calendar-plus" k="p xs" onClick={() => { setOpen(true); setDraftAct({ type: types.includes('Call') ? 'Call' : types[0] || 'Call', due: TODAY(), summary: '' }); }} /></div>)}
      </div>
    </section>
  );
};

/* Small status dot used on cards */
export const ActDot = ({ s }) => <span title={AST[s].label} style={{ display: 'inline-flex', color: AST[s].color }}><I n={AST[s].ic} /></span>;
