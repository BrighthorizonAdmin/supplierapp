// Buvvas CRM — Dashboard, Follow-ups, Inbox, Calls and quality, Team performance, Activity, Field mobile app, Lead sources.
// Same markup and layout as the CRM mockup (V['crm-dashboard'], V['crm-tasks'], ...), filled with the CRM's real data.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { I, Pill, Person, Av, Btn, Head, Card, Seg, Note, Bar, Drawer, Kpi, fdate, ftime, fdt, iso, TODAY, useToast } from '../ui/kit';
import { useCrm } from '../store/CrmStore';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi, errMsg, isQuietError } from '../crmApi';
import { useCrmAccess } from '../crmAccess';
import { SRCO, inr, lk } from '../store/leadModel';
import { useColFilter, FilterToggle, FilterRow, NoMatchRow } from '../ui/ColFilter';

/* shared */
const useInsights = () => {
  const [d, setD] = useState(null);
  const load = useCallback(() => crmApi.insights().then(setD).catch(() => setD((x) => x || { kpi: {}, tasks: [], feed: [], people: [], sources: {} })), []);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  return [d, load];
};
const recUrl = (r) => (r.kind === 'opp' ? `/crm/opps/${r.id}` : `/crm/leads/${r.id}`);
const src = (s) => (s ? <Pill t={s} tone={(SRCO[s] || [''])[0]} ic={(SRCO[s] || [])[1]} /> : <Pill t="Not set" />);
const ago = (d) => { const m = Math.round((Date.now() - new Date(d)) / 60000); if (m < 1) return 'Just now'; if (m < 60) return `${m} min ago`; const h = Math.round(m / 60); if (h < 24) return `${h} h ago`; return fdate(iso(d)); };
const FEEDIC = { call: 'phone', wa: 'message-circle', mail: 'mail', sms: 'message-square', note: 'sticky-note', change: 'git-commit-horizontal', sys: 'bot' };
const Loading = () => <div className="empty">Loading…</div>;
const FeedList = ({ items, nav }) => (
  items.length ? <ul className="tl">{items.map((f, i) => (
    <li key={i} style={{ cursor: 'pointer' }} onClick={() => nav(recUrl(f.rec))}>
      <span className="ti"><I n={FEEDIC[f.kind] || 'circle'} /></span>
      <div className="tx"><b>{f.who}</b> {f.text} <span className="muted">· {f.rec.name}</span><div className="mt2">{ago(f.at)}</div></div>
    </li>
  ))}</ul> : <div className="empty">Nothing yet. Work on leads and it shows here.</div>
);
const periodStart = (p) => { const d = new Date(); d.setHours(0, 0, 0, 0); if (p === 'This week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); if (p === 'This month') d.setDate(1); return d; };
const TYPEIC = { Call: 'phone', 'Revival Call': 'phone', 'Outbound Cold Call': 'phone', 'Feedback Call': 'phone', Email: 'mail', 'Email Campaign': 'mail', Meeting: 'users', 'Negotiation Meeting': 'users', 'Kickoff Meeting': 'users', Demo: 'presentation', 'Online Demo': 'presentation', 'Onsite Demo': 'map-pin', Proposal: 'file-text', 'To-do': 'list-checks', 'General Task': 'list-checks', 'WhatsApp Broadcast Response': 'message-circle' };
const PRI = ['', 'Low', 'Medium', 'High'];

/* ───────── Dashboard ───────── */
export const CrmDashboardPage = () => {
  useCrmPage('Dashboard', 'h');
  const nav = useNavigate();
  const { leads, opps } = useCrm();
  const [d] = useInsights();
  const [p, setP] = useState('This month');
  const from = periodStart(p);
  const newL = leads.filter((l) => new Date(l.createdAt) >= from);
  const bySrc = Object.entries(newL.reduce((a, l) => { const s = l.source || 'Other'; a[s] = (a[s] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]);
  const open = opps.filter((o) => o.stage !== 'Won' && o.stage !== 'Lost' && !o.locked);
  const won = opps.filter((o) => o.stage === 'Won' && o.wonLostDate && new Date(o.wonLostDate) >= from && !o.locked);
  const ns = (d && d.kpi.notStarted) || [];
  const allSrc = Object.entries(leads.reduce((a, l) => { const s = l.source || 'Other'; a[s] = (a[s] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]);
  const mx = Math.max(1, ...allSrc.map((x) => x[1]));
  const SCOL = { IndiaMART: '--ch-note', WhatsApp: '--ch-wa', 'Meta Ads': '--ch-mail', 'Google Ads': '--c-svc', Website: '--ch-act', 'Inbound Enquiry': '--ch-call', Event: '--ch-pink', 'Excel Upload': '--c-fin' };
  const late = ((d && d.tasks) || []).filter((t) => !t.done && iso(t.due) < TODAY()).slice(0, 5);
  const people = ((d && d.people) || []).filter((x) => x.leads || x.opps || x.calls).sort((a, b) => b.sold - a.sold || b.leads - a.leads);
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <div className="fitroot">
      <Head icon="layout-dashboard" t="Sales overview" sub={`${today} · all channels`} acts={<><Seg opts={['Today', 'This week', 'This month']} value={p} onChange={setP} /><Btn t="Add lead" ic="plus" k="p" onClick={() => nav('/crm/leads/new')} /></>} />
      <div className="fitbody" data-fs="">
        <div className="grid g4">
          <Kpi i={0} l={`New leads ${p.toLowerCase()}`} v={newL.length} n={bySrc.slice(0, 3).map(([s, n]) => `${n} ${s}`).join(' · ') || 'No new leads'} />
          <Kpi i={1} l="Not started within 4 min" v={ns.length} n={ns.length ? 'Manager alerted on each one' : 'Every assigned lead was picked up'} tone={ns.length ? 'bad' : 'good'} />
          <Kpi i={2} l="Open pipeline" v={lk(open.reduce((a, o) => a + (o.expectedRevenue || 0), 0))} n={`${open.length} open opportunities`} />
          <Kpi i={3} l={`Won ${p.toLowerCase()}`} v={lk(won.reduce((a, o) => a + (o.expectedRevenue || 0), 0))} n={`${won.length} deal${won.length === 1 ? '' : 's'} won`} tone="good" />
        </div>
        <div className="grid g21 mt">
          <Card t="Team side by side" sub="Leads, calls and deals for each salesperson" fl act={<Btn t="Team performance" k="g" onClick={() => nav('/crm/team')} />}>
            {!d ? <Loading /> : people.length ? (
              <div className="tw"><table className="tbl">
                <thead><tr><th>Salesperson</th><th className="r">Leads</th><th className="r">Calls</th><th className="r">Opportunities</th><th className="r">Won</th><th>Contacted</th></tr></thead>
                <tbody>{people.map((x) => { const pc = x.leads ? Math.round((x.contacted / x.leads) * 100) : 0; return (
                  <tr key={x._id}><td><Person n={x.name} /></td><td className="r num">{x.leads}</td><td className="r num">{x.calls}</td><td className="r num">{x.opps}</td><td className="r num">{lk(x.sold)}</td>
                    <td><div style={{ minWidth: 110 }}><Bar p={pc} tone={pc > 75 ? 'good' : 'warn'} /><span className="sm muted">{pc}%</span></div></td></tr>
                ); })}</tbody>
              </table></div>
            ) : <div className="empty">No activity yet.</div>}
          </Card>
          <Card t="Leads by source" sub="All leads so far" act={<Btn t="Sources" k="g" onClick={() => nav('/crm/sources')} />}>
            {allSrc.length ? <div className="grid" style={{ gap: 11 }}>{allSrc.map(([s, n]) => (
              <div key={s}><div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>{src(s)}<span className="num muted">{n}</span></div><div className="bar"><i style={{ width: `${(n / mx) * 100}%`, background: `var(${SCOL[s] || '--acc'})` }} /></div></div>
            ))}</div> : <div className="sm muted">No leads yet.</div>}
          </Card>
        </div>
        <div className="grid g2 mt">
          <Card t="Needs attention">
            {!d ? <Loading /> : ns.length || late.length ? <ul className="tl">
              {ns.map((l) => <li key={l.id}><span className="ti"><I n="alarm-clock" /></span><div className="tx"><b>{l.name}</b> · {src(l.src)}<div className="mt2">Not started · assigned to {l.sp} {ago(l.assignedAt)}</div></div><Btn t="Open" k="s xs" onClick={() => nav(`/crm/leads/${l.id}`)} /></li>)}
              {late.map((t) => <li key={t._id}><span className="ti"><I n="list-checks" /></span><div className="tx"><b>{t.rec.name}</b> · {t.type} overdue<div className="mt2">Was due {fdate(iso(t.due))} · {t.owner || 'Unassigned'}</div></div><Btn t="Open" k="s xs" onClick={() => nav(recUrl(t.rec))} /></li>)}
            </ul> : <div className="empty">Nothing needs attention right now.</div>}
          </Card>
          <Card t="Live team activity" act={<Btn t="Full feed" k="g" onClick={() => nav('/crm/activity')} />}>{!d ? <Loading /> : <FeedList items={d.feed.slice(0, 6)} nav={nav} />}</Card>
        </div>
      </div>
    </div>
  );
};

/* ───────── Follow-ups ───────── */
export const CrmTasksPage = () => {
  useCrmPage('Follow-ups', 'h');
  const nav = useNavigate();
  const toast = useToast();
  const acc = useCrmAccess();
  const canWrite = (acc.can('leads', 'write') || acc.can('opps', 'write'));
  const { reloadLeads, reloadOpps } = useCrm();
  const [d, load] = useInsights();
  const [f, setF] = useState('Open');
  const cf = useColFilter('followups');
  const T = TODAY();
  const list0 = ((d && d.tasks) || []).filter((t) => f === 'All' || (f === 'Open' ? !t.done : t.done));
  const list = cf.apply(list0, (t, k) => ({ fu: `${t.type} ${t.summary || ''}`, cust: t.rec.name, owner: t.owner, due: t.done ? (t.doneAt || t.due) : t.due, pri: t.priority ? PRI[t.priority] : '' }[k]));
  const done = async (t) => {
    try { await (t.rec.kind === 'opp' ? crmApi.oppDoneActivity(t.rec.id, t._id) : crmApi.doneActivity(t.rec.id, t._id)); toast(`${t.type} marked as done`); load(); reloadLeads(); reloadOpps(); }
    catch (e) { if (!isQuietError(e)) toast(errMsg(e)); }
  };
  return (
    <div className="fitroot">
      <Head icon="list-checks" t="Follow-ups" sub="Every planned call, meeting and demo across leads and opportunities. Overdue ones show in red." acts={<><FilterToggle on={cf.on} count={cf.count} onClick={() => cf.setOn(!cf.on)} /><Seg opts={['Open', 'Done', 'All']} value={f} onChange={setF} /></>} />
      <div className="fitbody" data-fs="">
        <Card fl>
          {!d ? <Loading /> : list.length || cf.active ? (
            <div className="tw"><table className="tbl">
              <thead><tr><th /><th>Follow-up</th><th>Customer</th><th>Owner</th><th>Due</th><th>Priority</th></tr>
              {cf.on && <FilterRow cf={cf} lead={1} cols={[['fu', 'Follow-up'], ['cust', 'Customer'], ['owner', 'Owner'], ['due', 'Due'], ['pri', 'Priority']]} />}</thead>
              <tbody>{!list.length && <NoMatchRow span={6} onClear={cf.clear} />}{list.map((t) => { const lt = !t.done && iso(t.due) < T; return (
                <tr key={t._id}>
                  <td><input type="checkbox" checked={t.done} disabled={t.done || !canWrite} onChange={() => done(t)} aria-label="Mark done" /></td>
                  <td><span className="row"><I n={TYPEIC[t.type] || 'calendar'} /><span style={t.done ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}>{t.type}{t.summary && t.summary !== t.type ? ` · ${t.summary}` : ''}</span></span></td>
                  <td><a style={{ cursor: 'pointer', color: 'var(--acc)' }} onClick={() => nav(recUrl(t.rec))}>{t.rec.name}</a><div className="mono">{t.rec.code}</div></td>
                  <td>{t.owner ? <Person n={t.owner} /> : <span className="muted">—</span>}</td>
                  <td><span className={lt ? 'b' : ''} style={lt ? { color: 'var(--bad)' } : undefined}>{t.done ? `Done ${fdate(iso(t.doneAt || t.due))}` : iso(t.due) === T ? 'Today' : fdate(iso(t.due))}</span></td>
                  <td>{t.priority ? <Pill t={PRI[t.priority]} tone={t.priority === 3 ? 'bad' : t.priority === 2 ? 'warn' : ''} /> : <span className="muted">—</span>}</td>
                </tr>
              ); })}</tbody>
            </table></div>
          ) : <div className="empty">{f === 'Done' ? 'No follow-ups done yet.' : 'Nothing planned. Schedule an activity on a lead or opportunity.'}</div>}
        </Card>
      </div>
    </div>
  );
};

/* ───────── Inbox ───────── */
const CHL = { wa: 'WhatsApp', mail: 'Email', sms: 'SMS' };
export const CrmInboxPage = () => {
  useCrmPage('Inbox', 'h');
  const nav = useNavigate();
  const toast = useToast();
  const acc = useCrmAccess();
  const canWrite = (acc.can('leads', 'write') || acc.can('opps', 'write'));
  const [d, load] = useInsights();
  const [ch, setCh] = useState('All');
  const [cur, setCur] = useState(null);
  const [txt, setTxt] = useState('');
  const convs = useMemo(() => {
    const m = new Map();
    ((d && d.feed) || []).filter((f) => CHL[f.kind] && (ch === 'All' || CHL[f.kind] === ch)).forEach((f) => {
      const k = String(f.rec.id);
      if (!m.has(k)) m.set(k, { rec: f.rec, msgs: [] });
      m.get(k).msgs.push(f);
    });
    return [...m.values()];
  }, [d, ch]);
  const sel = convs.find((c) => String(c.rec.id) === cur) || convs[0];
  const send = async () => {
    if (!txt.trim() || !sel) return;
    try { await (sel.rec.kind === 'opp' ? crmApi.oppTimeline(sel.rec.id, { kind: 'wa', text: txt }) : crmApi.addTimeline(sel.rec.id, { kind: 'wa', text: txt })); setTxt(''); toast('Saved to the customer timeline'); load(); }
    catch (e) { if (!isQuietError(e)) toast(errMsg(e)); }
  };
  const bubble = (f, i) => (
    <div key={i} style={{ display: 'flex', justifyContent: 'flex-end' }}>
      <div style={{ maxWidth: '72%', padding: '8px 12px', borderRadius: 12, background: 'var(--acc)', color: '#fff' }}>{f.text}<div className="sm" style={{ opacity: 0.7, textAlign: 'right', marginTop: 2 }}>{CHL[f.kind]} · {f.who} · {ago(f.at)}</div></div>
    </div>
  );
  return (
    <div className="fitroot">
      <Head icon="inbox" t="Inbox" sub="WhatsApp, email and SMS sent from the CRM, grouped by customer. Each conversation is tied to its lead or opportunity." acts={<Seg opts={['All', 'WhatsApp', 'Email', 'SMS']} value={ch} onChange={(v) => { setCh(v); setCur(null); }} />} />
      <div className="fitbody" data-fs="">
        {!d ? <Loading /> : !convs.length ? <Card><div className="empty">No messages yet. Messages sent from a lead or opportunity show here.</div></Card> : (
          <div className="grid" style={{ gridTemplateColumns: 'minmax(0,300px) minmax(0,1fr)' }}>
            <Card fl>
              <ul className="tl" style={{ padding: '4px 14px' }}>{convs.map((c) => { const on = sel && String(sel.rec.id) === String(c.rec.id); const last = c.msgs[0]; return (
                <li key={String(c.rec.id)} onClick={() => setCur(String(c.rec.id))} style={{ cursor: 'pointer', ...(on ? { background: 'var(--fill)', margin: '0 -14px', padding: '9px 14px' } : {}) }}>
                  <Av n={c.rec.name} />
                  <div className="tx"><div className="row" style={{ justifyContent: 'space-between' }}><b>{c.rec.name}</b><span className="sm muted">{ago(last.at)}</span></div><div className="mt2"><Pill t={CHL[last.kind]} tone={last.kind === 'wa' ? 'good' : last.kind === 'mail' ? 'info' : 'vio'} /> {last.text.slice(0, 60)}</div></div>
                </li>
              ); })}</ul>
            </Card>
            {sel && (
              <Card t={sel.rec.name} sub={`${sel.rec.code} · ${sel.msgs.length} message${sel.msgs.length === 1 ? '' : 's'}`} act={<Btn t="Open" ic="external-link" k="s" onClick={() => nav(recUrl(sel.rec))} />}>
                <div className="grid" style={{ gap: 8, maxHeight: 340, overflow: 'auto', padding: '4px 0 12px' }}>{[...sel.msgs].reverse().map(bubble)}</div>
                <Note tone="warn" ic="clock">Messages are saved to the customer timeline. Delivery to the customer needs the WhatsApp / email / SMS connection set up.</Note>
                {canWrite && <div className="row" style={{ marginTop: 10 }}><input className="field" placeholder="Type a reply" value={txt} onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} /><Btn t="Send" ic="send" k="p" onClick={send} /></div>}
              </Card>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/* ───────── Calls and quality ───────── */
export const CrmCallsPage = () => {
  useCrmPage('Calls and quality', 'h');
  const nav = useNavigate();
  const [d] = useInsights();
  const [f, setF] = useState('Today');
  const t0 = periodStart('Today');
  const all = ((d && d.feed) || []).filter((x) => x.kind === 'call');
  const parse = (txt) => ({ dur: (txt.match(/(\d{2}:\d{2})/) || [])[1] || '—', out: (txt.match(/outcome (.+?)(?:$| · )/) || [])[1] || txt.slice(0, 50) });
  const cf = useColFilter('calls');
  const rows = cf.apply(all.filter((x) => f === 'All' || new Date(x.at) >= t0), (x, k) => ({ contact: x.rec.name, emp: x.who, dur: parse(x.text).dur, out: parse(x.text).out, when: x.at }[k]));
  const todayCalls = all.filter((x) => new Date(x.at) >= t0);
  const callers = new Set(todayCalls.map((x) => x.who));
  const noAnswer = todayCalls.filter((x) => /no answer/i.test(x.text)).length;
  const ns = (d && d.kpi.notStarted) || [];
  return (
    <div className="fitroot">
      <Head icon="phone" t="Calls and quality" sub="Every call logged from a lead or opportunity, with its duration and outcome." acts={<><FilterToggle on={cf.on} count={cf.count} onClick={() => cf.setOn(!cf.on)} /><Seg opts={['Today', 'All']} value={f} onChange={setF} /></>} />
      <div className="fitbody" data-fs="">
        <div className="grid g4">
          <Kpi i={0} l="Calls today" v={todayCalls.length} n={callers.size ? [...callers].slice(0, 3).join(', ') : 'No calls yet today'} />
          <Kpi i={1} l="People calling today" v={callers.size} n="Logged at least one call" tone="good" />
          <Kpi i={2} l="No answer today" v={noAnswer} n="Calls with outcome No answer" tone="warn" />
          <Kpi i={3} l="Leads waiting, not started" v={ns.length} n={ns.length ? `Oldest ${ago(ns[ns.length - 1].assignedAt)}` : 'None waiting'} tone={ns.length ? 'bad' : 'good'} />
        </div>
        <div className="mt">
          <Card t={f === 'Today' ? 'Call log, today' : 'Call log'} sub="Call recording and quality scoring need cloud telephony connected" fl>
            {!d ? <Loading /> : rows.length || cf.active ? (
              <div className="tw"><table className="tbl">
                <thead><tr><th /><th>Contact</th><th>Employee</th><th>Duration</th><th>Outcome</th><th>When</th><th /></tr>
                {cf.on && <FilterRow cf={cf} lead={1} trail={1} cols={[['contact', 'Contact'], ['emp', 'Employee'], ['dur', 'Duration'], ['out', 'Outcome'], ['when', 'When']]} />}</thead>
                <tbody>{!rows.length && <NoMatchRow span={7} onClear={cf.clear} />}{rows.map((x, i) => { const p = parse(x.text); return (
                  <tr key={i}><td><span className="pill info"><I n="phone-outgoing" /></span></td><td><b>{x.rec.name}</b><div className="sm muted">{x.rec.code}</div></td><td><Person n={x.who} /></td><td className="num">{p.dur}</td><td>{p.out}</td><td className="sm muted">{fdt(x.at)}</td>
                    <td><Btn t="Open" k="s xs" onClick={() => nav(recUrl(x.rec))} /></td></tr>
                ); })}</tbody>
              </table></div>
            ) : <div className="empty">No calls logged {f === 'Today' ? 'today' : 'yet'}.</div>}
          </Card>
        </div>
      </div>
    </div>
  );
};

/* ───────── Team performance ───────── */
export const CrmTeamPage = () => {
  useCrmPage('Team performance', 'h');
  const acc = useCrmAccess();
  const seeAll = acc.scope === 'all';
  const myId = useSelector((s) => s.auth.user?._id) || '';
  const [d] = useInsights();
  const [open, setOpen] = useState(null);
  const cf = useColFilter('team');
  const list = cf.apply(((d && d.people) || []).filter((p) => seeAll || p._id === myId || (d.ids || []).includes(String(p._id))).sort((a, b) => b.sold - a.sold || b.leads - a.leads), (p, k) => ({ name: p.name, won: p.sold, deals: p.orders, leads: p.leads, opps: p.opps, calls: p.calls, wa: p.wa, mails: p.mails, resp: p.resp == null ? '' : p.resp, late: p.fuLate }[k]));
  const score = (p) => {
    const f = [['Leads assigned', p.leads], ['Contacted', p.contacted], ['Opportunities', p.opps], ['Won', p.orders]];
    const top = Math.max(1, p.leads, p.opps);
    return (
      <div className="grid g2">
        <div><h3 style={{ fontSize: 12, marginBottom: 8 }} className="muted">Funnel</h3><div className="grid" style={{ gap: 9 }}>{f.map(([l, n]) => <div key={l}><div className="row" style={{ justifyContent: 'space-between', marginBottom: 3 }}><span>{l}</span><b className="num">{n}</b></div><Bar p={(n / top) * 100} /></div>)}</div></div>
        <div><dl className="kv">
          <dt>Won value</dt><dd>{lk(p.sold)}</dd><dt>This month vs target</dt><dd>{p.target ? `${lk(p.soldMonth || 0)} of ${lk(p.target)} (${Math.round(((p.soldMonth || 0) / p.target) * 100)}%)` : 'No target set'}</dd><dt>Open pipeline</dt><dd>{lk(p.pipeline)}</dd><dt>Calls logged</dt><dd>{p.calls}</dd><dt>WhatsApp / emails / SMS</dt><dd>{p.wa} / {p.mails} / {p.sms}</dd>
          <dt>Notes</dt><dd>{p.notes}</dd><dt>Follow-ups done</dt><dd>{p.fuDone}</dd><dt>Follow-ups open / overdue</dt><dd>{p.fuOpen} / <span style={p.fuLate ? { color: 'var(--bad)', fontWeight: 600 } : undefined}>{p.fuLate}</span></dd>
          <dt>Average first response</dt><dd>{p.resp == null ? '—' : `${p.resp} min`}</dd>
        </dl></div>
      </div>
    );
  };
  return (
    <div className="fitroot">
      <Head icon="trophy" t={seeAll ? 'Team performance' : 'My performance'} sub={seeAll ? 'One scorecard per salesperson, built from the records they work in. Click a row for the full scorecard.' : 'Your own scorecard. Other people’s figures stay private.'} acts={seeAll && <FilterToggle on={cf.on} count={cf.count} onClick={() => cf.setOn(!cf.on)} />} />
      <div className="fitbody" data-fs="">
        <Card fl sub="Ranked by value won">
          {!d ? <Loading /> : list.length || cf.active ? (
            <div className="tw"><table className="tbl">
              <thead><tr><th>#</th><th>Salesperson</th><th>Won</th><th>This month vs target</th><th className="r">Won deals</th><th className="r">Leads</th><th className="r">Opportunities</th><th className="r">Lead to opportunity</th><th className="r">Calls</th><th className="r">WhatsApp</th><th className="r">Emails</th><th>Response</th><th className="r">Overdue follow-ups</th></tr>
              {cf.on && seeAll && <FilterRow cf={cf} lead={1} cols={[['name', 'Salesperson'], ['won', 'Won'], null, ['deals', 'Won deals'], ['leads', 'Leads'], ['opps', 'Opportunities'], null, ['calls', 'Calls'], ['wa', 'WhatsApp'], ['mails', 'Emails'], ['resp', 'Response'], ['late', 'Overdue follow-ups']]} />}</thead>
              <tbody>{!list.length && <NoMatchRow span={13} onClear={cf.clear} />}{list.map((p, i) => { const pc = p.pipeline + p.sold ? Math.round((p.sold / (p.pipeline + p.sold)) * 100) : 0; return (
                <tr key={p._id} className="click" onClick={() => setOpen(p)}>
                  <td>{i + 1}</td><td><Person n={p.name} /></td>
                  <td><div style={{ minWidth: 130 }}><div className="row" style={{ justifyContent: 'space-between' }}><b className="num">{lk(p.sold)}</b><span className="sm muted">{pc}%</span></div><Bar p={pc} tone={pc > 50 ? 'good' : 'warn'} /></div></td>
                  <td>{p.target ? (() => { const tp = Math.round(((p.soldMonth || 0) / p.target) * 100); return <div style={{ minWidth: 140 }}><div className="row" style={{ justifyContent: 'space-between' }}><span className="num">{lk(p.soldMonth || 0)} / {lk(p.target)}</span><span className="sm muted">{tp}%</span></div><Bar p={Math.min(100, tp)} tone={tp >= 100 ? 'good' : 'warn'} /></div>; })() : <span className="muted sm">No target</span>}</td>
                  <td className="r num">{p.orders}</td><td className="r num">{p.leads}</td><td className="r num">{p.opps}</td><td className="r num">{p.leads ? `${Math.round((p.opps / p.leads) * 100)}%` : '—'}</td>
                  <td className="r num">{p.calls}</td><td className="r num">{p.wa}</td><td className="r num">{p.mails}</td><td>{p.resp == null ? '—' : `${p.resp} min`}</td>
                  <td className="r num"><span style={p.fuLate ? { color: 'var(--bad)', fontWeight: 600 } : undefined}>{p.fuLate}</span></td>
                </tr>
              ); })}</tbody>
            </table></div>
          ) : <div className="empty">No salespeople yet.</div>}
        </Card>
      </div>
      {open && <Drawer wide title={open.name} sub="Scorecard · all time" onClose={() => setOpen(null)} foot={<Btn t="Close" k="s" onClick={() => setOpen(null)} />}>{score(open)}</Drawer>}
    </div>
  );
};

/* ───────── Activity ───────── */
export const CrmActivityPage = () => {
  useCrmPage('Activity', 'h');
  const nav = useNavigate();
  const acc = useCrmAccess();
  const seeAll = acc.scope === 'all';
  const me = useSelector((s) => s.auth.user?.name) || '';
  const [d] = useInsights();
  const [v, setV] = useState('Team live');
  const [who, setWho] = useState(me);
  const cf = useColFilter('activity');
  const people = (d && d.people) || [];
  const t0 = periodStart('Today');
  let body;
  if (!d) body = <Card><Loading /></Card>;
  else if (v === 'Team live') body = <Card t="Happening now" sub="Newest first. Every entry opens its lead or opportunity"><FeedList items={d.feed.slice(0, 60)} nav={nav} /></Card>;
  else if (v === 'Team day') body = (
    <Card t="Today, by person" fl act={<FilterToggle on={cf.on} count={cf.count} onClick={() => cf.setOn(!cf.on)} />}>
      <div className="tw"><table className="tbl">
        <thead><tr><th>Employee</th><th>First activity</th><th>Last activity</th><th className="r">Calls</th><th className="r">Messages</th><th className="r">Changes</th></tr>
        {cf.on && <FilterRow cf={cf} cols={[['name', 'Employee'], ['first', 'First activity'], ['last', 'Last activity'], ['calls', 'Calls'], ['msgs', 'Messages'], ['ch', 'Changes']]} />}</thead>
        <tbody>{cf.apply(people.filter((p) => seeAll || p.name === me || ((d && d.ids) || []).includes(String(p._id))), (p, k) => ({ name: p.name, first: p.today.first ? ftime(p.today.first) : 'No activity', last: p.today.last ? ftime(p.today.last) : '', calls: p.today.calls, msgs: p.today.msgs, ch: p.today.changes }[k])).map((p) => <tr key={p._id}><td><Person n={p.name} /></td><td>{p.today.first ? ftime(p.today.first) : <span className="muted">No activity</span>}</td><td>{p.today.last ? ftime(p.today.last) : '—'}</td><td className="r num">{p.today.calls}</td><td className="r num">{p.today.msgs}</td><td className="r num">{p.today.changes}</td></tr>)}</tbody>
      </table></div>
    </Card>
  );
  else {
    const items = d.feed.filter((f) => f.who === who && new Date(f.at) >= t0);
    body = (
      <Card t={`${who}, today`}>
        {seeAll && <div className="row" style={{ marginBottom: 10 }}><label className="sm muted" htmlFor="avw">Employee</label><select id="avw" className="field" style={{ width: 220 }} value={who} onChange={(e) => setWho(e.target.value)}>{people.map((p) => <option key={p._id}>{p.name}</option>)}</select></div>}
        <FeedList items={items} nav={nav} />
      </Card>
    );
  }
  return (
    <div className="fitroot">
      <Head icon="activity" t="Activity" sub={seeAll ? 'What was actually done, for one employee or the whole team.' : 'What you did today, and the team feed for records you can see.'} acts={<Seg opts={['Team live', 'Team day', 'Employee day']} value={v} onChange={setV} />} />
      <div className="fitbody" data-fs="">{body}</div>
    </div>
  );
};

/* ───────── Field mobile app ───────── */
export const CrmMobilePage = () => {
  useCrmPage('Field mobile app', 'h');
  const me = useSelector((s) => s.auth.user?.name) || 'You';
  const [d] = useInsights();
  const T = TODAY();
  const visits = ((d && d.tasks) || []).filter((t) => !t.done && iso(t.due) === T && t.owner === me);
  const st = (t) => (/Demo|Meeting|Onsite/.test(t.type) ? ['info', 'Visit'] : ['', t.type]);
  const now = new Date();
  return (
    <div className="fitroot">
      <Head icon="smartphone" t="Field mobile app" sub="One app for every role. Field sales gets check-ins with location, stamped photos and quoting on the spot. Android first." />
      <div className="fitbody" data-fs="">
        <Note tone="info" ic="smartphone">Preview of the planned mobile app. The first phone shows your real plan for today from the CRM; check-ins and photos arrive with the app.</Note>
        <div className="row wrap mt" style={{ gap: 22, alignItems: 'flex-start' }}>
          <div className="phone"><div className="ph"><div className="sm" style={{ opacity: 0.8 }}>{now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · {me}</div><b style={{ fontSize: 15 }}>Today: {visits.length} planned</b></div>
            <div className="pb">{visits.length ? visits.map((t) => <div key={t._id} className="card" style={{ padding: 9 }}><div className="row" style={{ justifyContent: 'space-between' }}><b>{t.rec.name}</b><Pill t={st(t)[1]} tone={st(t)[0]} /></div><div className="sm muted">{t.type}{t.summary && t.summary !== t.type ? ` · ${t.summary}` : ''}</div></div>) : <Note tone="good" ic="map-pin">Nothing planned for today.</Note>}</div>
          </div>
          <div className="phone"><div className="ph"><div className="sm" style={{ opacity: 0.8 }}>Visit check-in</div><b style={{ fontSize: 15 }}>{visits[0] ? visits[0].rec.name : 'Customer site'}</b></div>
            <div className="pb"><div className="mapbox"><b style={{ left: '46%', top: '44%' }} /></div><Note tone="good" ic="locate-fixed">Location is matched with the customer address</Note><label className="f"><span>Visit outcome</span><select className="field"><option>Demo done, quote requested</option><option>Site survey done</option><option>Customer not available</option></select></label><div className="row"><Btn t="Add photos" ic="camera" k="s" /><Btn t="Quote now" ic="file-plus" k="p" /></div></div>
          </div>
          <div className="phone"><div className="ph"><div className="sm" style={{ opacity: 0.8 }}>Site photos</div><b style={{ fontSize: 15 }}>Stamped photos</b></div>
            <div className="pb"><div className="photo"><div className="st">{fdt(now)}<br />GPS location<br />{me} · Billing counter</div></div><p className="sm muted">Taken with the in-app camera. Date, time, GPS and name are burned into each photo and saved to the lead.</p></div>
          </div>
          <div style={{ flex: 1, minWidth: 280 }} className="grid">
            <Card t="What the manager sees"><div className="mapbox" style={{ height: 190 }}><b style={{ left: '20%', top: '30%' }} /><b style={{ left: '46%', top: '44%' }} /><b style={{ left: '70%', top: '62%' }} /></div><ul className="tl"><li><span className="ti"><I n="route" /></span><div className="tx">Planned visits, visits done and distance travelled<div className="mt2">Travel claim is calculated from check-ins</div></div></li><li><span className="ti"><I n="triangle-alert" /></span><div className="tx">A check-in far from the customer’s address is flagged<div className="mt2">For review by the manager</div></div></li></ul></Card>
            <Card t="Also on the app"><p className="sm muted">Service engineers scan a serial to see warranty and capture before and after photos. Warehouse scans serials while packing. Delivery staff capture proof of delivery. Managers approve discounts. Works offline and syncs later with the original time and place.</p></Card>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ───────── Lead sources ───────── */
const INTS = [['IndiaMART', 'shopping-bag', 'Buyer enquiries pulled every few minutes'], ['Meta Ads', 'megaphone', 'Facebook and Instagram lead forms'], ['Google Ads', 'search', 'Lead forms with campaign and keyword'], ['WhatsApp', 'message-circle', 'A chat from an ad opens in the Inbox'], ['Website', 'globe', 'Enquiry, quote and dealership forms'], ['Inbound Enquiry', 'phone-incoming', 'Calls and walk-ins entered by the team'], ['Excel Upload', 'file-spreadsheet', 'Import records from Leads > Actions'], ['Event', 'calendar-days', 'Leads gathered at events and expos']];
const MANUAL = ['Inbound Enquiry', 'Excel Upload', 'Event'];
export const CrmSourcesPage = () => {
  useCrmPage('Lead sources', 'h');
  const nav = useNavigate();
  const { leads, opps } = useCrm();
  const [d] = useInsights();
  const s = (d && d.sources) || {};
  const names = [...new Set([...INTS.map((x) => x[0]), ...Object.keys(s)])];
  const wonBy = (n) => opps.filter((o) => o.source === n && o.stage === 'Won' && !o.locked).reduce((a, o) => a + (o.expectedRevenue || 0), 0);
  const pct = d && d.kpi.within4Pct;
  return (
    <div className="fitroot">
      <Head icon="plug" t="Lead sources" sub="Every source creates the same kind of lead, with source and campaign recorded." acts={<Btn t="Add a lead" ic="zap" k="s" onClick={() => nav('/crm/leads/new')} />} />
      <div className="fitbody" data-fs="">
        <div className="grid g4">{INTS.map(([n, ic, desc]) => { const x = s[n]; const man = MANUAL.includes(n); return (
          <div key={n} className="card" style={{ padding: 14 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}><span className="av lg"><I n={ic} /></span>{man ? <Pill t="In use" tone="good" ic="circle-check" /> : <Pill t="Not connected" tone="warn" />}</div>
            <div className="b" style={{ marginTop: 10 }}>{n}</div><div className="sm muted">{desc}</div>
            <div className="b num" style={{ marginTop: 8 }}>{x ? `${x.leads} lead${x.leads === 1 ? '' : 's'}` : '0 leads'}</div>{x && x.last && <div className="sm muted">Last {ago(x.last)}</div>}
          </div>
        ); })}</div>
        <div className="grid g2 mt">
          <Card t="Who gets a new lead" sub="How leads are checked and assigned today" fl>
            <div className="tw"><table className="tbl"><thead><tr><th>#</th><th>When the lead matches</th><th>Goes to</th><th>Method</th></tr></thead><tbody>
              <tr><td>1</td><td>Same business name or phone as an existing opportunity</td><td>Blocked, owner shown (Add lead)</td><td>Duplicate rule</td></tr>
              <tr><td>2</td><td>Same prospect, phone, email or name as another lead</td><td>Listed under Similar leads</td><td>Similar leads</td></tr>
              <tr><td>3</td><td>New lead from the form or import</td><td>The salesperson chosen on the lead</td><td>Direct</td></tr>
              <tr><td>4</td><td>Salesperson set</td><td>Sales Team filled from the Salesperson master</td><td>Auto</td></tr>
            </tbody></table></div>
          </Card>
          <Card t="How people are alerted">
            <ul className="tl">
              <li><span className="ti"><I n="bell-ring" /></span><div className="tx"><b>When assigned:</b> the timestamp is saved and the clock starts for the salesperson</div></li>
              <li><span className="ti"><I n="alarm-clock" /></span><div className="tx"><b>After 4 minutes not started:</b> managers get a bell notification and the lead shows Not started</div></li>
              <li><span className="ti"><I n="list-checks" /></span><div className="tx"><b>Overdue follow-ups:</b> shown in red on Follow-ups, the Dashboard and the Pipeline</div></li>
            </ul>
            <div className="mt"><Bar p={pct || 0} tone="good" /><span className="sm muted">{pct == null ? 'No assigned leads started yet' : `${pct}% of leads started within 4 minutes`}</span></div>
          </Card>
        </div>
        <div className="mt">
          <Card t="Leads and results by source" sub="Advertising spend can be added once the Meta and Google connections are set up" fl>
            <div className="tw"><table className="tbl"><thead><tr><th>Source</th><th className="r">Leads</th><th className="r">This month</th><th className="r">Converted</th><th className="r">Conversion</th><th className="r">Won value</th></tr></thead>
              <tbody>{names.filter((n) => s[n] || leads.some((l) => l.source === n)).map((n) => { const x = s[n] || { leads: 0, month: 0, converted: 0 }; return (
                <tr key={n}><td>{src(n === 'Not set' ? '' : n)}</td><td className="r num">{x.leads}</td><td className="r num">{x.month}</td><td className="r num">{x.converted}</td><td className="r num"><b>{x.leads ? `${Math.round((x.converted / x.leads) * 100)}%` : '—'}</b></td><td className="r num">{lk(wonBy(n))}</td></tr>
              ); })}</tbody></table></div>
          </Card>
        </div>
      </div>
    </div>
  );
};
