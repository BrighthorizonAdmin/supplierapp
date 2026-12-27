// Buvvas CRM — Pipeline (port of the mockup's V['crm-pipeline']): opportunities by stage.
// Added on request: activity status colour on every card and a status box under each stage to filter it.
// Added on request: drag a card to another stage column to change its stage (same rules as the stage bar
// on the opportunity screen: needs crm:write, locked cards cannot move, Won asks for revenue and closing date).
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import AddLeadDrawer from '../ui/AddLeadDrawer';
import { Av, Btn, Head, I, useToast } from '../ui/kit';
import { AST, actState, ActDot } from '../ui/ActStatus';
import { useCrm } from '../store/CrmStore';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi, errMsg, isQuietError } from '../crmApi';
import { useCrmAccess } from '../crmAccess';
import { WonDlg, LostDrawer } from './CrmOppPage';
import { STG, inr, lk } from '../store/leadModel';

const COL = { Prospect: '--c-crm', Exploration: '--c-svc', 'Serious Consideration': '--ch-note', Negotiation: '--ch-pink', Suspension: '--muted', Won: '--good', Lost: '--bad' };
const STAGES = [...STG.slice(1), 'Lost'];
const ORDER = { late: 0, none: 1, planned: 2, na: 3 }; // overdue first, then not planned, then planned, then no salesperson
// status bar blocks: green planned, orange not planned, red overdue, white = pending / no salesperson assigned yet
const BK = ['planned', 'none', 'late', 'na'];
const BKS = {
  planned: { label: 'Planned', short: 'Planned', bg: AST.planned.color, fg: '#fff' },
  none: { label: 'Not planned', short: 'Not planned', bg: AST.none.color, fg: '#fff' },
  late: { label: 'Overdue', short: 'Overdue', bg: AST.late.color, fg: '#fff' },
  na: { label: 'Not assigned', short: 'Not assigned', bg: '#f4f4f5', fg: '#6b7280' },
};
const bucket = (o) => (!o.salesperson ? 'na' : actState(o));

const CrmPipelinePage = () => {
  useCrmPage('Pipeline', 'h');
  const navigate = useNavigate();
  const { opps: allOpps, putOpp, reloadOpps, M } = useCrm();
  const toast = useToast();
  const acc = useCrmAccess();
  const canWrite = acc.can('opps', 'write');
  const [add, setAdd] = useState(false);
  const [flt, setFlt] = useState({}); // stage -> status filter
  const [drag, setDrag] = useState(null); // id of the card being dragged
  const [over, setOver] = useState(''); // stage column under the pointer
  const [pend, setPend] = useState({}); // id -> stage, shown at once while the save runs
  const [won, setWon] = useState(null); // card dropped on Won, waiting for revenue and date
  const [lost, setLost] = useState(null); // card dropped on Lost, waiting for the reason
  const meName = useSelector((s) => s.auth.user?.name) || '';
  // super admin only: see one salesperson's pipeline (click a name; click again or All to see everyone)
  const isSA = [].concat(useSelector((s) => s.auth.user?.role) || []).includes('super-admin');
  const [sp, setSp] = useState('');
  const spOf = (o) => (o.salesperson && o.salesperson._id) || '';
  const spList = useMemo(() => {
    const m = new Map();
    allOpps.forEach((o) => { const k = spOf(o); const x = m.get(k) || { id: k, name: k ? o.salesperson.name || 'Unknown' : 'Unassigned', n: 0 }; x.n += 1; m.set(k, x); });
    return [...m.values()].sort((a, b) => (!a.id) - (!b.id) || a.name.localeCompare(b.name));
  }, [allOpps]);
  // month wise: by the month the opportunity was created (or its expected closing / won-lost date)
  const [mon, setMon] = useState(''); // 'YYYY-MM'
  const [mby, setMby] = useState('created');
  const monOf = (o) => { const d = o[mby === 'created' ? 'createdAt' : mby]; if (!d) return ''; const x = new Date(d); return Number.isNaN(x.getTime()) ? '' : `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; };
  const months = useMemo(() => [...new Set(allOpps.map(monOf).filter(Boolean))].sort().reverse(), [allOpps, mby]); // eslint-disable-line react-hooks/exhaustive-deps
  const monLabel = (m) => new Date(`${m}-01T00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  // the Salesperson / Month bar is for super admin only; others always see their whole pipeline
  const opps = !isSA ? allOpps : allOpps.filter((o) => (!sp || spOf(o) === (sp === '-' ? '' : sp)) && (!mon || monOf(o) === mon));

  const stageOf = (o) => pend[o._id] || o.stage;
  const move = async (o, body, msg) => {
    setPend((p) => ({ ...p, [o._id]: body.stage }));
    try { putOpp(await crmApi.updateOpp(o._id, body)); toast(msg); return true; }
    catch (e) { if (!isQuietError(e)) toast(errMsg(e)); reloadOpps(); return false; }
    finally { setPend((p) => { const n = { ...p }; delete n[o._id]; return n; }); }
  };
  const onDrop = (s) => {
    const o = opps.find((x) => x._id === drag);
    setDrag(null); setOver('');
    if (!o || stageOf(o) === s) return;
    if (s === 'Won') { setWon(o); return; }
    if (s === 'Lost') { setLost(o); return; }
    move(o, { stage: s }, `${o.name} moved to ${s}`);
  };
  return (
    <div className="fitroot">
      <Head icon="columns-3" t="Pipeline" sub={isSA && (sp || mon) ? `Pipeline${isSA && sp ? ` of ${(spList.find((x) => (x.id || '-') === sp) || {}).name || ''}` : ''}${mon ? ` · ${monLabel(mon)} (${mby === 'created' ? 'created' : mby === 'expectedClosing' ? 'expected closing' : 'won / lost'})` : ''}` : 'Qualified leads by stage. Drag a card to Lost to mark it lost (the reason is asked). Cards you cannot open in full are marked with a lock.'} acts={<Btn t="Add lead" ic="plus" k="p" onClick={() => setAdd(true)} />} />
      {isSA && <div className="row wrap" style={{ gap: 10, padding: '0 0 10px', alignItems: 'center' }}>
        {(
          <label className="row sm" style={{ gap: 6 }}><span className="muted">Salesperson</span>
            <select className="field" id="pl-sp" style={{ width: 220, height: 30 }} value={sp} onChange={(e) => setSp(e.target.value)}>
              <option value="">All salespeople ({allOpps.length})</option>
              {spList.map((x) => <option key={x.id || '-'} value={x.id || '-'}>{x.name} ({x.n})</option>)}
            </select>
          </label>
        )}
        <label className="row sm" style={{ gap: 6 }}><span className="muted">Month</span>
          <select className="field" id="pl-month" style={{ width: 160, height: 30 }} value={mon} onChange={(e) => setMon(e.target.value)}>
            <option value="">All months</option>
            {months.map((m) => <option key={m} value={m}>{monLabel(m)}</option>)}
          </select>
        </label>
        <label className="row sm" style={{ gap: 6 }}><span className="muted">by</span>
          <select className="field" id="pl-mby" style={{ width: 150, height: 30 }} value={mby} onChange={(e) => { setMby(e.target.value); setMon(''); }}>
            <option value="created">Created on</option><option value="expectedClosing">Expected closing</option><option value="wonLostDate">Won / Lost date</option>
          </select>
        </label>
        {(sp || mon) && <button type="button" className="btn s xs" onClick={() => { setSp(''); setMon(''); }}>Show everything</button>}
        <span className="sm muted">{opps.length} of {allOpps.length} opportunities · {lk(opps.reduce((x, o) => x + (o.expectedRevenue || 0), 0))}</span>
      </div>}
      <div className="row" style={{ gap: 12, padding: '0 0 8px', fontSize: 11.5, color: 'var(--muted)' }}>
        {BK.map((x) => <span key={x} className="row" style={{ gap: 4 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: BKS[x].bg, boxShadow: x === 'na' ? 'inset 0 0 0 1px var(--line)' : 'none' }} />{BKS[x].label}</span>)}
        <span>· click a colour in a stage to show only those</span>
      </div>
      <div className="fitbody" data-fs="">
        <div className="kan kanfit">
          {STAGES.map((s) => {
            const all = opps.filter((o) => stageOf(o) === s).map((o) => ({ o, st: bucket(o) }));
            const cnt = Object.fromEntries(BK.map((k) => [k, all.filter((x) => x.st === k).length]));
            const f = flt[s];
            const pick = (k) => setFlt((x) => ({ ...x, [s]: x[s] === k ? '' : k }));
            const it = all.filter((x) => !f || x.st === f).sort((a, b) => ORDER[a.st] - ORDER[b.st]);
            return (
              <div key={s} style={{ '--ch': `var(${COL[s]})` }}>
                <div className="row" style={{ justifyContent: 'space-between', padding: '0 4px 6px' }}>
                  <b className="row" style={{ gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--ch)' }} />{s}</b>
                  <span className="sm muted num">{lk(all.reduce((a, x) => a + (x.o.expectedRevenue || 0), 0))}</span>
                </div>
                {/* status bar: green planned, orange not planned, red overdue, white = no salesperson yet (legend at the top) */}
                <div role="group" aria-label={`${s}: activity status`} style={{ display: 'flex', height: 16, margin: '0 2px 8px', borderRadius: 4, overflow: 'hidden', boxShadow: 'inset 0 0 0 1px var(--line)', background: '#fff' }}>
                  {all.length ? BK.filter((k) => cnt[k]).map((k) => (
                    <button type="button" key={k} aria-pressed={f === k} aria-label={`${BKS[k].label}: ${cnt[k]}`} onClick={() => pick(k)} title={`${BKS[k].label}: ${cnt[k]} of ${all.length}. Click to show only these${f === k ? ' (click again for all)' : ''}`}
                      style={{ flex: `${cnt[k]} 1 0`, minWidth: 16, height: '100%', padding: 0, border: 0, background: BKS[k].bg, color: BKS[k].fg, fontSize: 10, fontWeight: 600, lineHeight: '16px',
                        opacity: f && f !== k ? 0.3 : 1, transition: 'flex-grow .2s, opacity .15s' }}>{cnt[k]}</button>
                  )) : null}
                </div>
                <div className="col"
                  onDragOver={drag ? (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== s) setOver(s); } : undefined}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver((x) => (x === s ? '' : x)); }}
                  onDrop={drag ? (e) => { e.preventDefault(); onDrop(s); } : undefined}
                  style={over === s ? { boxShadow: 'inset 0 0 0 2px var(--ch)', background: 'color-mix(in srgb, var(--ch) 16%, transparent)' } : undefined}>
                  {it.length ? it.map(({ o, st }) => {
                    const canDrag = canWrite && !o.locked && !pend[o._id] && s !== 'Lost'; // a lost card is restored from its own screen
                    return (
                    <button type="button" key={o._id} className="kc" draggable={canDrag}
                      title={canDrag ? 'Drag to another stage, or click to open' : undefined}
                      onDragStart={canDrag ? (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', o._id); setDrag(o._id); } : undefined}
                      onDragEnd={() => { setDrag(null); setOver(''); }}
                      style={{ borderLeftColor: st === 'na' ? '#c4c4c8' : AST[st].color, cursor: canDrag ? 'grab' : 'pointer', opacity: drag === o._id || pend[o._id] ? 0.5 : 1 }}
                      onClick={() => navigate(`/crm/opps/${o._id}`)}>
                      <b>{o.name}</b>
                      <div className="sm muted" style={{ margin: '3px 0 8px' }}>{o.locked ? 'Details hidden' : s === 'Lost' ? (o.lostReason || 'Lost') : (o.requirement || o.product || '—')}</div>
                      <div className="row"><span className="num b">{o.locked ? <I n="lock" /> : inr(o.expectedRevenue || 0)}</span><span className="sp" /><ActDot s={st} /><Av n={o.salesperson?.name || 'Unassigned'} /></div>
                    </button>
                    );
                  }) : <span className="sm muted" style={{ padding: 8 }}>{f ? `No ${BKS[f].label.toLowerCase()} leads` : 'No leads'}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {won && <WonDlg rev={won.expectedRevenue || 0} onClose={() => setWon(null)}
        onSave={async (b) => { const o = won; setWon(null); await move(o, { stage: 'Won', expectedRevenue: b.revenue, wonDate: b.date }, 'Marked as Won. Revenue and closing date saved'); }} />}
      {lost && <LostDrawer M={M} toast={toast} onClose={() => setLost(null)}
        onSave={async (b) => { const o = lost; setLost(null); setPend((p) => ({ ...p, [o._id]: 'Lost' })); try { putOpp(await crmApi.oppLost(o._id, b)); toast(`${o.name} marked as Lost`); } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); reloadOpps(); } finally { setPend((p) => { const n = { ...p }; delete n[o._id]; return n; }); } }} />}
      {add && <AddLeadDrawer meName={meName} onClose={() => setAdd(false)} onSaved={(x) => { setAdd(false); navigate(`/crm/opps/${x._id}`); }} />}
    </div>
  );
};

export default CrmPipelinePage;
