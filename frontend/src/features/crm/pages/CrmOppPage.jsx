// Buvvas CRM — one opportunity (port of the mockup's V['crm-opp']). Every field saves when it changes.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { I, Pill, Av, Btn, Card, Note, Bar, Drawer, Dlg, OB, Ofr, Head, Person, fdate, iso, TODAY, useToast } from '../ui/kit';
import { SchedDlg, MailDlg } from '../ui/LeadDialogs';
import { Lin, Lsel, Lrow, Feed, OppComm, CallEnd, NotesArea, AICON, LFM, fmtS } from '../ui/LeadParts';
import AddLeadDrawer from '../ui/AddLeadDrawer';
import { ActStatusCard } from '../ui/ActStatus';
import { useCrm } from '../store/CrmStore';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi, errMsg, isQuietError, phoneOk, emailOk, phoneChars, PHONE_HINT, EMAIL_HINT } from '../crmApi';
import { useCrmAccess } from '../crmAccess';
import { STG, STONE, SRCO, PRI, inr } from '../store/leadModel';

const idOf = (v) => (v && typeof v === 'object' ? v._id : v || '');
const chkPhone = (x) => (phoneOk(x) ? '' : PHONE_HINT);
const chkEmail = (x) => (emailOk(x) ? '' : EMAIL_HINT);
const money = (x) => String(x).replace(/[₹,\s]/g, '');
// an empty box is refused too (typing letters must never wipe the value); type 0 for no revenue
const chkMoney = (x) => (/^\d+(\.\d+)?$/.test(money(x)) ? '' : 'Enter numbers only, for example 45000 (type 0 for none)');
const src = (s) => (s ? <Pill t={s} tone={(SRCO[s] || [''])[0]} ic={(SRCO[s] || [])[1]} /> : null);
const Sec = ({ ic, t, c, full, children }) => <section className={`sec ${full ? 'full' : ''}`} style={{ '--ch': `var(${c})` }}><h4><span className="sico"><I n={ic} /></span>{t}</h4>{full ? <div className="cols">{children}</div> : children}</section>;

const CrmOppPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const acc = useCrmAccess();
  const canWrite = acc.can('opps', 'write');
  const meName = useSelector((s) => s.auth.user?.name) || '';
  const myId = useSelector((s) => s.auth.user?._id) || '';
  const { opps, putOpp, M, users, prospects, people, activePros } = useCrm();
  const [o, setO] = useState(null);
  const [tab, setTab] = useState('notes');
  const [cm, setCm] = useState('Call');
  const [ff, setFf] = useState('All');
  const [dlg, setDlg] = useState(null);
  const [call, setCall] = useState(null);
  const [nQ, setNQ] = useState(0); // CRM quotations raised on this opportunity
  const callT = useRef(null);
  useCrmPage('Opportunity', o && o.locked ? '' : 'f');
  const fail = useCallback((e) => { if (!isQuietError(e)) toast(errMsg(e)); }, [toast]);

  useEffect(() => {
    setDlg(null); setCall(null); setO(null);
    crmApi.opp(id).then(setO).catch((e) => { fail(e); navigate('/crm/opps'); });
    setNQ(0); crmApi.quotes({ opp: id }).then((l) => setNQ(l.length)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => () => clearInterval(callT.current), []);

  const apply = (x) => { setO(x); putOpp(x); };
  const save = (patch) => { setO((x) => ({ ...x, ...patch })); crmApi.updateOpp(id, patch).then(apply).catch((e) => { fail(e); crmApi.opp(id).then(setO).catch(() => {}); }); };
  const run = async (fn, msg) => { try { const x = await fn(); apply(x); if (msg) toast(msg); return x; } catch (e) { fail(e); return null; } };
  const nav = useMemo(() => opps.filter((x) => x.stage !== 'Lost'), [opps]);

  if (!o) return <div className="empty">Loading…</div>;
  if (o.locked) {
    const ow = o.salesperson?.name || 'another salesperson';
    const ask = (kind) => crmApi.oppAccess(id, kind).then(() => toast(kind === 'ask' ? 'Access request sent to your manager and logged on the lead' : `${ow} has been notified`)).catch(fail);
    return (
      <div>
        <Head icon="target" t={o.name} sub="Basic card" acts={<Btn t="Back to leads" ic="arrow-left" k="s" onClick={() => navigate('/crm/opps')} />} />
        <div className="grid g21">
          <Card t="What you can see"><dl className="kv">
            <dt>Lead</dt><dd><span className="mono">{o.oppCode}</span></dd><dt>Business</dt><dd>{o.name}</dd><dt>City</dt><dd>{o.city}</dd><dt>Phone</dt><dd>{o.phone}</dd>
            <dt>Owner</dt><dd><Person n={ow} /></dd><dt>Stage</dt><dd><Pill t={o.stage} tone={STONE[o.stage]} /></dd><dt>Last activity</dt><dd>{fdate(iso(o.lastUpdate))}</dd>
          </dl></Card>
          <Card t="Full details are hidden">
            <Note tone="warn" ic="lock">This lead belongs to <b>{ow}</b>. Contact details, requirement, value, notes, calls, messages and quotes are visible only to the owner, people tagged on it, the manager and admin.</Note>
            <div className="row wrap mt"><Btn t="Notify owner" ic="bell" k="s" onClick={() => ask('notify')} /><Btn t="Ask manager for access" ic="key-round" k="p" onClick={() => ask('ask')} /></div>
          </Card>
        </div>
      </div>
    );
  }
  const ro = !canWrite;
  const cur = STG.indexOf(o.stage);
  const pr = o.probability ?? 0;
  const acts = o.timeline || [];
  const pl = (o.activities || []).map((a) => ({ ...a, d: iso(a.due) }));
  const nCalls = acts.filter((x) => x.kind === 'call').length;
  const idx = nav.findIndex((x) => x._id === o._id);
  const navList = idx >= 0 ? nav : [o];
  const T = TODAY();
  const stars = o.priority || 0;
  const pro = o.prospect && typeof o.prospect === 'object' ? o.prospect : prospects.find((p) => p._id === idOf(o.prospect));
  const co = pro ? (pro.type === 'Company' ? pro : pro.company) : null;
  const gst = (co && co.gstin) || '';
  const uo = (list) => list.map((u) => [u._id, u.name]);
  const spOpts = uo(people('salesperson', o.salesperson));
  const pre1Opts = uo(people('presales', o.presales1).filter((u) => u._id !== idOf(o.presales2)));
  const pre2Opts = uo(people('presales', o.presales2).filter((u) => u._id !== idOf(o.presales1)));
  const genOpts = uo(people('generatedBy', o.generatedBy));
  // Tag / Hand over: sales people only (Salesperson + Presales lists in Masters), never the owner
  const tagUsers = [...people('salesperson'), ...people('presales')].filter((u, i, a) => a.findIndex((y) => y._id === u._id) === i && u._id !== idOf(o.salesperson));
  const ho = o.handover || {};
  const hoMine = ho.status === 'Pending' && String(idOf(ho.to)) === String(myId);
  const owner = o.salesperson?.name || 'Unassigned';
  const rec = (d) => { const i = navList.findIndex((x) => x._id === o._id); const nx = navList[(i + d + navList.length) % navList.length]; if (nx && nx._id) navigate(`/crm/opps/${nx._id}`); };
  const log = (body, msg) => run(() => crmApi.oppTimeline(id, body), msg);
  const startCall = () => {
    const ph = o.phone || o.mobile; if (ph) window.open(`tel:${ph.replace(/\s/g, '')}`, '_self');
    setCall({ n: o.contactName || o.name, sec: 0 }); clearInterval(callT.current);
    callT.current = setInterval(() => setCall((c) => (c ? { ...c, sec: c.sec + 1 } : c)), 1000);
  };
  const endCall = (outcome) => { clearInterval(callT.current); const c = call; setCall(null); log({ kind: 'call', outcome, duration: fmtS(c.sec), text: '' }, 'Call ended. Duration and outcome saved'); };
  const onStage = (s) => { if (o.stage === s) return; if (s === 'Won') { setDlg({ k: 'won' }); return; } save({ stage: s }); toast(`Stage changed to ${s}. Saved to the Activity tab`); };

  /* ── top strip ── */
  const smart = [['calendar', pl.length ? `${pl.length} planned` : 'No meeting', '', '--ch-act'], ['file-text', 'Quotations', nQ, '--ch-note'], ['star', 'Similar leads', o.similarCount || 0, '--c-svc'], ['phone', 'Calls', nCalls, '--ch-call']];
  const top = (
    <div className="row wrap" style={{ gap: 12, marginBottom: 12 }}>
      <div className="row" style={{ minWidth: 0 }}>
        {canWrite && <Btn t="New" ic="plus" k="s" onClick={() => setDlg({ k: 'add' })} />}
        <div style={{ lineHeight: 1.25, minWidth: 0 }}>
          <a className="sm" style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => navigate('/crm/opps')}>Opportunities</a>
          <div className="b row" style={{ gap: 6 }}>{o.name}<button type="button" aria-label="Record actions" className="muted" onClick={() => toast('Duplicate, archive, print, share')}><I n="settings" /></button></div>
        </div>
      </div>
      <div className="sp" style={{ display: 'flex', justifyContent: 'center' }}>
        <div className="smart">{smart.map(([ic, t, c, k]) => <button type="button" key={t} onClick={() => (t === 'Quotations' ? navigate(`/crm/quotes?opp=${id}`) : toast(`${t}${c !== '' ? ` (${c})` : ''}`))}><span className="sico" style={{ '--ch': `var(${k})` }}><I n={ic} /></span><span><span className="sm" style={{ fontWeight: 500 }}>{t}</span>{c !== '' && <b className="num">{c}</b>}</span></button>)}</div>
      </div>
      <div className="row sm muted"><span className="num">{(idx >= 0 ? idx : 0) + 1} / {navList.length}</span><button type="button" className="ib" aria-label="Previous lead" onClick={() => rec(-1)}><I n="chevron-left" /></button><button type="button" className="ib" aria-label="Next lead" onClick={() => rec(1)}><I n="chevron-right" /></button></div>
    </div>
  );

  /* ── sections ── */
  const dis = ro;
  const phoneH = <span className="row" style={{ width: '100%' }}><Lin id="phone" type="tel" inputMode="tel" cls="num" v={o.phone} ph="+91" disabled={dis} filter={phoneChars} check={chkPhone} onBad={(m) => toast(`Phone: ${m}`)} onSave={(v) => save({ phone: v.trim() })} />{o.phone && <><button type="button" className="ib" style={{ width: 24, height: 24 }} onClick={startCall} aria-label="Call"><I n="phone" /></button><button type="button" className="ib" style={{ width: 24, height: 24 }} onClick={() => setCm('WhatsApp')} aria-label="WhatsApp"><I n="message-circle" /></button></>}</span>;
  const tags = o.tags || [];
  const sections = (
    <div className="secs">
      <Sec ic="building-2" t="Prospect" c="--c-crm">
        <Lrow label="Prospect"><span className="clip">{(co && co.name) || o.name}{gst ? ` – ${gst}` : ''}</span></Lrow>
        <Lrow label="Company Name"><span className="clip">{(co && co.name) || o.name}</span></Lrow>
        <Lrow label="Internal Reference" id="ref"><Lin id="ref" v={o.intRef} disabled={dis} onSave={(v) => save({ intRef: v })} /></Lrow>
        <Lrow label="Address" cls="laddr"><div style={{ display: 'grid', gap: 3 }}><span>{(co && co.street) || o.city}</span><span className="muted">Street 2...</span><span>{co ? [co.city, co.pin, co.state].filter(Boolean).join('   ') : ''}</span><span>India</span></div></Lrow>
        <Lrow label="Website" id="web"><Lin id="web" v={o.website} disabled={dis} ph="e.g. https://www.example.com" onSave={(v) => save({ website: v })} /></Lrow>
        <Lrow label="Language" id="lang"><Lsel id="lang" v={o.language} disabled={dis} opts={M('Language')} onSave={(v) => save({ language: v })} /></Lrow>
      </Sec>
      <Sec ic="contact" t="Contact" c="--ch-call">
        <Lrow label="Contact Name" id="contact"><Lin id="contact" v={o.contactName} disabled={dis} onSave={(v) => save({ contactName: v })} /></Lrow>
        <Lrow label="Email" id="email"><Lin id="email" type="email" v={o.email} ph="Add an email" disabled={dis} check={chkEmail} onBad={(m) => toast(`Email: ${m}`)} onSave={(v) => save({ email: v.trim() })} /></Lrow>
        <Lrow label="Job Position" id="job"><Lin id="job" v={o.jobPosition} ph="e.g. Purchase Manager" disabled={dis} onSave={(v) => save({ jobPosition: v })} /></Lrow>
        <Lrow label="Phone" id="phone">{phoneH}</Lrow>
        <Lrow label="Mobile" id="mobile"><Lin id="mobile" type="tel" inputMode="tel" v={o.mobile} ph="+91" disabled={dis} filter={phoneChars} check={chkPhone} onBad={(m) => toast(`Mobile: ${m}`)} onSave={(v) => save({ mobile: v.trim() })} /></Lrow>
      </Sec>
      <Sec ic="users" t="Sales" c="--c-svc">
        <Lrow label="Salesperson" id="owner"><Lsel id="owner" v={idOf(o.salesperson)} disabled={dis} opts={spOpts} onSave={(v) => save({ salesperson: v })} /></Lrow>
        <Lrow label="Presales Person 1" id="presales"><Lsel id="presales" v={idOf(o.presales1)} disabled={dis} opts={pre1Opts} onSave={(v) => save({ presales1: v })} /></Lrow>
        <Lrow label="Presales Person 2" id="presales2"><Lsel id="presales2" v={idOf(o.presales2)} disabled={dis} opts={pre2Opts} onSave={(v) => save({ presales2: v })} /></Lrow>
        <Lrow label="Sales Team" id="team"><Lsel id="team" v={o.salesTeam} disabled={dis} opts={M('Sales Team')} onSave={(v) => save({ salesTeam: v })} /></Lrow>
        <Lrow label="Type of Deal" id="dealType"><Lsel id="dealType" v={o.dealType} disabled={dis} opts={M('Type of Deal')} onSave={(v) => save({ dealType: v })} /></Lrow>
        <Lrow label="Deal Product or Service" id="product"><Lsel id="product" v={o.product} disabled={dis} opts={M('Deal Product or Service')} onSave={(v) => save({ product: v })} /></Lrow>
        <Lrow label="Brand" id="brand"><Lin id="brand" v={o.brand} disabled={dis} onSave={(v) => save({ brand: v })} /></Lrow>
        <Lrow label="Lead Referred By" id="referred" sub="(External Contacts)"><Lsel id="referred" v={idOf(o.referredBy)} disabled={dis} opts={activePros(o.referredBy).map((p) => [p._id, p.name])} onSave={(v) => save({ referredBy: v })} /></Lrow>
      </Sec>
      <Sec ic="tags" t="Classification" c="--ch-note">
        <div className="lf"><label>Priority</label><div className="lf-v"><span className="row" style={{ gap: 2 }}>{[1, 2, 3].map((i) => <button type="button" key={i} disabled={dis} onClick={() => save({ priority: i })} aria-label={`Priority ${PRI[i]}`} style={{ display: 'inline-flex', color: i <= stars ? '#e0a100' : 'var(--muted)', opacity: i <= stars ? 1 : 0.45 }}><I n="star" c={i <= stars ? 'fs' : ''} fill={i <= stars ? 'currentColor' : 'none'} /></button>)}</span><span className="sm muted">{PRI[stars] || ''}</span></div></div>
        <div className="lf lwrap"><label htmlFor="tagadd">Pipeline Tags</label><div className="lf-v row" style={{ gap: 4 }}>
          {tags.map((t) => <span key={t} className="chip">{t}{!dis && <button type="button" onClick={() => save({ tags: tags.filter((x) => x !== t) })} aria-label={`Remove ${t}`}><I n="x" /></button>}</span>)}
          {!dis && <select id="tagadd" className="lf-in" style={{ flex: 1, minWidth: 70 }} value="" onChange={(e) => e.target.value && save({ tags: [...tags, e.target.value] })} aria-label="Add pipeline tag"><option value="">{tags.length ? 'Add' : 'Select'}… (Tags master)</option>{M('Tags').filter((x) => !tags.includes(x)).map((x) => <option key={x}>{x}</option>)}</select>}
        </div></div>
        <Lrow label="Nature of Business" id="nature"><Lsel id="nature" v={o.nature} disabled={dis} opts={M('Nature of Business')} onSave={(v) => save({ nature: v })} /></Lrow>
        <Lrow label="Industry" id="industry"><Lsel id="industry" v={o.industry} disabled={dis} opts={M('Industry')} onSave={(v) => save({ industry: v })} /></Lrow>
        <Lrow label="Vertical" id="vertical"><Lsel id="vertical" v={(o.verticals || [])[0] || ''} disabled={dis} opts={M('Vertical')} onSave={(v) => save({ verticals: v ? [v] : [] })} /></Lrow>
        <Lrow label="Users Requirement" id="userReq"><Lsel id="userReq" v={o.userReq} disabled={dis} opts={M('User Requirement')} onSave={(v) => save({ userReq: v })} /></Lrow>
        <Lrow label="Sales Territory" id="territory"><Lsel id="territory" v={o.territory} disabled={dis} opts={M('Sales Territory')} onSave={(v) => save({ territory: v })} /></Lrow>
        <Lrow label="Lead Generated By" id="genBy" sub="(Internal Contacts)"><Lsel id="genBy" v={idOf(o.generatedBy)} disabled={dis} opts={genOpts} onSave={(v) => save({ generatedBy: v })} /></Lrow>
        <Lrow label="Source" id="src"><Lsel id="src" v={o.source} disabled={dis} opts={M('Source')} onSave={(v) => save({ source: v })} /></Lrow>
      </Sec>
      <Sec ic="sparkles" t="Opportunity fields" c="--ch-pink" full>
        <div>
          <Lrow label="Expected Revenue"><b className="num">{inr(o.expectedRevenue || 0)}</b><span className="sm muted">· edit it in the header</span></Lrow>
          <Lrow label="Expected Closing" id="close"><Lin id="close" type="date" cls="num" v={o.expectedClosing ? iso(o.expectedClosing) : ''} disabled={dis} onSave={(v) => save({ expectedClosing: v })} /></Lrow>
          <Lrow label="Unique Number"><span className="mono">{o.oppCode}</span></Lrow>
          <Lrow label="Invoice Branch" id="branch"><Lsel id="branch" v={o.invoiceBranch} disabled={dis} opts={M('Sales Team')} onSave={(v) => save({ invoiceBranch: v })} /></Lrow>
        </div>
        <div>
          <Lrow label="Stagnant Opportunity"><span className="row"><input type="checkbox" checked={!!o.stagnant} disabled={dis} onChange={(e) => save({ stagnant: e.target.checked })} /><span className="sm muted">No activity for 7+ days</span></span></Lrow>
          <Lrow label="Last Stagnant Update" id="stagDate"><Lin id="stagDate" type="date" cls="num" v={o.stagnantDate ? iso(o.stagnantDate) : ''} disabled={dis} onSave={(v) => save({ stagnantDate: v })} /></Lrow>
          <Lrow label="Sales/MIS Tag" id="mis"><Lsel id="mis" v={o.misTag} disabled={dis} opts={['New business', 'Key account', 'Dealer', 'Renewal', 'Upsell', 'Growth']} onSave={(v) => save({ misTag: v })} /></Lrow>
          <Lrow label="Lost & Won Date">{o.wonLostDate ? fdate(iso(o.wonLostDate)) : <span className="muted">Set automatically when won or lost</span>}</Lrow>
        </div>
      </Sec>
    </div>
  );

  const sz = o.sizing || {}; const sw = o.software || {};
  const panels = {
    notes: <NotesArea v={o.notes} disabled={dis} onSave={(v) => save({ notes: v })} />,
    info: (
      <div className="grid g2" style={{ gap: '0 32px' }}>
        <div><Lrow label="Source query ID" id="srcRef"><Lin id="srcRef" cls="mono" v={o.srcRef} ph="e.g. IndiaMART query ID" disabled={dis} onSave={(v) => save({ srcRef: v })} /></Lrow><Lrow label="Created on">{fdate(iso(o.createdAt))}</Lrow><Lrow label="Created by">{o.createdBy?.name || 'System'}</Lrow></div>
        <div><Lrow label="Converted from">{o.fromLead ? <a className="mono" style={{ cursor: 'pointer', color: 'var(--acc)' }} onClick={() => navigate(`/crm/leads/${o.fromLead._id}`)}>{o.fromLead.leadCode}</a> : '—'}</Lrow><Lrow label="Merged leads">{(o.mergedLeads || []).length ? <span id="od-merged" className="row wrap" style={{ gap: 6 }}>{o.mergedLeads.map((l) => <a key={l._id} className="mono" style={{ cursor: 'pointer', color: 'var(--acc)' }} title={l.name} onClick={() => navigate(`/crm/leads/${l._id}`)}>{l.leadCode}</a>)}</span> : '—'}</Lrow><Lrow label="Last updated">{fdate(iso(o.updatedAt))}</Lrow><Lrow label="Campaign">{o.campaign || '—'}</Lrow></div>
      </div>
    ),
    sizing: <><div className="grid g4" style={{ marginBottom: 12 }}>{[['stores', 'Stores'], ['counters', 'Billing counters'], ['bills', 'Bills per day'], ['peak', 'Peak hours']].map(([k, t]) => <div key={k} style={{ background: 'var(--fill)', borderRadius: 10, padding: '10px 12px' }}><label className="sm muted" htmlFor={`od-${k}`}>{t}</label><Lin id={k} cls="num" style={{ font: '600 17px var(--display)' }} v={sz[k]} ph="—" disabled={dis} onSave={(v) => save({ sizing: { ...sz, [k]: v } })} /></div>)}</div><p className="sm muted">Items and prices for this requirement are built in the quotation, from the catalogue.</p></>,
    software: <><div className="grid g2">{[['current', 'Current'], ['past', 'Past'], ['accounting', 'Accounting'], ['hardware', 'Hardware today']].map(([k, t]) => <div key={k} style={{ borderRadius: 10, padding: '10px 12px', boxShadow: 'var(--shadow)' }}><label className="sm muted" htmlFor={`od-${k}`}>{t}</label><Lin id={k} cls="b" v={sw[k]} ph="Add" disabled={dis} onSave={(v) => save({ software: { ...sw, [k]: v } })} /></div>)}</div><div className="mt"><Lrow label="Pain points" id="pains"><Lin id="pains" v={sw.pains} ph="e.g. Slow at peak hours" disabled={dis} onSave={(v) => save({ software: { ...sw, pains: v } })} /></Lrow></div></>,
  }[tab];

  const main = (
    <div className="card" data-fs="">
      <div className="row wrap" style={{ padding: 12, borderBottom: '1px solid var(--line)' }}>
        {canWrite && <>
          <Btn t="New quotation" ic="file-plus" k="p" onClick={() => navigate(`/crm/quotes/new?opp=${id}`)} />
          <Btn t="Won" ic="trophy" k="s" onClick={() => onStage('Won')} />
          <Btn t="Lost" ic="circle-x" k="s" onClick={() => setDlg({ k: 'lost' })} />
          <Btn t="Tag" ic="user-plus" k="s" onClick={() => setDlg({ k: 'tag', handover: false })} />
          <Btn t="Hand over to field" ic="map-pin" k="s" onClick={() => setDlg({ k: 'tag', handover: true })} />
        </>}
        <span className="sp" />
        <div className="stagebar">{STG.map((s, i) => <button type="button" key={s} disabled={dis || o.stage === 'Lost'} onClick={() => onStage(s)} className={i === cur ? 'on' : i < cur ? 'done' : ''}>{s}</button>)}</div>
      </div>
      {ho.status && <div style={{ margin: '16px 20px 0' }} id="od-hobox"><Note tone={ho.status === 'Accepted' ? 'good' : ho.status === 'Declined' ? 'bad' : 'warn'} ic="map-pin">
        {ho.status === 'Pending' ? <>Handed over to <b>{ho.to?.name || 'the field person'}</b>{ho.by?.name ? <> by {ho.by.name}</> : null} on {fdate(iso(ho.at))} · <b>waiting for acceptance</b></>
          : <><b>{ho.to?.name || 'The field person'}</b> {ho.status === 'Accepted' ? 'accepted' : 'declined'} the hand-over on {fdate(iso(ho.repliedAt))}{ho.note ? <> · {ho.note}</> : null}</>}
        {(hoMine || (ho.status === 'Pending' && acc.scope === 'all')) && <span className="row" style={{ gap: 6, marginTop: 6 }}>
          <Btn t="Accept" ic="check" k="p xs" onClick={() => run(() => crmApi.oppHandoverReply(id, true, ''), 'Hand-over accepted. The owner has been told')} />
          <Btn t="Decline" ic="x" k="s xs" onClick={() => { const r = window.prompt('Reason for declining (optional)') ; if (r !== null) run(() => crmApi.oppHandoverReply(id, false, r), 'Hand-over declined. The owner has been told'); }} />
        </span>}
      </Note></div>}
      {o.stage === 'Lost' && <div style={{ margin: '16px 20px 0' }}><Note tone="bad" ic="circle-x"><b>Lost</b> · {o.lostReason}{o.lostRemarks ? ` · ${o.lostRemarks}` : ''} {canWrite && <button type="button" className="btn s xs" style={{ marginLeft: 8 }} onClick={() => run(() => crmApi.oppRestore(id), 'Opportunity restored')}>Restore</button>}</Note></div>}
      <div className="hero">
        <div className="row wrap" style={{ gap: 8, marginBottom: 6 }}><Pill t={o.stage} tone={STONE[o.stage]} />{src(o.source)}<span className="mono">{o.oppCode}</span><span className="sp" /><span className="row" style={{ gap: 2 }}>{[1, 2, 3].map((i) => <span key={i} style={{ color: i <= stars ? '#e0a100' : 'var(--muted)', opacity: i <= stars ? 1 : 0.35 }}><I n="star" /></span>)}</span></div>
        <label htmlFor="od-name" className="sm muted" style={{ position: 'absolute', left: -9999 }}>Opportunity name</label>
        <Lin id="name" cls="title-in" v={o.name} disabled={dis} onSave={(v) => (v.trim() ? save({ name: v }) : toast('Opportunity name is required'))} />
        <div className="hstats">
          <div className="hstat" style={{ '--ch': 'var(--ch-call)' }}><label htmlFor="od-val">Expected revenue</label><div className="row" style={{ gap: 4 }}><span className="hv">₹</span><Lin id="val" cls="num hv" inputMode="numeric" style={{ width: 130, height: 28 }} v={(o.expectedRevenue || 0).toLocaleString('en-IN')} disabled={dis} filter={(x) => x.replace(/[^\d,.₹\s]/g, '')} check={chkMoney} onBad={(m) => toast(`Expected revenue: ${m}`)} onSave={(v) => save({ expectedRevenue: money(v) })} /></div></div>
          <div className="hstat" style={{ '--ch': 'var(--c-crm)' }}><span className="lb">Probability</span><div className="row" style={{ gap: 8 }}><span className="hv num">{pr}%</span><div className="sp" style={{ minWidth: 70 }}><Bar p={pr} /></div></div></div>
          <div className="hstat" style={{ '--ch': 'var(--c-svc)' }}><span className="lb">Salesperson</span><div className="row" style={{ gap: 7, height: 28 }}><Av n={owner} /><b style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{owner}</b></div></div>
          <div className="hstat" style={{ '--ch': 'var(--ch-act)' }}><span className="lb">Next step</span><div className="row" style={{ height: 28, whiteSpace: 'nowrap', overflow: 'hidden' }}>{pl.length ? <><b>{pl[0].type}</b><span className="sm muted">{fdate(pl[0].d)}</span></> : <span className="sm" style={{ color: 'var(--warn)', fontWeight: 600 }}>Nothing planned</span>}</div></div>
        </div>
      </div>
      {sections}
      <div style={{ borderTop: '1px solid var(--line)', marginTop: 8 }}>
        <div className="row" style={{ gap: 4, padding: '8px 16px 0', overflowX: 'auto' }}>{[['notes', 'Internal Notes'], ['info', 'More Info'], ['sizing', 'Sizing'], ['software', 'Software Current and Past']].map(([k, t]) => <button type="button" key={k} className={`lf-tab ${k === tab ? 'on' : ''}`} onClick={() => setTab(k)}>{t}</button>)}</div>
        <div style={{ padding: '12px 16px 16px' }}>{panels}</div>
      </div>
    </div>
  );

  const fol = [owner, ...(o.followers || []).map((f) => f.name)].filter((x, i, a) => x && x !== 'Unassigned' && a.indexOf(x) === i);
  const side = (
    <div className="grid" data-fs="" style={{ alignContent: 'start' }}>
      <ActStatusCard rec={o} canWrite={canWrite} onPick={(v) => save({ actStatus: v })} onSchedule={() => setDlg({ k: 'sched' })} />
      <OppComm n={o} cm={cm} setCm={setCm} ro={ro} acts={acts} users={users} meName={meName} onCall={startCall} toast={toast}
        onLog={log} onSched={(t) => setDlg({ k: 'sched', type: t })}
        onPlan={(b) => run(() => crmApi.oppAddActivity(id, b), `${b.type} scheduled. The owner gets a reminder`)} />
      <Card t="Timeline" act={<span className="row sm muted" style={{ gap: 10 }}><span className="row" style={{ gap: 3 }}><I n="paperclip" />0</span><span className="row" style={{ gap: 3, color: 'var(--good)' }}><I n="check" />Following</span></span>}>
        <div style={{ marginBottom: 10, overflowX: 'auto' }}><div className="seg">{['All', 'Calls', 'Messages', 'Notes', 'Changes'].map((k) => <button type="button" key={k} className={ff === k ? 'on' : ''} onClick={() => setFf(k)}>{k}</button>)}</div></div>
        <div className="row sm b muted" style={{ marginBottom: 4 }}>Planned activities <Pill t={pl.length} tone="warn" /></div>
        {pl.length ? pl.map((p) => (
          <div key={p._id} className="row" style={{ padding: '6px 0', alignItems: 'flex-start' }}>
            <span className="av"><I n={AICON[p.type] || 'calendar'} /></span>
            <div className="sp"><b>{p.type}</b> · {p.summary}<div className="sm" style={{ color: p.d < T ? 'var(--bad)' : 'var(--muted)' }}>{p.d === T ? 'Today' : fdate(p.d)} · {p.assignedTo?.name || ''}</div></div>
            {canWrite && <button type="button" className="ib" style={{ width: 24, height: 24 }} aria-label="Mark done" onClick={() => run(() => crmApi.oppDoneActivity(id, p._id), 'Activity marked done')}><I n="check" /></button>}
          </div>
        )) : <div className="sm muted" style={{ paddingBottom: 6 }}>Nothing planned. Use the Activity tab to schedule a call, meeting or demo.</div>}
        <Feed acts={acts.filter((x) => ff === 'All' || (LFM[ff] || []).includes(x.kind))} />
      </Card>
      <Card t="Who can see this lead">
        <div className="grid" style={{ gap: 8 }}>
          {fol.map((x) => <div key={x} className="row"><Av n={x} /><span>{x}</span><span className="sp" /><Pill t={x === owner ? 'Owner' : 'Tagged'} tone={x === owner ? 'info' : 'vio'} /></div>)}
          <p className="sm muted">Managers and admins can always open it.</p>
        </div>
      </Card>
    </div>
  );

  return (
    <div className="fitroot">
      {top}
      <div className="grid g12" style={{ gridTemplateColumns: 'minmax(0,1fr) 400px', alignItems: 'start' }}>{main}{side}</div>
      {call && <div id="call"><div className="cw"><div className="row"><span className="av lg" style={{ background: 'rgba(80,200,140,.2)', color: '#7be0ae' }}><I n="phone-call" /></span><div className="sp"><b>{call.n}</b><div className="sm" style={{ opacity: 0.65 }}>Calling from your phone</div></div><span className="num" style={{ fontFamily: 'var(--mono)' }}>{fmtS(call.sec)}</span></div><CallEnd onEnd={endCall} /></div></div>}
      {dlg?.k === 'add' && <AddLeadDrawer meName={meName} onClose={() => setDlg(null)} onSaved={(x) => { setDlg(null); navigate(`/crm/opps/${x._id}`); }} />}
      {dlg?.k === 'sched' && <SchedDlg lead={o} type={dlg.type} onClose={() => setDlg(null)} onSave={async (b, mode) => { const x = await run(() => crmApi.oppAddActivity(id, b), mode === 'plan' ? `${b.type} scheduled` : `${b.type} marked as done`); if (x) setDlg(mode === 'next' ? { k: 'sched' } : null); }} />}
      {dlg?.k === 'mail' && <MailDlg lead={o} toast={toast} onClose={() => setDlg(null)} onSend={async (b) => { if (!o.email) { toast('No email address yet'); return; } if (await log(b, 'Email saved to the opportunity')) setDlg(null); }} />}
      {dlg?.k === 'won' && <WonDlg rev={o.expectedRevenue || 0} toast={toast} onClose={() => setDlg(null)} onSave={async (b) => { if (await run(() => crmApi.updateOpp(id, { stage: 'Won', expectedRevenue: b.revenue }), 'Marked as Won. Revenue and closing date saved')) setDlg(null); }} />}
      {dlg?.k === 'lost' && <LostDrawer M={M} toast={toast} onClose={() => setDlg(null)} onSave={async (b) => { if (await run(() => crmApi.oppLost(id, b), 'Opportunity marked as lost')) setDlg(null); }} />}
      {dlg?.k === 'tag' && <TagDlg users={tagUsers} handover={dlg.handover} onClose={() => setDlg(null)} onPick={async (uid, nm) => { if (await run(() => crmApi.oppTag(id, uid, dlg.handover), dlg.handover ? `Handed over to ${nm}. Both names stay on the lead` : `${nm} can now see this lead in full`)) setDlg(null); }} />}
    </div>
  );
};

/* Won (requirement doc): update the final revenue and the actual deal closing date */
// Won: the closing date is always the day the deal is won (today), so it cannot be back-dated
export const WonDlg = ({ rev, onClose, onSave, toast }) => {
  const [r, setR] = useState(String(rev || ''));
  const ok = () => { if (chkMoney(r)) { toast('Revenue: enter numbers only, for example 45000'); return; } onSave({ revenue: money(r) }); };
  return (
    <Dlg title="Mark as Won" size="sm" onClose={onClose} foot={<><OB t="Mark as Won" cls="p" onClick={ok} /><OB t="Cancel" onClick={onClose} /></>}>
      <Ofr label="Revenue (₹)" id="wr"><input className="oin num" id="od-wr" inputMode="numeric" value={r} onChange={(e) => setR(e.target.value.replace(/[^\d,.]/g, ''))} placeholder="Final deal value" /></Ofr>
      <Ofr label="Actual Closing Date" id="wd"><span className="oro" id="od-wd">{fdate(TODAY())} (today)</span></Ofr>
      <p className="ohint" style={{ margin: '8px 0 0' }}>The stage moves to Won and today is saved as the Lost & Won Date.</p>
    </Dlg>
  );
};

/* Mark Lost side panel (mockup lostAsk) */
const LostDrawer = ({ M, toast, onClose, onSave }) => {
  const [r, setR] = useState(''); const [m, setM] = useState(''); const [n, setN] = useState('');
  return (
    <Drawer title="Mark Lost" sub="The lost reason is required. It feeds the win and loss report." onClose={onClose}
      foot={<><Btn t="Cancel" k="s" onClick={onClose} /><Btn t="Mark as Lost" ic="circle-x" k="d" onClick={() => (r ? onSave({ reason: r, remarks: m, closingNote: n }) : toast('Lost Reason is required'))} /></>}>
      <label className="f"><span>Lost Reason</span><select className="field" value={r} onChange={(e) => setR(e.target.value)}><option value="" />{M('Lost Reasons').map((x) => <option key={x}>{x}</option>)}</select></label>
      <label className="f" style={{ marginTop: 12 }}><span>Remarks</span><input className="field" value={m} onChange={(e) => setM(e.target.value)} /></label>
      <label className="f" style={{ marginTop: 12 }}><span>Closing Note</span><textarea className="field" rows={4} placeholder="What went wrong?" value={n} onChange={(e) => setN(e.target.value)} /></label>
    </Drawer>
  );
};

/* Tag / Hand over to field: pick the teammate */
const TagDlg = ({ users, handover, onClose, onPick }) => {
  const [u, setU] = useState('');
  return (
    <Dlg title={handover ? 'Hand over to field' : 'Tag a teammate'} size="sm" onClose={onClose} foot={<><OB t={handover ? 'Hand over' : 'Tag'} cls="p" onClick={() => { const x = users.find((y) => y._id === u); if (x) onPick(u, x.name); }} /><OB t="Cancel" onClick={onClose} /></>}>
      <Ofr label={handover ? 'Field person' : 'Teammate'} id="tg"><select className="oin" id="od-tg" value={u} onChange={(e) => setU(e.target.value)}><option value="" />{users.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}</select></Ofr>
      <p className="ohint" style={{ margin: '8px 0 0' }}>{handover ? 'The field person closes the deal. The salesperson stays on it as the generating associate for the incentive split.' : 'A tagged teammate gets full access to this opportunity.'}</p>
    </Dlg>
  );
};

export default CrmOppPage;
