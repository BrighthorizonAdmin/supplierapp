// Buvvas CRM — one lead (port of the mockup's V['crm-lead'] with ldComm and ldTimeline). Every field saves when it changes.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PhoneCC from '../ui/PhoneCC';
import { useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { I, Pill, Av, Btn, Card, Seg, Note, Bar, Html, fdate, ftime, fdt, notStartedMin, iso, TODAY, useToast, usePop } from '../ui/kit';
import { SchedDlg, schedMsg, LostDlg, InterestedFirstDlg, ConvertDlg, MailDlg, SmsDlg, ProspectDlg, TPLM } from '../ui/LeadDialogs';
import { SearchMoreDlg } from '../ui/SearchMore';
import CityInput from '../ui/CityInput';
import { mailLink, openOut } from '../ui/outbox';
import { Lin, Lsel, Lm2o, Lrow, SourceField, AutoSel, Lsec, Lchips, Feed, Comm, CallEnd, NotesArea, AICON, LFM, fmtS } from '../ui/LeadParts';
import { useCrm } from '../store/CrmStore';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi, errMsg, isQuietError, phoneOk, emailOk, PHONE_HINT, EMAIL_HINT } from '../crmApi';
import { useCrmAccess } from '../crmAccess';
import { LST, PRI, odList } from '../store/leadModel';

const idOf = (v) => (v && typeof v === 'object' ? v._id : v || '');
const LEAD_DRAFT = 'crm.leadDraft'; // a new lead being typed survives a page refresh
const CONTACT_KEYS = ['contactName', 'title', 'jobPosition', 'email', 'phone', 'mobile']; // the Contact card
const ADDR_KEYS = ['street', 'street2', 'city', 'pin', 'state', 'country'];
const addrOf = (x) => Object.fromEntries(ADDR_KEYS.map((k) => [k, (x && x[k]) || '']));
const chkEmail = (x) => (emailOk(x) ? '' : EMAIL_HINT);
// Mobile 1 / Mobile 2: stored as phone / landline on a prospect, phone / mobile on a lead. The second number is never a repeat of the first
const otherNo = (one, ...list) => { const k = (x) => String(x || '').replace(/\D/g, '').slice(-10); return list.find((x) => x && k(x) !== k(one)) || ''; };
// what a prospect puts in the lead's Contact section (same rule as the server): an individual itself, else the company's default contact (else the first)
export const contactFromProspect = (p, prospects) => {
  if (!p) return {};
  if (p.type === 'Individual') { const co = prospects.find((x) => x._id === idOf(p.company)) || {}; return { contactName: p.name, title: p.title, jobPosition: p.job, email: p.email, phone: p.phone || p.landline, mobile: otherNo(p.phone || p.landline, p.landline), ...addrOf(p.city || !co._id ? p : co), website: p.website || co.website }; }
  const cs = (p.contacts || []).filter((c) => !c.kind || c.kind === 'Contact');
  const c = cs.find((x) => x.isDefault) || cs[0] || {};
  const one = c.phone || p.phone || p.landline;
  return { contactName: c.name, title: c.title, jobPosition: c.job, email: c.email || p.email, phone: one, mobile: otherNo(one, c.mobile, p.phone, p.landline), ...addrOf(p), website: p.website };
};
// City on the lead: the whole City master in the dropdown; picking a city saves it with its state, typing a new one saves on leaving the box
const LeadCity = ({ v, onSave, disabled }) => {
  const [x, setX] = useState(v || '');
  const sent = useRef(v || ''); // last city saved, so leaving the box after a pick does not save it twice
  useEffect(() => { setX(v || ''); sent.current = v || ''; }, [v]);
  const put = (c, st) => { if (c === sent.current) return; sent.current = c; onSave(c, st); };
  return (
    <CityInput id="od-city" cls="lf-in" value={x} disabled={disabled}
      onChange={(c, st) => { setX(c); if (st) put(c, st); }}
      onBlur={() => put(x.trim(), '')} />
  );
};
const CrmLeadPage = () => {
  const { id } = useParams();
  const isNew = id === 'new';
  const navigate = useNavigate();
  const toast = useToast();
  const acc = useCrmAccess();
  const canWrite = acc.can('leads', 'write');
  const authUser = useSelector((s) => s.auth.user);
  const meName = authUser?.name || '';
  const { leads, nl, putLead, reloadLeads, putOpp, M, users, prospects, setProspects, masters, people, presalesFor, activePros } = useCrm();
  const [lead, setLead] = useState(null);
  const [tab, setTab] = useState('notes');
  const [cm, setCm] = useState('Call');
  const [ff, setFf] = useState('All');
  const [dlg, setDlg] = useState(null);
  const [draftAct, setDraftAct] = useState(null); // first activity on a new lead (the Next activity card was removed on request)
  const [pop, setPop, togglePop] = usePop();
  const [similar, setSimilar] = useState([]);
  const [call, setCall] = useState(null);
  const callT = useRef(null);
  const lastIdx = useRef(0); // place in the list, kept when the lead leaves it
  useCrmPage('Lead', 'f');

  const fail = useCallback((e) => { if (!isQuietError(e)) toast(errMsg(e)); }, [toast]);

  useEffect(() => {
    setDlg(null); setCall(null); setDraftAct(null);
    if (isNew) {
      const me = users.find((u) => u.name === meName);
      crmApi.nextLeadCode().then((c) => setLead((l) => (l && l.draft ? { ...l, previewCode: c } : l))).catch(() => {});
      let kept = null;
      try { kept = JSON.parse(localStorage.getItem(LEAD_DRAFT) || 'null'); } catch { kept = null; }
      setLead({ name: '', stage: 'Raw', probability: 0, dealType: 'Suspect', language: 'English', priority: 0, tags: [], verticals: [], source: 'Inbound Enquiry', salesperson: me ? me._id : '', salesTeam: me ? (masters.salespersonTeams[me._id] || '') : '', sizing: {}, software: {}, ...(kept || {}), ...(!acc.canAssign ? { salesperson: authUser?._id || authUser?.id || '', salesTeam: masters.salespersonTeams[authUser?._id || authUser?.id] || '' } : {}), timeline: [], activities: [], draft: true, restored: !!kept });
      return;
    }
    setLead(null);
    crmApi.lead(id).then(setLead).catch((e) => { fail(e); navigate('/crm/leads'); });
    crmApi.similar(id).then(setSimilar).catch(() => setSimilar([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isNew]);

  useEffect(() => () => clearInterval(callT.current), []);
  // keep a new (unsaved) lead in this browser while it is typed; cleared on Save or Discard
  useEffect(() => {
    if (!lead || !lead.draft) return undefined;
    const t = setTimeout(() => {
      const { timeline, activities, draft, previewCode, restored, ...keep } = lead;
      const typed = Object.entries(keep).some(([k, v]) => !['stage', 'probability', 'dealType', 'language', 'priority', 'source', 'salesperson', 'salesTeam'].includes(k) && (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : v));
      try { if (typed) localStorage.setItem(LEAD_DRAFT, JSON.stringify(keep)); } catch { /* storage full */ }
    }, 300);
    return () => clearTimeout(t);
  }, [lead]);
  const dropDraft = () => { try { localStorage.removeItem(LEAD_DRAFT); } catch { /* ignore */ } };

  const apply = (l) => { setLead(l); putLead(l); };
  const save = (patch) => {
    if (lead.draft) { setLead((l) => ({ ...l, ...patch })); return; }
    setLead((l) => ({ ...l, ...patch }));
    crmApi.updateLead(lead._id, patch).then(apply).catch((e) => { fail(e); crmApi.lead(lead._id).then(setLead).catch(() => {}); });
  };
  const run = async (fn, msg) => { try { const l = await fn(); apply(l); if (msg) toast(msg); return l; } catch (e) { fail(e); return null; } };

  const nav = useMemo(() => odList(leads, nl, meName), [leads, nl, meName]);

  const prospectObj = useMemo(() => { if (!lead) return null; const pid = idOf(lead.prospect); return prospects.find((p) => p._id === pid) || (typeof lead.prospect === 'object' ? lead.prospect : null); }, [lead, prospects]);
  const co = useMemo(() => { if (!prospectObj) return null; if (prospectObj.type === 'Company') return prospectObj; const cid = idOf(prospectObj.company); return prospects.find((p) => p._id === cid) || (typeof prospectObj.company === 'object' ? prospectObj.company : null); }, [prospectObj, prospects]);

  if (!lead) return <div className="empty">Loading…</div>;

  const n = lead;
  const ro = !canWrite;
  const idx = nav.findIndex((x) => x._id === n._id);
  if (idx >= 0) lastIdx.current = idx;
  // a lead that left the list (for example just marked lost) can still move on to the other leads
  const navList = idx >= 0 || !nav.length ? (idx >= 0 ? nav : [n]) : nav;
  const cur = LST.indexOf(n.stage);
  const acts = n.timeline || [];
  const plan = (n.activities || []).map((a) => ({ ...a, d: iso(a.due) }));
  const nCalls = acts.filter((x) => x.kind === 'call').length;
  const nMsg = acts.filter((x) => ['mail', 'sms', 'wa'].includes(x.kind)).length;
  const uo = (list) => list.map((u) => [u._id, u.name]);
  const spOpts = uo(people('salesperson', n.salesperson));
  const pre1Opts = uo(presalesFor(n, 'presales1', 'presales2'));
  const pre2Opts = uo(presalesFor(n, 'presales2', 'presales1'));
  const genOpts = uo(people('generatedBy', n.generatedBy));
  const proOpts = activePros(n.prospect).map((p) => [p._id, p.name + (p.gstin ? ` – ${p.gstin}` : '') + (p.active === false ? ' (inactive)' : '')]);
  const T = TODAY();

  // what changes on the lead when its prospect changes (same rule as the server, fillFromProspect).
  // First prospect: only empty fields fill. mode 'swap' (another prospect chosen): the new prospect's details replace the lead's,
  // a full contact or address as a whole. mode 'edit' (pencil): whatever was changed on the prospect changes on the lead.
  const contactPatch = (nw, old, mode) => {
    const out = {};
    const whole = mode === 'swap' ? [...(nw.contactName && (nw.phone || nw.mobile || nw.email) ? CONTACT_KEYS : []), ...(nw.city || nw.street || nw.pin ? ADDR_KEYS : [])] : [];
    [...CONTACT_KEYS, ...ADDR_KEYS, 'website'].forEach((k) => {
      const fromOld = !!(old[k] && n[k] && String(n[k]) === String(old[k]));
      const take = mode === 'swap' || (mode === 'edit' && String(nw[k] || '') !== String(old[k] || ''));
      if (nw[k] && (!n[k] || fromOld || take)) { if (String(nw[k]) !== String(n[k] || '')) out[k] = nw[k]; } else if (!nw[k] && n[k] && (fromOld || whole.includes(k))) out[k] = '';
    });
    return out;
  };
  const onProspect = (v, list = prospects) => {
    const p = list.find((x) => x._id === v);
    const oldP = idOf(lead.prospect) && idOf(lead.prospect) !== v ? list.find((x) => x._id === idOf(lead.prospect)) : null;
    save({ prospect: v, ...(lead.draft && p ? contactPatch(contactFromProspect(p, list), oldP ? contactFromProspect(oldP, list) : {}, oldP ? 'swap' : '') : {}) }); // a saved lead: the server does it
  };
  // after the prospect is edited (pencil), the lead's Contact card picks up the changes
  const syncContact = (p, before, list) => {
    if (idOf(n.prospect) !== p._id) return false;
    const cp = contactPatch(contactFromProspect(p, list), contactFromProspect(before, prospects), 'edit');
    if (!Object.keys(cp).length) return false;
    save(cp);
    return true;
  };
  // the prospect window opened from a lead starts with the lead's details
  const prefill = {
    name: n.name || '', phone: n.phone || n.mobile || '', landline: otherNo(n.phone || n.mobile, n.mobile), email: n.email || '', website: n.website || '', city: n.city || '', state: n.state || '',
    contacts: n.contactName ? [{ kind: 'Contact', name: n.contactName, title: n.title || '', job: n.jobPosition || '', email: n.email || '', phone: n.phone || '', mobile: n.mobile || '', isDefault: true }] : [],
  };
  const onSp = (v) => {
    const team = masters.salespersonTeams[v] || '';
    save(lead.draft ? { salesperson: v, salesTeam: team } : { salesperson: v });
    if (v && team) toast(`Sales Team filled automatically: ${team}`);
  };
  const onStage = (s) => {
    if (n.stage === s) return;
    const patch = { stage: s };
    if (lead.draft && s === 'Interested') { patch.dealType = 'Prospect'; if ((n.probability || 0) < 40) patch.probability = 40; }
    save(patch); toast(`Stage saved: ${s}`);
  };
  const onStar = (v) => save({ priority: n.priority === v ? v - 1 : v });

  const saveDraft = async () => {
    if (!n.name.trim()) { toast('Lead Name is required'); document.getElementById('od-name')?.focus(); return null; }
    try {
      const body = { ...n };
      ['prospect', 'referredBy', 'partner', 'salesperson', 'presales1', 'presales2', 'generatedBy'].forEach((k) => { body[k] = idOf(body[k]); });
      ['timeline', 'activities', 'draft', 'previewCode', 'restored'].forEach((k) => delete body[k]);
      if (!phoneOk(body.phone) || !phoneOk(body.mobile)) { toast(`Mobile 1 / Mobile 2: ${PHONE_HINT}`); return null; }
      if (!emailOk(body.email)) { toast(`Email: ${EMAIL_HINT}`); return null; }
      let l = await crmApi.createLead(body);
      dropDraft();
      if (draftAct && draftAct.type) l = await crmApi.addActivity(l._id, { type: draftAct.type, summary: draftAct.summary, due: new Date(`${draftAct.due}T09:00:00`).toISOString(), assignedTo: body.salesperson || undefined, mode: 'plan' });
      putLead(l); toast('Lead saved'); navigate(`/crm/leads/${l._id}`, { replace: true });
      return l;
    } catch (e) { fail(e); return null; }
  };
  const convert = async () => {
    if (n.draft) { const l = await saveDraft(); if (!l) { toast('Type a Lead Name first (top of the form), then click Convert to Opportunity'); } return; }
    if (n.stage !== 'Interested') { setDlg({ k: 'interested' }); return; }
    setDlg({ k: 'convert' });
  };
  const gear = (a) => {
    setPop(null);
    if (n.draft && a !== 'Add Properties') { toast('Save the lead first, then use this action'); return; }
    if (a === 'Archive' || a === 'Unarchive') run(() => crmApi.archive(n._id, a === 'Archive'), `Lead ${a.toLowerCase()}d`);
    else if (a === 'Duplicate') crmApi.duplicate(n._id).then((l) => { putLead(l); navigate(`/crm/leads/${l._id}`); toast('Lead duplicated. You are now on the copy'); }).catch(fail);
    else if (a === 'Merge Leads') run(() => crmApi.merge(n._id), 'Similar leads merged into this one').then(() => reloadLeads());
    else if (a === 'Add Properties') toast('Add Properties: admin adds a custom field (for example "Number of branches") to every lead');
    else if (a === 'Mark Lost') setDlg({ k: 'lost' });
    else if (a === 'Send SMS Text Message') setDlg({ k: 'sms' });
    else if (a === 'Send email') setDlg({ k: 'mail' });
  };
  const rec = (d) => {
    if (!navList.length) return;
    const i = navList.findIndex((x) => x._id === n._id);
    const j = i >= 0 ? i + d : (d > 0 ? Math.min(lastIdx.current, navList.length - 1) : lastIdx.current - 1); // left the list: next = the lead now in its place
    const nx = navList[(j + navList.length) % navList.length]; if (nx && nx._id) navigate(`/crm/leads/${nx._id}`); };
  const log = (body, msg) => run(() => crmApi.addTimeline(n._id, body), msg);
  const startCall = () => {
    const ph = n.phone || n.mobile;
    if (ph) window.open(`tel:${ph.replace(/\s/g, '')}`, '_self');
    setCall({ n: n.contactName || n.name, sec: 0 });
    clearInterval(callT.current);
    callT.current = setInterval(() => setCall((c) => (c ? { ...c, sec: c.sec + 1 } : c)), 1000);
  };
  const endCall = (outcome) => { clearInterval(callT.current); const c = call; setCall(null); log({ kind: 'call', outcome, duration: fmtS(c.sec), text: '' }, 'Call ended. Duration and outcome saved'); };

  /* ── top strip ── */
  const smart = [['calendar', 'Planned activities', plan.length, '--ch-act', () => toast('Planned activities are listed in the Timeline on the right')],
    ['star', 'Similar leads', similar.length, '--c-svc', () => navigate(`/crm/leads/${n._id}/similar`)],
    ['phone', 'Calls', nCalls, '--ch-call', () => toast('Calls are listed in the Timeline on the right')],
    ['mail', 'Messages', nMsg, '--ch-mail', () => toast('Emails and SMS are listed in the Timeline on the right')]];
  const top = (
    <div className="row wrap" style={{ gap: 12, marginBottom: 12 }}>
      <div className="row" style={{ minWidth: 0 }}>
        {canWrite && <Btn t="New" ic="plus" k="s" onClick={() => navigate('/crm/leads/new')} />}
        <div style={{ lineHeight: 1.25, minWidth: 0 }}>
          <a className="sm" style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => navigate('/crm/leads')}>Leads</a>
          <div className="b row" style={{ gap: 6 }}>{n.draft ? 'New' : n.name}
            {canWrite && (
              <div className="rel" data-pop>
                <button type="button" className="muted" style={{ display: 'inline-flex' }} onClick={() => togglePop('rg')} aria-label="Actions" title="Actions"><I n="settings" /></button>
                {pop === 'rg' && (
                  <div className="odrop" style={{ top: 26, left: 0, minWidth: 220 }}>
                    {[[n.archived ? 'Unarchive' : 'Archive', 'archive'], ['Duplicate', 'copy'], ['Merge Leads', 'merge'], ['Add Properties', 'settings-2']].filter(([l]) => !/rchive|Merge/.test(l) || acc.can('leads', 'archive')).map(([l, ic]) => <button type="button" key={l} className="omi" onClick={() => gear(l)}><I n={ic} />{l}</button>)}
                    <div className="osep" />
                    {[['Mark Lost', 'circle-x'], ['Send SMS Text Message', 'message-square'], ['Send email', 'mail']].map(([l, ic]) => <button type="button" key={l} className="omi" onClick={() => gear(l)}><I n={ic} />{l}</button>)}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="sp" style={{ display: 'flex', justifyContent: 'center' }}>
        {!n.draft && <div className="smart">{smart.map(([ic, t, c, k, f]) => <button type="button" key={t} onClick={f}><span className="sico" style={{ '--ch': `var(${k})` }}><I n={ic} /></span><span><span className="sm" style={{ fontWeight: 500 }}>{t}</span><b className="num">{c}</b></span></button>)}</div>}
      </div>
      {n.draft
        ? <div className="row"><Btn t="Discard" ic="x" k="s" onClick={() => { dropDraft(); navigate('/crm/leads'); }} /><Btn t="Save" ic="check" k="p" onClick={saveDraft} /></div>
        : <div className="row sm muted"><span className="num">{idx >= 0 ? idx + 1 : '–'} / {navList.length}</span><button type="button" className="ib" aria-label="Previous lead" onClick={() => rec(-1)}><I n="chevron-left" /></button><button type="button" className="ib" aria-label="Next lead" onClick={() => rec(1)}><I n="chevron-right" /></button></div>}
    </div>
  );

  /* ── main card ── */
  const acts1 = n.lost
    ? canWrite && <Btn t="Restore" ic="rotate-ccw" k="p" onClick={() => run(() => crmApi.restore(n._id), 'Lead restored')} />
    : canWrite && <>{acc.can('opps', 'write') && <Btn t="Convert to Opportunity" ic="arrow-right-left" k="p" onClick={convert} />}<Btn t="Lost" ic="circle-x" k="s" onClick={() => (n.draft ? toast('Save the lead first') : setDlg({ k: 'lost' }))} /></>;
  // Address: typed on the lead (saved on each field). Until it is typed, the prospect's address is shown.
  const av = (k) => n[k] || (co && co[k]) || '';
  const dis = ro;
  const stOpts = M('State');
  const addrH = (
    <div style={{ display: 'grid', gap: 3, width: '100%', minWidth: 0 }}>
      <Lin id="street" v={av('street')} disabled={dis} ph="Street..." onSave={(v) => save({ street: v })} />
      <Lin id="street2" v={av('street2')} disabled={dis} ph="Street 2..." onSave={(v) => save({ street2: v })} />
      <LeadCity v={av('city')} disabled={dis} onSave={(c, st) => save(st ? { city: c, state: st } : { city: c })} />
      <div style={{ display: 'grid', gridTemplateColumns: '.8fr 1.2fr', gap: 8, alignItems: 'center' }}>
        <Lin id="pin" v={av('pin')} disabled={dis} ph="ZIP" inputMode="numeric" filter={(x) => x.replace(/\D/g, '').slice(0, 6)} onSave={(v) => save({ pin: v })} />
        <Lsel id="state" v={av('state')} disabled={dis} opts={stOpts} ph="State" onSave={(v) => save({ state: v })} />
      </div>
      <Lin id="country" v={av('country') || 'India'} disabled={dis} ph="Country" onSave={(v) => save({ country: v })} />
    </div>
  );
  const sections = (
    <div className="secs">
      <Lsec ic="building-2" t="Prospect" c="--c-crm">
        <Lrow label="Prospect" id="prospect"><Lm2o id="prospect" v={idOf(n.prospect)} opts={proOpts} disabled={dis} onSave={onProspect} onMore={() => setDlg({ k: 'more', f: 'prospect' })} onCreate={() => setDlg({ k: 'prospect', target: 'prospect' })} />{prospectObj && canWrite && <button type="button" className="ib" style={{ width: 24, height: 24 }} title="Edit prospect" aria-label="Edit prospect" onClick={() => setDlg({ k: 'prospect', target: 'prospect', p: prospectObj })}><I n="pencil" /></button>}</Lrow>
        <Lrow label="Company Name">{co ? <span className="clip">{co.name}</span> : <span className="muted">Fills from the Prospect</span>}</Lrow>
        <Lrow label="Internal Reference" id="intRef"><Lin id="intRef" v={n.intRef} disabled={dis} onSave={(v) => save({ intRef: v })} /></Lrow>
        <Lrow label="Address" cls="laddr">{addrH}</Lrow>
        <Lrow label="Website" id="web"><Lin id="web" v={n.website} disabled={dis} ph="e.g. https://www.example.com" onSave={(v) => save({ website: v })} /></Lrow>
        <Lrow label="Language" id="lang"><Lsel id="lang" v={n.language} disabled={dis} opts={M('Language')} onSave={(v) => save({ language: v })} /></Lrow>
      </Lsec>
      <Lsec ic="contact" t="Contact" c="--ch-call">
        <Lrow label="Contact Name" id="contact">
          <Lin id="contact" v={n.contactName} disabled={dis} onSave={(v) => save({ contactName: v })} />
          <select className="lf-in" style={{ flex: '0 0 96px', minWidth: 0 }} id="od-title" aria-label="Title" value={n.title || ''} disabled={dis} onChange={(e) => save({ title: e.target.value })}><option value="">Title</option>{M('Title').map((t) => <option key={t}>{t}</option>)}</select>
        </Lrow>
        <Lrow label="Email" id="email"><Lin id="email" type="email" v={n.email} disabled={dis} check={chkEmail} onBad={(m) => toast(`Email: ${m}`)} onSave={(v) => save({ email: v.trim() })} /></Lrow>
        <Lrow label="Job Position" id="job"><Lin id="job" v={n.jobPosition} disabled={dis} onSave={(v) => save({ jobPosition: v })} /></Lrow>
        <Lrow label="Mobile 1" id="phone">
          <PhoneCC id="od-phone" cls="lf-in num" value={n.phone} disabled={dis} onSave={(v) => { if (!phoneOk(v)) { toast(`Mobile 1: ${PHONE_HINT}`); return; } save({ phone: v }); }} />
          {n.phone && !n.draft && <><button type="button" className="ib" style={{ width: 24, height: 24 }} onClick={startCall} aria-label="Call"><I n="phone" /></button><button type="button" className="ib" style={{ width: 24, height: 24 }} onClick={() => setDlg({ k: 'sms' })} aria-label="Send SMS"><I n="message-square" /></button></>}
        </Lrow>
        <Lrow label="Mobile 2" id="mobile"><PhoneCC id="od-mobile" cls="lf-in num" value={n.mobile} disabled={dis} onSave={(v) => { if (!phoneOk(v)) { toast(`Mobile 2: ${PHONE_HINT}`); return; } save({ mobile: v }); }} /></Lrow>
      </Lsec>
      <Lsec ic="users" t="Sales" c="--c-svc">
        <Lrow label="Salesperson" id="sp"><Lm2o id="sp" v={idOf(n.salesperson)} opts={spOpts} disabled={dis || !acc.canAssign} onSave={onSp} onMore={() => setDlg({ k: 'more', f: 'salesperson' })} /></Lrow>
        <Lrow label="Presales Person 1" id="pre1"><Lm2o id="pre1" v={idOf(n.presales1)} opts={pre1Opts} disabled={dis} onSave={(v) => save({ presales1: v })} onMore={() => setDlg({ k: 'more', f: 'presales1' })} /></Lrow>
        <Lrow label="Presales Person 2" id="pre2"><Lm2o id="pre2" v={idOf(n.presales2)} opts={pre2Opts} disabled={dis} onSave={(v) => save({ presales2: v })} onMore={() => setDlg({ k: 'more', f: 'presales2' })} /></Lrow>
        <Lrow label="Sales Team" id="teamO"><AutoSel id="teamO" v={n.salesTeam} disabled={dis} opts={M('Sales Team')} title="Change Sales Team" onSave={(v) => save({ salesTeam: v })} /></Lrow>
        <Lrow label="Type of Deal" id="dealType"><Lsel id="dealType" v={n.dealType} disabled={dis} opts={M('Type of Deal')} onSave={(v) => save({ dealType: v })} /></Lrow>
        <Lrow label="Deal Product or Service" id="product"><Lsel id="product" v={n.product} disabled={dis} opts={M('Deal Product or Service')} onSave={(v) => save({ product: v })} /></Lrow>
        <Lrow label="Brand" id="brand"><Lin id="brand" v={n.brand} disabled={dis} onSave={(v) => save({ brand: v })} /></Lrow>
        <Lrow label="Lead Referred By" id="referred" sub="(External Contacts)"><Lm2o id="referred" v={idOf(n.referredBy)} opts={activePros(n.referredBy).filter((p) => !p.partner || p._id === idOf(n.referredBy)).map((p) => [p._id, p.name])} disabled={dis} onSave={(v) => save({ referredBy: v })} onMore={() => setDlg({ k: 'more', f: 'referredBy' })} onCreate={() => setDlg({ k: 'prospect', target: 'referred' })} /></Lrow>
        <Lrow label="Partner" id="partner"><Lm2o id="partner" v={idOf(n.partner)} opts={activePros(n.partner).filter((p) => p.partner || p._id === idOf(n.partner)).map((p) => [p._id, p.name])} disabled={dis} onSave={(v) => save({ partner: v })} onMore={() => setDlg({ k: 'more', f: 'partner' })} onCreate={() => setDlg({ k: 'prospect', target: 'partner' })} /></Lrow>
      </Lsec>
      <Lsec ic="tags" t="Classification" c="--ch-note">
        <Lrow label="Priority">
          <span className="row" style={{ gap: 2 }}>{[1, 2, 3].map((i) => <button type="button" key={i} disabled={dis} onClick={() => onStar(i)} aria-label={`Priority ${PRI[i]}`} title={PRI[i]} style={{ display: 'inline-flex', color: i <= n.priority ? '#e0a100' : 'var(--muted)', opacity: i <= n.priority ? 1 : 0.45 }}><I n="star" c={i <= n.priority ? 'fs' : ''} fill={i <= n.priority ? 'currentColor' : 'none'} /></button>)}</span>
          <span className="sm muted">{PRI[n.priority] || ''}</span>
        </Lrow>
        <Lrow label="Deal Tags" cls="lwrap"><Lchips k="tags" vals={n.tags} opts={M('Tags')} disabled={dis} onSave={(v) => save({ tags: v })} /></Lrow>
        <Lrow label="Nature of Business" id="nature"><Lsel id="nature" v={n.nature} disabled={dis} opts={M('Nature of Business')} onSave={(v) => save({ nature: v })} /></Lrow>
        <Lrow label="Industry" id="industry"><Lsel id="industry" v={n.industry} disabled={dis} opts={M('Industry')} onSave={(v) => save({ industry: v })} /></Lrow>
        <Lrow label="Vertical" cls="lwrap"><Lchips k="verticals" vals={n.verticals} opts={M('Vertical')} disabled={dis} onSave={(v) => save({ verticals: v })} /></Lrow>
        <Lrow label="Users Requirement" id="userReq"><Lsel id="userReq" v={n.userReq} disabled={dis} opts={M('User Requirement')} onSave={(v) => save({ userReq: v })} /></Lrow>
        <Lrow label="Sales Territory" id="territory"><Lsel id="territory" v={n.territory} disabled={dis} opts={M('Sales Territory')} onSave={(v) => save({ territory: v })} /></Lrow>
        <Lrow label="Lead Generated By" id="genBy" sub="(Internal Contacts)"><Lm2o id="genBy" v={idOf(n.generatedBy)} opts={genOpts} disabled={dis} onSave={(v) => save({ generatedBy: v })} onMore={() => setDlg({ k: 'more', f: 'generatedBy' })} /></Lrow>
        <Lrow label="Source" id="source"><SourceField rec={n} M={M} id="source" disabled={dis} onSave={(v) => save({ source: v })} /></Lrow>
      </Lsec>
    </div>
  );

  const sz = n.sizing || {}; const sw = n.software || {};
  const tile = (k, l) => <div style={{ background: 'var(--fill)', borderRadius: 10, padding: '10px 12px' }}><label className="sm muted" htmlFor={`od-${k}`}>{l}</label><Lin id={k} cls="num" style={{ font: '600 17px var(--display)' }} v={sz[k]} ph="—" disabled={dis} onSave={(v) => save({ sizing: { ...sz, [k]: v } })} /></div>;
  const box = (k, l, ph) => <div style={{ borderRadius: 10, padding: '10px 12px', boxShadow: 'var(--shadow)' }}><label className="sm muted" htmlFor={`od-${k}`}>{l}</label><Lin id={k} cls="b" v={sw[k]} ph={ph || 'Add'} disabled={dis} onSave={(v) => save({ software: { ...sw, [k]: v } })} /></div>;
  const TABS = [['notes', 'Internal Notes'], ['more', 'More Info'], ['sizing', 'Sizing'], ['soft', 'Software Current and Past']];
  const tb = {
    notes: <NotesArea v={n.notes} disabled={dis} onSave={(v) => save({ notes: v })} />,
    more: (
      <div className="grid g2" style={{ gap: '0 32px' }}>
        <div><Lrow label="Medium" id="medium"><Lin id="medium" v={n.medium} disabled={dis} onSave={(v) => save({ medium: v })} /></Lrow><Lrow label="Source Query ID" id="srcRef"><Lin id="srcRef" cls="mono" v={n.srcRef} ph="e.g. IndiaMART query ID" disabled={dis} onSave={(v) => save({ srcRef: v })} /></Lrow><Lrow label="Lead ID"><span className="mono">{n.leadCode || 'Given on save'}</span></Lrow></div>
        <div><Lrow label="Received on" id="recv"><Lin id="recv" type="datetime-local" cls="num" v={n.receivedAt ? new Date(new Date(n.receivedAt).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''} disabled={dis} onSave={(v) => save({ receivedAt: v ? new Date(v).toISOString() : '' })} /></Lrow><Lrow label="Created on">{n.createdAt ? fdt(n.createdAt) : 'Today'}</Lrow><Lrow label="Assigned on">{n.assignedAt ? fdt(n.assignedAt) : <span className="muted">Not assigned yet</span>}</Lrow><Lrow label="Work started">{n.startedAt ? fdt(n.startedAt) : <span className="muted">{n.assignedAt ? 'Not yet' : '—'}</span>}</Lrow><Lrow label="Lost Reason">{n.lost ? n.lostReason : <span className="muted">Not lost</span>}</Lrow><Lrow label="Closed Date">{n.closedDate ? fdate(iso(n.closedDate)) : <span className="muted">Set when lost or converted</span>}</Lrow></div>
      </div>
    ),
    sizing: <div className="grid g4">{tile('stores', 'Stores')}{tile('counters', 'Billing Counters')}{tile('bills', 'Bills per Day')}{tile('peak', 'Peak Hours')}</div>,
    soft: <><div className="grid g2">{box('current', 'Current software', 'e.g. Marg ERP, since 2019')}{box('past', 'Past software', 'e.g. Manual billing')}{box('accounting', 'Accounting software', 'e.g. Tally Prime')}{box('hardware', 'Hardware today', 'e.g. 58 mm printers × 6')}</div><div className="mt"><Lrow label="Pain Points" id="pains"><Lin id="pains" v={sw.pains} ph="e.g. Slow at peak hours" disabled={dis} onSave={(v) => save({ software: { ...sw, pains: v } })} /></Lrow></div></>,
  }[tab];

  const main = (
    <div className="card" data-fs="">
      <div className="row wrap" style={{ padding: 12, borderBottom: '1px solid var(--line)' }}>
        {acts1}<span className="sp" />
        <div className="stagebar" role="group" aria-label="Stage">{LST.map((s, i) => <button type="button" key={s} disabled={dis || n.lost} onClick={() => onStage(s)} className={i === cur ? 'on' : i < cur ? 'done' : ''} aria-pressed={i === cur}>{s}</button>)}</div>
      </div>
      {n.converted && typeof n.converted === 'object' && <div style={{ margin: '16px 20px 0' }} id="od-convnote"><Note tone="good" ic="arrow-right-left">This lead is now part of opportunity <b>{n.converted.oppCode}</b> · {n.converted.name} ({n.converted.stage}). <button type="button" className="btn s xs" style={{ marginLeft: 6 }} onClick={() => navigate(`/crm/opps/${n.converted._id}`)}>Open opportunity</button></Note></div>}
      {n.draft && n.restored && <div style={{ margin: '16px 20px 0' }}><Note tone="info" ic="archive">Your unsaved lead was kept after the page refresh. Click <b>Save</b> to keep it, or <b>Discard</b> to start again.</Note></div>}
      {n.archived && <div style={{ margin: '16px 20px 0' }}><Note tone="warn" ic="archive">This lead is archived. Use the gear menu to unarchive it.</Note></div>}
      {n.lost && <div style={{ margin: '16px 20px 0' }}><Note tone="bad" ic="circle-x"><b>Lost</b> · {n.lostReason}{n.lostRemarks ? ` · ${n.lostRemarks}` : ''}</Note></div>}
      <div className="hero">
        <div className="row wrap" style={{ gap: 8, marginBottom: 6 }}><span className="mono">{n.leadCode || n.previewCode || 'New'}</span>{n.lost && <Pill t="Lost" tone="bad" ic="circle-x" />}{n.archived && <Pill t="Archived" ic="archive" />}{notStartedMin(n) > 0 && <Pill t={`Not started · ${notStartedMin(n)} min`} tone="bad" ic="alarm-clock" />}</div>
        {!n.draft && <div className="sm muted" style={{ marginBottom: 4 }}>Received {fdt(n.receivedAt || n.createdAt)} · Created {fdt(n.createdAt)}{n.createdBy?.name ? ` by ${n.createdBy.name}` : ''}{n.assignedAt ? ` · Assigned to ${n.salesperson?.name || ''} ${fdt(n.assignedAt)}` : ' · Not assigned yet'}{n.startedAt ? ` · Work started ${ftime(n.startedAt)}` : ''}</div>}
        <label htmlFor="od-name" style={{ position: 'absolute', left: -9999 }}>Lead Name</label>
        <Lin id="name" cls="title-in" v={n.name} ph="e.g. Product Pricing" disabled={dis} onSave={(v) => (v.trim() || n.draft ? save({ name: v }) : toast('Lead Name is required'))} />
        <div className="hstats" style={{ gridTemplateColumns: 'minmax(0,240px)' }}>
          <div className="hstat" style={{ '--ch': 'var(--c-crm)' }}>
            <label htmlFor="od-prob">Probability</label>
            <div className="row" style={{ gap: 6 }}>
              <Lin id="prob" cls="num hv" style={{ width: 56, height: 28 }} type="number" v={n.probability} disabled={dis} onSave={(v) => save({ probability: Math.max(0, Math.min(100, +v || 0)) })} />
              <span className="hv">%</span><div className="sp" style={{ minWidth: 40 }}><Bar p={n.probability} /></div>
            </div>
          </div>
        </div>
      </div>
      {sections}
      <div style={{ borderTop: '1px solid var(--line)', marginTop: 8 }}>
        <div className="row" style={{ gap: 4, padding: '8px 16px 0', overflowX: 'auto' }} role="tablist">{TABS.map(([k, l]) => <button type="button" key={k} className={`lf-tab ${k === tab ? 'on' : ''}`} onClick={() => setTab(k)} role="tab">{l}</button>)}</div>
        <div style={{ padding: '12px 16px 16px' }}>{tb}</div>
      </div>
    </div>
  );

  /* ── right side: Contact from the app + Timeline ── */
  const side = n.draft
    ? <><Card t="Contact from the app"><p className="sm muted">Save the lead first. Calls, messages, notes and activities are then saved here.</p></Card></>
    : <>
      <Comm n={n} cm={cm} setCm={setCm} ro={ro} acts={acts} M={M} users={users} meName={meName} onCall={startCall}
        onLog={log} onSched={(t) => setDlg({ k: 'sched', type: t })} onFull={() => setDlg({ k: 'mail' })} toast={toast}
        onPlan={(b) => run(() => crmApi.addActivity(n._id, b), `${b.type} scheduled for ${fdate(iso(b.due))}. ${users.find((u) => u._id === b.assignedTo)?.name || 'The salesperson'} gets a reminder`)} />
      <Card t="Timeline" act={<span className="row sm muted" style={{ gap: 10 }}><span className="row" style={{ gap: 3 }}><I n="paperclip" />0</span><button type="button" className="row" style={{ gap: 3, color: n.following ? 'var(--good)' : 'var(--muted)' }} onClick={() => save({ following: !n.following })}><I n={n.following ? 'check' : 'plus'} />{n.following ? 'Following' : 'Follow'}</button></span>}>
        <div style={{ marginBottom: 10, overflowX: 'auto' }}><Seg opts={['All', 'Calls', 'Messages', 'Notes', 'Changes']} value={ff} onChange={setFf} /></div>
        <div className="row sm b muted" style={{ marginBottom: 4 }}>Planned activities <Pill t={plan.length} tone="warn" /></div>
        {plan.length ? plan.map((a) => (
          <div key={a._id} className="row" style={{ padding: '6px 0', alignItems: 'flex-start' }}>
            <span className="av" style={{ '--x': 1 }}><I n={AICON[a.type] || 'calendar'} /></span>
            <div className="sp" style={{ minWidth: 0 }}><b>{a.type}</b> · {a.summary}<div className="sm" style={{ color: a.d < T ? 'var(--bad)' : a.d === T ? 'var(--warn)' : 'var(--muted)' }}>{a.d < T ? 'Overdue · ' : ''}{a.d === T ? 'Today' : fdate(a.d)} · {a.assignedTo?.name || ''}</div>{a.note && <div className="sm" style={{ whiteSpace: 'pre-line', marginTop: 2, overflowWrap: 'anywhere' }}>{a.note}</div>}</div>
            {canWrite && <><button type="button" className="ib" style={{ width: 24, height: 24 }} aria-label="Edit" title="Edit" onClick={() => setDlg({ k: 'sched', edit: a })}><I n="pencil" /></button>
              <button type="button" className="ib" style={{ width: 24, height: 24 }} aria-label="Mark done" title="Mark done" onClick={() => run(() => crmApi.doneActivity(n._id, a._id), `${a.type} marked as done`)}><I n="check" /></button></>}
          </div>
        )) : <div className="sm muted" style={{ paddingBottom: 6 }}>Nothing planned. Use the Activity tab above to schedule a call, meeting or demo.</div>}
        <Feed acts={acts.filter((x) => ff === 'All' || (LFM[ff] || []).includes(x.kind))} />
      </Card>
    </>;

  return (
    <div className="fitroot">
      {top}
      <div className="grid g12" style={{ gridTemplateColumns: 'minmax(0,1fr) 400px', alignItems: 'start' }}>
        {main}
        <div className="grid lside" data-fs="" style={{ alignContent: 'start' }}>{side}</div>
      </div>

      {call && (
        <div id="call"><div className="cw">
          <div className="row"><span className="av lg" style={{ background: 'rgba(80,200,140,.2)', color: '#7be0ae' }}><I n="phone-call" /></span><div className="sp"><b>{call.n}</b><div className="sm" style={{ opacity: 0.65 }}>Calling from your phone</div></div><span className="num" style={{ fontFamily: 'var(--mono)' }}>{fmtS(call.sec)}</span></div>
          <CallEnd onEnd={endCall} />
        </div></div>
      )}

      {dlg?.k === 'sched' && <SchedDlg key={dlg.key || 0} lead={n} type={dlg.type} edit={dlg.edit} onClose={() => setDlg(null)} onSave={async (b, mode) => {
        const l = await run(() => (dlg.edit ? crmApi.editActivity(n._id, dlg.edit._id, b) : crmApi.addActivity(n._id, b)), schedMsg(b, mode));
        if (l) setDlg(mode === 'next' ? { k: 'sched', key: Date.now() } : null);
      }} />}
      {dlg?.k === 'lost' && <LostDlg toast={toast} onClose={() => setDlg(null)} onSave={async (b) => { if (await run(() => crmApi.markLost(n._id, b), 'Lead marked as lost')) setDlg(null); }} />}
      {dlg?.k === 'interested' && <InterestedFirstDlg stage={n.stage} onClose={() => setDlg(null)} onMove={() => { onStage('Interested'); setDlg({ k: 'convert' }); }} />}
      {dlg?.k === 'convert' && <ConvertDlg lead={n} toast={toast} onClose={() => setDlg(null)} onDone={(op, merged, extra) => { putOpp(op); reloadLeads(); setDlg(null); navigate(`/crm/opps/${op._id}`); toast(`${merged ? `Lead ${n.leadCode} merged into opportunity ${op.oppCode} · ${op.name}` : `Opportunity ${op.oppCode} created from lead ${n.leadCode}`}${extra ? ` (+${extra} more lead${extra > 1 ? 's' : ''} merged)` : ''}. See Opportunities → Merged`); }} />}
      {dlg?.k === 'mail' && <MailDlg lead={n} me={meName} toast={toast} onClose={() => setDlg(null)} onSend={async (b) => {
        const r = await log(b, null); if (!r) return;
        if (r.mailStatus && r.mailStatus.sent) toast(`Email sent to ${n.email}. Saved to the lead`);
        else { openOut(mailLink({ to: n.email, subject: b.subject, body: b.text })); toast('Email opened in your mail app, click Send there. Saved to the lead'); }
        setDlg(null);
      }} />}
      {dlg?.k === 'sms' && <SmsDlg lead={n} toast={toast} onClose={() => setDlg(null)} onSend={async (b) => { if (await log(b, 'SMS saved to the lead')) setDlg(null); }} />}
      {dlg?.k === 'prospect' && <ProspectDlg target={dlg.target} prospect={dlg.p} prefill={dlg.target === 'referred' || dlg.target === 'partner' || idOf(n.prospect) ? undefined : prefill} toast={toast} onClose={() => setDlg(null)} onSave={async (body) => {
        if (dlg.p) { try { const p = await crmApi.updateProspect(dlg.p._id, body); const list = prospects.map((x) => (x._id === p._id ? p : x)); setProspects(list); setDlg(null); const synced = syncContact(p, dlg.p, list); toast(`${p.name} saved in the Prospect master${synced ? '. Contact updated on this lead' : ''}`); return true; } catch (e) { fail(e); return false; } }
        try { const p = await crmApi.createProspect(body); const list = [...prospects, p]; setProspects((l) => [...l, p]); setDlg(null); if (dlg.target === 'referred') save({ referredBy: p._id }); else if (dlg.target === 'partner') save({ partner: p._id }); else onProspect(p._id, list); toast(`${p.name} saved in the Prospect master and selected on the lead`); return true; } catch (e) { fail(e); return false; }
      }} />}
      {dlg?.k === 'more' && <SearchMoreDlg field={dlg.f} rec={n} onClose={() => setDlg(null)} onPick={(v) => { setDlg(null); if (dlg.f === 'prospect') onProspect(v); else if (dlg.f === 'salesperson') onSp(v); else save({ [dlg.f]: v }); }} />}
    </div>
  );
};

export default CrmLeadPage;
