// Buvvas CRM — parts shared by the Lead and Opportunity screens (mockup lin/lsel/lm2o/lrow/lsec/lchips, ldComm, ldTimeline).
import { useEffect, useRef, useState } from 'react';
import { I, Av, Btn, Card, Note, Html, fdate, ftime, iso, TODAY } from './kit';
import { MAIL_TPL, formalMail, waLink, smsLink, mailLink, openOut, phoneOk, ccBad, EMAIL_RE } from './outbox';

export const TPLWA = {
  'POS catalogue with GST prices': 'Namaste {name}, thank you for your enquiry with Buvvas. Sharing our POS catalogue with GST-inclusive prices. Tell me a good time and I will walk you through it.',
  'Demo confirmation': 'Namaste {name}, confirming your Buvvas demo. Our executive will reach your store at the agreed time. Reply here if you need to change it.',
  'Quotation follow-up': 'Namaste {name}, following up on the quotation we shared. Happy to answer any question on price, delivery or warranty.',
  'Payment reminder': 'Namaste {name}, a gentle reminder that the invoice is due. You can pay with the link in this chat.',
};
export const LKL = { mail: ['mail', 'Email'], note: ['sticky-note', 'Internal note'], call: ['phone-outgoing', 'Call'], wa: ['message-circle', 'WhatsApp'], sms: ['message-square', 'SMS'] };
export const LKC = { call: '--ch-call', wa: '--ch-wa', mail: '--ch-mail', sms: '--ch-sms', note: '--ch-note', change: '--muted', sys: '--muted' };
export const LKI = { change: 'git-commit-horizontal', sys: 'bot' };

// people named in a note as "@Full Name" → their ids (sent with the note so they get a bell notification)
export const mentionIds = (text, users) => (users || []).filter((u) => u.name && String(text || '').includes(`@${u.name}`)).map((u) => u._id);

// note box with @mention: typing "@" + letters opens a list of teammates; picking one inserts "@Full Name "
export const MentionNote = ({ value, onChange, users, ...rest }) => {
  const ref = useRef(null);
  const [q, setQ] = useState(null); // text typed after "@", null = list closed
  const [hi, setHi] = useState(0);
  const list = q === null ? [] : (users || []).filter((u) => u.name && u.name.toLowerCase().split(/\s+/).concat(u.name.toLowerCase()).some((w) => w.startsWith(q.toLowerCase()))).slice(0, 6);
  const look = (v, pos) => { const m = v.slice(0, pos).match(/(^|\s)@([^\s@]{0,30})$/); setQ(m ? m[2] : null); setHi(0); };
  const pick = (u) => {
    const el = ref.current; const pos = el ? el.selectionStart : value.length;
    const before = value.slice(0, pos).replace(/@([^\s@]{0,30})$/, `@${u.name} `);
    const v = before + value.slice(pos);
    onChange(v); setQ(null);
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(before.length, before.length); } });
  };
  return (
    <div style={{ position: 'relative' }}>
      <textarea ref={ref} {...rest} value={value}
        onChange={(e) => { onChange(e.target.value); look(e.target.value, e.target.selectionStart); }}
        onKeyDown={(e) => {
          if (!list.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => (h + 1) % list.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => (h - 1 + list.length) % list.length); }
          else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(list[hi]); }
          else if (e.key === 'Escape') setQ(null);
        }}
        onBlur={() => setTimeout(() => setQ(null), 150)} />
      {list.length > 0 && (
        <div className="odrop" role="listbox" aria-label="Mention a teammate" style={{ top: '100%', left: 8, minWidth: 220, zIndex: 20 }}>
          {list.map((u, i) => <button type="button" key={u._id} role="option" aria-selected={i === hi} className="omi" style={i === hi ? { background: 'var(--fill)' } : undefined} onMouseDown={(e) => { e.preventDefault(); pick(u); }}><Av n={u.name} />{u.name}</button>)}
        </div>
      )}
    </div>
  );
};
export const LFM = { Calls: ['call'], Messages: ['wa', 'mail', 'sms'], Notes: ['note'], Changes: ['change', 'sys'] };
export const LCH = { Call: ['phone', '--ch-call'], WhatsApp: ['message-circle', '--ch-wa'], Email: ['mail', '--ch-mail'], SMS: ['message-square', '--ch-sms'], Note: ['sticky-note', '--ch-note'], Activity: ['calendar-plus', '--ch-act'] };
export const AICON = { Call: 'phone', Email: 'mail', Meeting: 'users', Demo: 'presentation', 'To-do': 'list-checks', Proposal: 'file-text',
  'Online Demo': 'presentation', 'Onsite Demo': 'presentation', 'Negotiation Meeting': 'users', 'Kickoff Meeting': 'users', 'General Task': 'list-checks', 'Revival Call': 'phone', 'Outbound Cold Call': 'phone', 'Feedback Call': 'phone', 'Email Campaign': 'mail', 'Email Campaign Response': 'mail' };
export const fmtS = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/* field controls (mockup lin / lsel / lm2o / lrow / lchips / lsec) */
// filter: cleans each keystroke (e.g. phone = numbers only); check: returns a message when the value is not valid, then it is not saved
export const Lin = ({ v, onSave, ph = '', type = 'text', cls = '', id, style, disabled, filter, check, onBad, inputMode }) => {
  const [x, setX] = useState(v ?? '');
  const [bad, setBad] = useState(false);
  useEffect(() => { setX(v ?? ''); setBad(false); }, [v]);
  const blur = () => {
    if (String(x) === String(v ?? '')) { setBad(false); return; }
    const msg = check ? check(String(x).trim()) : '';
    if (msg) { setBad(true); if (onBad) onBad(msg); return; } // stays red until fixed; nothing is saved
    setBad(false); onSave(x);
  };
  return <input className={`lf-in ${cls}`} id={id ? `od-${id}` : undefined} type={type} value={x} placeholder={ph} disabled={disabled} inputMode={inputMode} aria-invalid={bad || undefined}
    style={bad ? { ...(style || {}), boxShadow: 'inset 0 -2px 0 var(--bad)' } : style}
    onChange={(e) => { setX(filter ? filter(e.target.value) : e.target.value); setBad(false); }} onBlur={blur} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { setX(v ?? ''); setBad(false); } }} />;
};
export const Lsel = ({ v, opts, onSave, id, style, disabled, ph = '' }) => (
  <select className="lf-in" id={id ? `od-${id}` : undefined} value={v ?? ''} style={style} disabled={disabled} onChange={(e) => onSave(e.target.value)}>
    <option value="">{ph}</option>
    {opts.map((o) => { const [a, b] = Array.isArray(o) ? o : [o, o]; return <option key={a} value={a}>{b}</option>; })}
    {v && !opts.some((o) => (Array.isArray(o) ? o[0] : o) === v) && <option value={v}>{v}</option>}
  </select>
);
export const Lm2o = ({ v, opts, onSave, onMore, onCreate, id, disabled }) => (
  <select className="lf-in" id={id ? `od-${id}` : undefined} value={v || ''} disabled={disabled} onChange={(e) => { const x = e.target.value; if (x === '__more') onMore(); else if (x === '__create') onCreate(); else onSave(x); }}>
    <option value="" />
    {opts.map(([a, b]) => <option key={a} value={a}>{b}</option>)}
    <option value="__more">Search More...</option>
    {onCreate && <option value="__create">Create and edit...</option>}
  </select>
);
// filled automatically by the integration / Excel upload, and can still be changed by hand
// Source: filled automatically when the lead came from an integration or an upload (rec.srcVia says which);
// then it shows as text with an edit button beside it. Leads typed in by hand get the plain dropdown.
export const SourceField = ({ rec, M, id, disabled, onSave }) => {
  const opts = M('Source'); const v = rec.source || '';
  const [ed, setEd] = useState(false);
  const sel = <Lsel id={id} v={v} disabled={disabled} opts={v && !opts.includes(v) ? [v, ...opts] : opts} onSave={(x) => { onSave(x); setEd(false); }} />;
  if (!rec.srcVia || ed) return (
    <span className="row" style={{ width: '100%', gap: 4 }}>{sel}{ed && <button type="button" className="ib" style={{ width: 24, height: 24, flex: 'none' }} onClick={() => setEd(false)} aria-label="Stop editing Source" title="Cancel"><I n="x" /></button>}</span>
  );
  return (
    <span className="row" id={id ? `od-${id}-auto` : undefined} style={{ width: '100%', gap: 6, minHeight: 28 }}>
      <span style={{ fontWeight: 500 }}>{v || '—'}</span>
      {!disabled && <button type="button" className="ib" id={id ? `od-${id}-edit` : undefined} style={{ width: 24, height: 24, marginLeft: 'auto', flex: 'none' }} onClick={() => setEd(true)} aria-label="Edit Source" title="Edit"><I n="pencil" /></button>}
    </span>
  );
};
// A value filled automatically (e.g. Sales Team from the salesperson): shown as text with an edit button beside it.
// Empty: the plain dropdown, so it can be chosen by hand.
export const AutoSel = ({ v, opts, id, disabled, onSave, title = 'Edit' }) => {
  const [ed, setEd] = useState(false);
  if (!v || ed) return (
    <span className="row" style={{ width: '100%', gap: 4 }}><Lsel id={id} v={v} disabled={disabled} opts={opts} onSave={(x) => { onSave(x); setEd(false); }} />{ed && <button type="button" className="ib" style={{ width: 24, height: 24, flex: 'none' }} onClick={() => setEd(false)} aria-label="Stop editing" title="Cancel"><I n="x" /></button>}</span>
  );
  return (
    <span className="row" id={id ? `od-${id}-auto` : undefined} style={{ width: '100%', gap: 6, minHeight: 28 }}>
      <span style={{ fontWeight: 500 }}>{v}</span>
      {!disabled && <button type="button" className="ib" id={id ? `od-${id}-edit` : undefined} style={{ width: 24, height: 24, marginLeft: 'auto', flex: 'none' }} onClick={() => setEd(true)} aria-label={title} title={title}><I n="pencil" /></button>}
    </span>
  );
};
export const Lrow = ({ label, sub, id, cls = '', children }) => <div className={`lf ${cls}`}><label htmlFor={id ? `od-${id}` : undefined}>{label}{sub && <span className="sub">{sub}</span>}</label><div className="lf-v">{children}</div></div>;
export const Lsec = ({ ic, t, c, children }) => <section className="sec" style={{ '--ch': `var(${c})` }}><h4><span className="sico"><I n={ic} /></span>{t}</h4>{children}</section>;
export const Lchips = ({ vals = [], opts = [], onSave, k, disabled }) => (
  <>
    {vals.map((x) => <span key={x} className="chip">{x}{!disabled && <button type="button" onClick={() => onSave(vals.filter((y) => y !== x))} aria-label={`Remove ${x}`}><I n="x" /></button>}</span>)}
    {!disabled && <select className="lf-in" style={{ minWidth: 70 }} value="" onChange={(e) => e.target.value && onSave([...vals, e.target.value])} aria-label={`Add ${k === 'tags' ? 'tag' : 'vertical'}`}><option value="">{vals.length ? 'Add' : 'Select'}…</option>{opts.filter((o) => !vals.includes(o)).map((o) => <option key={o}>{o}</option>)}</select>}
  </>
);


export const CallEnd = ({ onEnd }) => {
  const [o, setO] = useState('Interested');
  return (
    <div className="row" style={{ marginTop: 12 }}>
      <select className="field" style={{ background: 'rgba(255,255,255,.1)', color: '#fff' }} value={o} onChange={(e) => setO(e.target.value)}>{['Interested', 'Wants a demo', 'Call back later', 'Not interested', 'No answer'].map((x) => <option key={x}>{x}</option>)}</select>
      <Btn t="End" ic="phone-off" k="d" onClick={() => onEnd(o)} />
    </div>
  );
};

export const NotesArea = ({ v, onSave, disabled }) => {
  const [x, setX] = useState(v || '');
  useEffect(() => { setX(v || ''); }, [v]);
  return <textarea className="lf-in" style={{ height: 'auto', lineHeight: 1.6, resize: 'vertical' }} rows={4} id="od-notes" placeholder="Add a description…" value={x} disabled={disabled} onChange={(e) => setX(e.target.value)} onBlur={() => x !== (v || '') && onSave(x)} />;
};

/* Timeline feed, grouped by day (mockup ldTimeline) */
export const Feed = ({ acts }) => {
  if (!acts.length) return <div className="sm muted" style={{ paddingTop: 8 }}>Nothing of this kind yet.</div>;
  let last = '';
  const T = TODAY();
  return acts.map((x) => {
    const di = iso(x.at); const d = di === T ? 'Today' : fdate(di);
    const sep = d !== last ? <div className="daysep"><span>{d}</span></div> : null;
    last = d;
    const k = LKL[x.kind];
    const who = x.byName || 'System';
    return (
      <div key={x._id}>
        {sep}
        <div className={`msg ${x.kind === 'note' ? 'inote' : ''} ${k && x.kind !== 'note' ? 'tint' : ''}`} style={{ '--ch': `var(${LKC[x.kind] || '--muted'})` }}>
          <span className="avw">{who === 'System' ? <span className="av"><I n="bot" /></span> : <Av n={who} />}<span className="kb"><I n={k ? k[0] : LKI[x.kind] || 'circle'} /></span></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row wrap" style={{ gap: 6 }}><b>{who}</b><span className="sm muted">· {ftime(x.at)}</span>{k && <><span className="sp" /><span className="klab">{k[1]}</span></>}</div>
            <Html className="bd2" h={x.text} />
          </div>
        </div>
      </div>
    );
  });
};

/* Contact from the app — lead and opportunity. Every send is checked first (phone / email / subject / message),
 * then opens WhatsApp, the SMS app or the mail app already filled in (email is sent from the CRM when the email
 * server is set up), and is saved to the record's timeline. */
const AttRow = ({ att, setAtt }) => (
  <div className="row wrap" style={{ gap: 5, marginTop: 8 }}>
    {att.map((f, i) => <span key={f} className="chip" style={{ background: 'var(--fill)', color: 'var(--ink)' }}><I n="paperclip" />{f}<button type="button" onClick={() => setAtt(att.filter((_, j) => j !== i))} aria-label={`Remove ${f}`}><I n="x" /></button></span>)}
    <label className="btn g xs" style={{ cursor: 'pointer', position: 'relative' }}><I n="paperclip" />Attach file<input type="file" multiple style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} onChange={(e) => { const nn = [...e.target.files].map((x) => x.name); setAtt([...new Set([...att, ...nn])]); e.target.value = ''; }} /></label>
    <button type="button" className="btn g xs" onClick={() => !att.includes('Buvvas POS catalogue.pdf') && setAtt([...att, 'Buvvas POS catalogue.pdf'])}><I n="book-open" />Catalogue</button>
  </div>
);
const req = (bad) => (bad ? { boxShadow: 'inset 0 0 0 1.5px var(--bad)' } : undefined);
const Star = () => <span style={{ color: 'var(--bad)' }}> *</span>;

const ContactPanel = ({ what, n, cm, setCm, ro, acts, users, meName, types, onCall, onLog, onSched, onFull, onPlan, toast }) => {
  const nm = n.contactName || n.name;
  const phone = n.phone || n.mobile || '';
  const hasPhone = phoneOk(phone);
  const reqTxt = n.requirement || n.product || '';
  const letter = (k) => formalMail(k, { name: n.contactName, biz: n.name, req: reqTxt, me: meName });
  const fillWa = (t) => t.replace(/\{name\}/g, n.contactName || 'Sir/Madam').replace(/\{biz\}/g, n.name).replace(/\{me\}/g, meName || 'Buvvas Sales Team');
  const lastCall = acts.find((x) => x.kind === 'call');
  const [tried, setTried] = useState('');
  const [wa, setWa] = useState({ t: '', b: '', att: [] });
  const first = letter('');
  const [em, setEm] = useState({ t: '', s: first.subject, b: first.body, cc: '', ccOn: false, att: [] });
  const [sms, setSms] = useState('');
  const [nt, setNt] = useState('');
  const sp = (n.salesperson && (n.salesperson._id || n.salesperson)) || '';
  const me = users.find((u) => u.name === meName);
  const [a, setA] = useState({ type: types.includes('Call') ? 'Call' : types[0] || 'Call', due: TODAY(), assignedTo: sp || (me ? me._id : ''), summary: '' });
  const noPhone = <Note tone="warn" ic="phone-off">{phone ? `The number on this ${what} (${phone}) is not a valid mobile number.` : `No phone number on this ${what} yet.`} Add it in the Contact section first.</Note>;
  const saved = `Saved to the ${what}`;

  const sendWa = async () => {
    setTried('wa');
    if (!wa.b.trim()) { toast('Write the WhatsApp message or choose a template'); return; }
    openOut(waLink(phone, wa.b));
    if (await onLog({ kind: 'wa', template: wa.t, text: wa.b, attachments: wa.att }, `WhatsApp opened for ${nm}. ${saved}`)) { setWa({ t: '', b: '', att: [] }); setTried(''); }
  };
  const sendSms = async (text, msg) => {
    setTried('sms');
    if (!text.trim()) { toast('Write the SMS first'); return false; }
    openOut(smsLink(phone, text));
    return !!(await onLog({ kind: 'sms', text }, msg || `SMS app opened for ${nm}. ${saved}`));
  };
  const sendMail = async () => {
    setTried('mail');
    if (!em.s.trim()) { toast('Write the email subject'); document.getElementById('em-s')?.focus(); return; }
    if (!em.b.trim()) { toast('Write the email message'); document.getElementById('em-b')?.focus(); return; }
    const bad = em.ccOn ? ccBad(em.cc) : '';
    if (bad) { toast(`Cc: "${bad}" is not a valid email address`); return; }
    const r = await onLog({ kind: 'mail', subject: em.s.trim(), cc: em.ccOn ? em.cc : '', text: em.b, attachments: em.att }, null);
    if (!r) return;
    if (r.mailStatus && r.mailStatus.sent) toast(`Email sent to ${n.email}. ${saved}`);
    else { openOut(mailLink({ to: n.email, cc: em.ccOn ? em.cc : '', subject: em.s.trim(), body: em.b })); toast(`Email opened in your mail app, click Send there. ${saved}`); }
    const f = letter(''); setEm({ t: '', s: f.subject, b: f.body, cc: '', ccOn: false, att: [] }); setTried('');
  };
  const plan = async () => {
    setTried('act');
    if (!a.type) { toast('Choose the activity type'); return; }
    if (!a.due) { toast('Choose the due date'); return; }
    if (a.due < TODAY()) { toast('The due date cannot be in the past'); return; }
    if (!a.assignedTo) { toast('Choose who the activity is assigned to'); return; }
    if (await onPlan({ ...a, summary: a.summary.trim(), mode: 'plan', due: new Date(`${a.due}T09:00:00`).toISOString() })) { setA((x) => ({ ...x, summary: '' })); setTried(''); }
  };

  const body = {
    Call: hasPhone ? <>
      <div className="row" style={{ justifyContent: 'space-between' }}><div><b>{nm}</b><div className="sm muted num">{phone}</div></div>{!ro && <Btn t="Call now" ic="phone" k="p" onClick={onCall} />}</div>
      {!ro && <div className="row wrap" style={{ marginTop: 10 }}>
        <Btn t="Schedule a callback" ic="calendar-plus" k="s xs" onClick={() => onSched('Call')} />
        <Btn t="Send a missed-call SMS" ic="message-square" k="s xs" onClick={() => sendSms(`Dear ${n.contactName || 'Sir/Madam'}, we tried calling you regarding your enquiry with Buvvas. We will call you back shortly. - ${meName || 'Buvvas'}`, `Missed-call SMS opened for ${nm}. ${saved}`)} />
      </div>}
      <p className="sm muted" style={{ marginTop: 10 }}>{lastCall ? `Last call: ${fdate(iso(lastCall.at))}, ${ftime(lastCall.at)} by ${lastCall.byName}. ` : 'No calls yet. '}Every call is saved here with its duration and outcome.</p>
    </> : noPhone,
    WhatsApp: hasPhone ? <>
      <div className="sm muted" style={{ marginBottom: 6 }}>To <b style={{ color: 'var(--ink)' }}>{nm}</b> · <span className="num">{phone}</span></div>
      <select className="field" aria-label="Template" style={{ height: 30 }} value={wa.t} onChange={(e) => { const t = e.target.value; setWa((x) => ({ ...x, t, b: t ? fillWa(TPLWA[t]) : x.b })); }}><option value="">Choose a template…</option>{Object.keys(TPLWA).map((t) => <option key={t}>{t}</option>)}</select>
      <textarea className="field" rows={4} style={{ marginTop: 8, ...req(tried === 'wa' && !wa.b.trim()) }} placeholder={`Message to ${nm}`} aria-label="WhatsApp message" value={wa.b} onChange={(e) => { const v = e.target.value; setWa((x) => ({ ...x, b: v })); }} />
      {what === 'opportunity' && <AttRow att={wa.att} setAtt={(v) => setWa((x) => ({ ...x, att: v }))} />}
      <div className="row" style={{ marginTop: 10 }}><span className="sm muted sp">Opens WhatsApp with this message ready. Press send there; it is saved here.</span>{!ro && <Btn t="Send" ic="send" k="p" onClick={sendWa} />}</div>
    </> : noPhone,
    Email: n.email ? (EMAIL_RE.test(n.email) ? <>
      <div style={{ borderRadius: 10, boxShadow: 'var(--shadow)', overflow: 'hidden', background: 'var(--surface)' }}>
        <div className="row sm" style={{ padding: '0 12px', minHeight: 32, borderBottom: '1px solid var(--line)' }}><span className="muted" style={{ width: 60 }}>To</span><span>{nm}</span><span className="muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>&lt;{n.email}&gt;</span><span className="sp" /><button type="button" className="btn g xs" onClick={() => setEm((x) => ({ ...x, ccOn: !x.ccOn }))}>{em.ccOn ? 'Hide Cc' : 'Add Cc'}</button></div>
        {em.ccOn && <div className="row sm" style={{ padding: '0 12px', height: 32, borderBottom: '1px solid var(--line)' }}><label className="muted" style={{ width: 60 }} htmlFor="em-cc">Cc</label><input id="em-cc" className="lf-in" style={req(tried === 'mail' && !!ccBad(em.cc))} value={em.cc} placeholder="name@company.com, separate several with commas" onChange={(e) => { const v = e.target.value; setEm((x) => ({ ...x, cc: v })); }} /></div>}
        <div className="row sm" style={{ padding: '0 12px', height: 32, borderBottom: '1px solid var(--line)' }}><label className="muted" style={{ width: 60 }} htmlFor="em-s">Subject<Star /></label><input id="em-s" className="lf-in" style={req(tried === 'mail' && !em.s.trim())} value={em.s} onChange={(e) => { const v = e.target.value; setEm((x) => ({ ...x, s: v })); }} /></div>
        <textarea id="em-b" className="lf-in" style={{ height: 'auto', padding: '8px 12px', resize: 'vertical', ...req(tried === 'mail' && !em.b.trim()) }} rows={10} placeholder="Write to the customer…" aria-label="Email message" value={em.b} onChange={(e) => { const v = e.target.value; setEm((x) => ({ ...x, b: v })); }} />
      </div>
      <div className="row wrap" style={{ marginTop: 8, gap: 6 }}>
        <select className="field" aria-label="Template" style={{ height: 30, maxWidth: 260 }} value={em.t} onChange={(e) => { const t = e.target.value; const f = letter(t); setEm((x) => ({ ...x, t, s: f.subject, b: f.body })); }}><option value="">Formal letter (blank)</option>{Object.keys(MAIL_TPL).map((t) => <option key={t}>{t}</option>)}</select>
        {onFull && <button type="button" className="btn g xs" onClick={onFull}><I n="maximize-2" />Full composer</button>}
      </div>
      {what === 'opportunity' && <AttRow att={em.att} setAtt={(v) => setEm((x) => ({ ...x, att: v }))} />}
      <div className="row" style={{ marginTop: 10 }}><span className="sm muted sp">Fields marked * are required. Sent from the CRM, or opened in your mail app when the email server is not set up.</span>{!ro && <Btn t="Send email" ic="send" k="p" onClick={sendMail} />}</div>
    </> : <Note tone="warn" ic="mail-x">The email address on this {what} ({n.email}) is not valid. Correct it in the Contact section.</Note>)
      : <Note tone="warn" ic="mail-x">No email address on this {what} yet. Add it in the Contact section, then write the email here.</Note>,
    SMS: hasPhone ? <>
      <div className="sm muted" style={{ marginBottom: 6 }}>To <b style={{ color: 'var(--ink)' }}>{nm}</b> · <span className="num">{phone}</span></div>
      <textarea className="field" rows={3} maxLength={160} style={req(tried === 'sms' && !sms.trim())} placeholder="Short text message, up to 160 characters" aria-label="SMS" value={sms} onChange={(e) => setSms(e.target.value)} />
      <div className="row" style={{ marginTop: 8 }}><span className="sm muted sp">{sms.length}/160 · opens your SMS app with this text ready.</span>{!ro && <Btn t="Send SMS" ic="send" k="p" onClick={async () => { if (await sendSms(sms)) { setSms(''); setTried(''); } }} />}</div>
    </> : noPhone,
    Note: <>
      <div style={{ borderRadius: 10, background: 'color-mix(in srgb,var(--warn) 9%,transparent)', boxShadow: '0 0 0 1px color-mix(in srgb,var(--warn) 25%,transparent)' }}><MentionNote users={users} className="lf-in" style={{ height: 'auto', padding: '10px 12px', resize: 'vertical' }} rows={4} placeholder="Internal note. Type @ to mention a teammate…" aria-label="Internal note" value={nt} onChange={setNt} /></div>
      <div className="row" style={{ marginTop: 8 }}><span className="sm muted sp row"><I n="lock" />Team only. Never sent to the customer. People you @mention get a notification.</span>{!ro && <Btn t="Log note" ic="sticky-note" k="p" onClick={async () => { if (!nt.trim()) { toast('Write a note first'); return; } if (await onLog({ kind: 'note', text: nt, mentions: mentionIds(nt, users) }, 'Note logged')) setNt(''); }} />}</div>
    </>,
    Activity: (
      <div className="grid g2" style={{ gap: 8 }}>
        <label className="f"><span>Activity type<Star /></span><select className="field" value={a.type} onChange={(e) => { const v = e.target.value; setA((x) => ({ ...x, type: v })); }}>{types.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="f"><span>Due date<Star /></span><input type="date" className="field" min={TODAY()} style={req(tried === 'act' && (!a.due || a.due < TODAY()))} value={a.due} onChange={(e) => { const v = e.target.value; setA((x) => ({ ...x, due: v })); }} /></label>
        <label className="f"><span>Assigned to<Star /></span><select className="field" style={req(tried === 'act' && !a.assignedTo)} value={a.assignedTo} onChange={(e) => { const v = e.target.value; setA((x) => ({ ...x, assignedTo: v })); }}><option value="">Choose…</option>{users.filter((u) => u.crm !== false || u._id === a.assignedTo).map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}</select></label>
        <label className="f"><span>Summary</span><input className="field" placeholder="e.g. Demo at store" value={a.summary} onChange={(e) => { const v = e.target.value; setA((x) => ({ ...x, summary: v })); }} /></label>
        {!ro && <div style={{ gridColumn: '1/-1', textAlign: 'right' }}><Btn t="Schedule" ic="calendar-plus" k="p" onClick={plan} /></div>}
      </div>
    ),
  }[cm];
  return (
    <Card t="Contact from the app" sub={`Every call, message and note is sent from here and saved to this ${what}`}>
      <div className="chtabs">{Object.entries(LCH).map(([k, [ic, c]]) => <button type="button" key={k} className={k === cm ? 'on' : ''} style={{ '--ch': `var(${c})` }} onClick={() => (k === 'Activity' && !ro ? onSched() : setCm(k))}><span className="cht"><I n={ic} /></span>{k}</button>)}</div>
      <div className="chbody" style={{ '--ch': `var(${LCH[cm][1]})` }}>{body}</div>
    </Card>
  );
};

export const Comm = ({ M, ...p }) => <ContactPanel what="lead" types={M('Activity Type')} {...p} />;
export const OppComm = (p) => <ContactPanel what="opportunity" types={['Call', 'Meeting', 'Demo', 'Email', 'To-do']} {...p} />;
