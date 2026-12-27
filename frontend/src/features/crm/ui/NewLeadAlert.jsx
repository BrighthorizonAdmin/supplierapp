// Buvvas CRM — pop-up when a fresh lead comes in from an integration (IndiaMART, Website form …).
// Asks the server every 20 seconds (only while the tab is open and visible) for leads created since the last check,
// shows each one as an alert card with a short sound, and refreshes the lead list. A desktop notification is also
// shown when the browser allows it.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { I } from './kit';
import { crmApi } from '../crmApi';
import { useCrm } from '../store/CrmStore';
import { useCrmAccess } from '../crmAccess';

const EVERY = 20000;
const beep = () => {
  try {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    const c = new A(); const o = c.createOscillator(); const g = c.createGain();
    o.type = 'sine'; o.frequency.value = 880; o.connect(g); g.connect(c.destination);
    g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(0.25, c.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.5); o.start(); o.stop(c.currentTime + 0.5);
  } catch { /* no sound */ }
};

const NewLeadAlert = () => {
  const acc = useCrmAccess();
  const { reloadLeads } = useCrm();
  const navigate = useNavigate();
  const [list, setList] = useState([]);
  const since = useRef(new Date().toISOString());
  const seen = useRef(new Set());
  const can = acc.can('leads');

  useEffect(() => {
    if (!can) return undefined;
    let stop = false;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const r = await crmApi.freshLeads(since.current);
        if (stop || !r) return;
        if (r.now) since.current = new Date(r.now).toISOString();
        const fresh = (r.rows || []).filter((l) => !seen.current.has(l._id));
        if (!fresh.length) return;
        fresh.forEach((l) => seen.current.add(l._id));
        setList((x) => [...fresh, ...x].slice(0, 5));
        beep(); reloadLeads();
        if (window.Notification && Notification.permission === 'granted') {
          fresh.forEach((l) => { try { new Notification(`New lead from ${l.source || l.srcVia}`, { body: [l.name, l.contactName, l.mobile || l.phone, l.city].filter(Boolean).join(' · '), tag: l._id }); } catch { /* blocked */ } });
        }
      } catch { /* try again next time */ }
    };
    const t = setInterval(tick, EVERY);
    const vis = () => { if (!document.hidden) tick(); };
    document.addEventListener('visibilitychange', vis);
    return () => { stop = true; clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [can, reloadLeads]);

  if (!list.length) return null;
  const drop = (id) => setList((x) => x.filter((l) => l._id !== id));
  const askDesk = window.Notification && Notification.permission === 'default';
  return (
    <div role="alert" aria-live="assertive" style={{ position: 'fixed', top: 16, right: 16, zIndex: 200, display: 'flex', flexDirection: 'column', gap: 10, width: 340 }}>
      {list.map((l) => (
        <div key={l._id} className="card" id={`nla-${l._id}`} style={{ padding: '12px 14px', boxShadow: '0 12px 32px rgba(0,0,0,.18)', borderLeft: '4px solid var(--acc)', animation: 'nlaIn .25s ease-out' }}>
          <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
            <span className="av" style={{ background: 'color-mix(in srgb,var(--acc) 14%,transparent)', color: 'var(--acc)', flex: 'none' }}><I n="bell-ring" /></span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="sm" style={{ color: 'var(--acc)', fontWeight: 600 }}>New lead · {l.source || l.srcVia}</div>
              <div style={{ fontWeight: 600, fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name}</div>
              <div className="sm muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[l.leadCode, l.contactName, l.mobile || l.phone, l.city].filter(Boolean).join(' · ')}</div>
            </div>
            <button type="button" className="ib" style={{ width: 24, height: 24, flex: 'none' }} onClick={() => drop(l._id)} aria-label="Dismiss"><I n="x" /></button>
          </div>
          <div className="row" style={{ gap: 6, marginTop: 10, justifyContent: 'flex-end' }}>
            {askDesk && <button type="button" className="btn g xs" style={{ marginRight: 'auto' }} onClick={() => Notification.requestPermission().then(() => setList((x) => [...x]))}><I n="monitor" />Desktop alerts</button>}
            <button type="button" className="btn s xs" onClick={() => drop(l._id)}>Dismiss</button>
            <button type="button" className="btn p xs" onClick={() => { drop(l._id); navigate(`/crm/leads/${l._id}`); }}><I n="external-link" />Open lead</button>
          </div>
        </div>
      ))}
      <style>{'@keyframes nlaIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}'}</style>
    </div>
  );
};

export default NewLeadAlert;
