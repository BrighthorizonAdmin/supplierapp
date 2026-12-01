// Buvvas CRM — Pipeline (port of the mockup's V['crm-pipeline']): opportunities by stage.
// Added on request: activity status colour on every card and a status box under each stage to filter it.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import AddLeadDrawer from '../ui/AddLeadDrawer';
import { Av, Btn, Head, I } from '../ui/kit';
import { AST, AST_KEYS, actState, ActDot } from '../ui/ActStatus';
import { useCrm } from '../store/CrmStore';
import { useCrmPage } from '../layout/CrmLayout';
import { STG, inr, lk } from '../store/leadModel';

const COL = { Prospect: '--c-crm', Exploration: '--c-svc', 'Serious Consideration': '--ch-note', Negotiation: '--ch-pink', Suspension: '--muted', Won: '--good' };
const ORDER = { late: 0, none: 1, planned: 2 }; // overdue first, then not planned, then planned

const CrmPipelinePage = () => {
  useCrmPage('Pipeline', 'h');
  const navigate = useNavigate();
  const { opps } = useCrm();
  const [add, setAdd] = useState(false);
  const [flt, setFlt] = useState({}); // stage -> status filter
  const meName = useSelector((s) => s.auth.user?.name) || '';
  return (
    <div className="fitroot">
      <Head icon="columns-3" t="Pipeline" sub="Qualified leads by stage. Cards you cannot open in full are marked with a lock." acts={<Btn t="Add lead" ic="plus" k="p" onClick={() => setAdd(true)} />} />
      <div className="fitbody" data-fs="">
        <div className="kan">
          {STG.slice(1).map((s) => {
            const all = opps.filter((o) => o.stage === s).map((o) => ({ o, st: actState(o) }));
            const cnt = Object.fromEntries(AST_KEYS.map((k) => [k, all.filter((x) => x.st === k).length]));
            const f = flt[s];
            const it = all.filter((x) => !f || x.st === f).sort((a, b) => ORDER[a.st] - ORDER[b.st]);
            return (
              <div key={s} style={{ '--ch': `var(${COL[s]})` }}>
                <div className="row" style={{ justifyContent: 'space-between', padding: '0 4px 6px' }}>
                  <b className="row" style={{ gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--ch)' }} />{s}</b>
                  <span className="sm muted num">{lk(all.reduce((a, x) => a + (x.o.expectedRevenue || 0), 0))}</span>
                </div>
                <div className="hstat" style={{ marginBottom: 8, padding: '7px 8px 6px' }}>
                  <span className="lb">Activity status{f ? ' · filtered' : ''}</span>
                  <div className="row" style={{ gap: 4 }}>
                    {AST_KEYS.map((k) => (
                      <button type="button" key={k} title={`${AST[k].label}: click to show only these`} onClick={() => setFlt((x) => ({ ...x, [s]: x[s] === k ? '' : k }))}
                        style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, height: 24, borderRadius: 6, fontSize: 11.5, fontWeight: 600,
                          color: AST[k].color, background: f === k ? `color-mix(in srgb, ${AST[k].color} 20%, transparent)` : `color-mix(in srgb, ${AST[k].color} 8%, transparent)`,
                          boxShadow: f === k ? `inset 0 0 0 1.5px ${AST[k].color}` : 'none' }}>
                        <span style={{ width: 7, height: 7, borderRadius: '50%', background: AST[k].color }} />{cnt[k]}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="col">
                  {it.length ? it.map(({ o, st }) => (
                    <button type="button" key={o._id} className="kc" style={{ borderLeftColor: AST[st].color }} onClick={() => navigate(`/crm/opps/${o._id}`)}>
                      <b>{o.name}</b>
                      <div className="sm muted" style={{ margin: '3px 0 8px' }}>{o.locked ? 'Details hidden' : (o.requirement || o.product || '—')}</div>
                      <div className="row"><span className="num b">{o.locked ? <I n="lock" /> : inr(o.expectedRevenue || 0)}</span><span className="sp" /><ActDot s={st} /><Av n={o.salesperson?.name || 'Unassigned'} /></div>
                    </button>
                  )) : <span className="sm muted" style={{ padding: 8 }}>{f ? `No ${AST[f].label.toLowerCase()} leads` : 'No leads'}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {add && <AddLeadDrawer meName={meName} onClose={() => setAdd(false)} onSaved={(x) => { setAdd(false); navigate(`/crm/opps/${x._id}`); }} />}
    </div>
  );
};

export default CrmPipelinePage;
