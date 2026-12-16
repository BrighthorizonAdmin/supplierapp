// Buvvas CRM — Pipeline (port of the mockup's V['crm-pipeline']): opportunities by stage.
// Added on request: activity status colour on every card and a status box under each stage to filter it.
// Added on request: drag a card to another stage column to change its stage (same rules as the stage bar
// on the opportunity screen: needs crm:write, locked cards cannot move, Won asks for revenue and closing date).
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import AddLeadDrawer from '../ui/AddLeadDrawer';
import { Av, Btn, Head, I, useToast } from '../ui/kit';
import { AST, AST_KEYS, actState, ActDot } from '../ui/ActStatus';
import { useCrm } from '../store/CrmStore';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi, errMsg, isQuietError } from '../crmApi';
import { useCrmAccess } from '../crmAccess';
import { WonDlg } from './CrmOppPage';
import { STG, inr, lk } from '../store/leadModel';

const COL = { Prospect: '--c-crm', Exploration: '--c-svc', 'Serious Consideration': '--ch-note', Negotiation: '--ch-pink', Suspension: '--muted', Won: '--good' };
const ORDER = { late: 0, none: 1, planned: 2 }; // overdue first, then not planned, then planned

const CrmPipelinePage = () => {
  useCrmPage('Pipeline', 'h');
  const navigate = useNavigate();
  const { opps, putOpp, reloadOpps } = useCrm();
  const toast = useToast();
  const acc = useCrmAccess();
  const canWrite = acc.can('opps', 'write');
  const [add, setAdd] = useState(false);
  const [flt, setFlt] = useState({}); // stage -> status filter
  const [drag, setDrag] = useState(null); // id of the card being dragged
  const [over, setOver] = useState(''); // stage column under the pointer
  const [pend, setPend] = useState({}); // id -> stage, shown at once while the save runs
  const [won, setWon] = useState(null); // card dropped on Won, waiting for revenue and date
  const meName = useSelector((s) => s.auth.user?.name) || '';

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
    move(o, { stage: s }, `${o.name} moved to ${s}`);
  };
  return (
    <div className="fitroot">
      <Head icon="columns-3" t="Pipeline" sub="Qualified leads by stage. Cards you cannot open in full are marked with a lock." acts={<Btn t="Add lead" ic="plus" k="p" onClick={() => setAdd(true)} />} />
      <div className="fitbody" data-fs="">
        <div className="kan kanfit">
          {STG.slice(1).map((s) => {
            const all = opps.filter((o) => stageOf(o) === s).map((o) => ({ o, st: actState(o) }));
            const cnt = Object.fromEntries(AST_KEYS.map((k) => [k, all.filter((x) => x.st === k).length]));
            const f = flt[s];
            const pick = (k) => setFlt((x) => ({ ...x, [s]: x[s] === k ? '' : k }));
            const it = all.filter((x) => !f || x.st === f).sort((a, b) => ORDER[a.st] - ORDER[b.st]);
            return (
              <div key={s} style={{ '--ch': `var(${COL[s]})` }}>
                <div className="row" style={{ justifyContent: 'space-between', padding: '0 4px 6px' }}>
                  <b className="row" style={{ gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--ch)' }} />{s}</b>
                  <span className="sm muted num">{lk(all.reduce((a, x) => a + (x.o.expectedRevenue || 0), 0))}</span>
                </div>
                <div className="hstat" style={{ marginBottom: 8, padding: '7px 8px 6px' }}>
                  <span className="lb">Activity status{f ? ' · filtered' : ''}</span>
                  {/* one bar per stage: each colour is as long as its share of the leads */}
                  <div style={{ display: 'flex', gap: 2, height: 12, margin: '3px 0 5px', borderRadius: 6, overflow: 'hidden', background: 'color-mix(in srgb, var(--ink) 9%, transparent)' }}>
                    {AST_KEYS.filter((k) => cnt[k]).map((k) => (
                      <button type="button" key={k} tabIndex={-1} aria-hidden="true" title={`${AST[k].label}: ${cnt[k]} of ${all.length}. Click to show only these`} onClick={() => pick(k)}
                        style={{ flex: `${cnt[k]} 1 0`, minWidth: 8, height: '100%', padding: 0, border: 0, background: AST[k].color, opacity: f && f !== k ? 0.3 : 1, transition: 'flex-grow .2s, opacity .15s' }} />
                    ))}
                  </div>
                  <div className="row" style={{ gap: 4, justifyContent: 'space-between' }}>
                    {AST_KEYS.map((k) => (
                      <button type="button" key={k} aria-pressed={f === k} aria-label={`${AST[k].label}: ${cnt[k]}`} title={`${AST[k].label}: click to show only these`} onClick={() => pick(k)}
                        style={{ display: 'flex', alignItems: 'center', gap: 4, height: 20, padding: '0 7px', borderRadius: 6, fontSize: 11.5, fontWeight: 600,
                          color: cnt[k] ? AST[k].color : 'var(--muted)', background: f === k ? `color-mix(in srgb, ${AST[k].color} 16%, transparent)` : 'transparent' }}>
                        <span style={{ width: 7, height: 7, borderRadius: '50%', background: AST[k].color }} />{cnt[k]}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="col"
                  onDragOver={drag ? (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== s) setOver(s); } : undefined}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver((x) => (x === s ? '' : x)); }}
                  onDrop={drag ? (e) => { e.preventDefault(); onDrop(s); } : undefined}
                  style={over === s ? { boxShadow: 'inset 0 0 0 2px var(--ch)', background: 'color-mix(in srgb, var(--ch) 16%, transparent)' } : undefined}>
                  {it.length ? it.map(({ o, st }) => {
                    const canDrag = canWrite && !o.locked && !pend[o._id];
                    return (
                    <button type="button" key={o._id} className="kc" draggable={canDrag}
                      title={canDrag ? 'Drag to another stage, or click to open' : undefined}
                      onDragStart={canDrag ? (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', o._id); setDrag(o._id); } : undefined}
                      onDragEnd={() => { setDrag(null); setOver(''); }}
                      style={{ borderLeftColor: AST[st].color, cursor: canDrag ? 'grab' : 'pointer', opacity: drag === o._id || pend[o._id] ? 0.5 : 1 }}
                      onClick={() => navigate(`/crm/opps/${o._id}`)}>
                      <b>{o.name}</b>
                      <div className="sm muted" style={{ margin: '3px 0 8px' }}>{o.locked ? 'Details hidden' : (o.requirement || o.product || '—')}</div>
                      <div className="row"><span className="num b">{o.locked ? <I n="lock" /> : inr(o.expectedRevenue || 0)}</span><span className="sp" /><ActDot s={st} /><Av n={o.salesperson?.name || 'Unassigned'} /></div>
                    </button>
                    );
                  }) : <span className="sm muted" style={{ padding: 8 }}>{f ? `No ${AST[f].label.toLowerCase()} leads` : 'No leads'}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {won && <WonDlg rev={won.expectedRevenue || 0} onClose={() => setWon(null)}
        onSave={async (b) => { const o = won; setWon(null); await move(o, { stage: 'Won', expectedRevenue: b.revenue, wonDate: b.date }, 'Marked as Won. Revenue and closing date saved'); }} />}
      {add && <AddLeadDrawer meName={meName} onClose={() => setAdd(false)} onSaved={(x) => { setAdd(false); navigate(`/crm/opps/${x._id}`); }} />}
    </div>
  );
};

export default CrmPipelinePage;
