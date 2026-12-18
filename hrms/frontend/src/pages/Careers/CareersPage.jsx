// Public careers page (#/careers): open roles and an application form. No sign-in needed.
// Reads GET /api/public/jobs and sends POST /api/public/jobs/:id/apply (multipart) with a Google reCAPTCHA v2 token
// ("captcha"); the server checks the token with Google before accepting anything. The site key comes from GET /api/public/jobs.
import { useEffect, useRef, useState } from 'react';
import Icon from '../../components/common/Icon.jsx';
import { careersApi } from '../../api/services.js';
import { errorText, serverPending } from '../../api/client.js';

const SOURCES = ['Website', 'LinkedIn', 'Naukri', 'Referral', 'Campus', 'Walk-in'];

// Loads Google's reCAPTCHA script once (explicit rendering) and resolves with window.grecaptcha.
let rcLoad = null;
function loadRecaptcha() {
  if (window.grecaptcha && window.grecaptcha.render) return Promise.resolve(window.grecaptcha);
  if (!rcLoad) rcLoad = new Promise((resolve, reject) => {
    window.__rcReady = () => resolve(window.grecaptcha);
    const s = document.createElement('script');
    s.src = 'https://www.google.com/recaptcha/api.js?onload=__rcReady&render=explicit';
    s.async = true; s.defer = true; s.onerror = () => { rcLoad = null; reject(new Error('The “I\'m not a robot” check could not load. Check your connection and reload the page.')); };
    document.head.appendChild(s);
  });
  return rcLoad;
}

// The "I'm not a robot" checkbox. onToken gets the token, or '' when it expires.
function Captcha({ siteKey, onToken, widgetRef }) {
  const box = useRef(null), [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    loadRecaptcha().then(g => { if (alive && box.current && !box.current.childNodes.length) widgetRef.current = g.render(box.current, { sitekey: siteKey, callback: onToken, 'expired-callback': () => onToken(''), 'error-callback': () => onToken('') }); })
      .catch(e => alive && setErr(e.message));
    return () => { alive = false; };
  }, [siteKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="sm:col-span-2">{err ? <p className="x-bad text-[12.5px]">{err}</p> : <div ref={box} data-captcha="" />}</div>;
}

export default function CareersPage() {
  const [d, setD] = useState({ loading: true });
  const [pick, setPick] = useState(null);
  useEffect(() => { careersApi.jobs().then(r => setD({ items: r.items || [], company: r.company, siteKey: r.captcha && r.captcha.siteKey, open: r.applicationsOpen !== false })).catch(err => setD({ error: serverPending(err) ? 'pending' : errorText(err) })); }, []);
  const company = d.company || 'Bhave Technologies';
  return (
    <div className="min-h-full bg-[rgb(var(--fill))]">
      <header className="bg-surface border-b border-line"><div className="max-w-4xl mx-auto px-5 py-8">
        <div className="text-[12px] font-semibold uppercase tracking-[.08em] text-acc">Careers</div>
        <h1 className="font-display text-[26px] font-semibold mt-1">Work with {company}</h1>
        <p className="text-[13.5px] text-muted mt-1">Open roles in our teams. Apply in a couple of minutes: our HR team reads every application.</p>
      </div></header>
      <main className="max-w-4xl mx-auto px-5 py-6">
        {d.loading ? <p className="text-[13px] text-muted" role="status">Loading open roles…</p>
          : d.error ? <div className="panel p-6 text-center text-[13px]">{d.error === 'pending' ? 'Our careers page is not open yet. Please check back soon.' : d.error}</div>
          : !d.items.length ? <div className="panel p-6 text-center text-[13px] text-muted">There are no open roles right now. Please check back soon.</div>
          : <div className="flex flex-col gap-3">{d.items.map(j => (
            <div key={j.id} className="panel p-5" data-job={j.id}>
              <div className="flex flex-wrap items-start gap-3">
                <div className="flex-1 min-w-0"><h2 className="font-display text-[16px] font-semibold">{j.title}</h2>
                  <div className="text-[12.5px] text-muted mt-0.5 flex flex-wrap gap-x-3"><span className="inline-flex items-center gap-1"><Icon name="briefcase" className="w-3.5 h-3.5" />{j.department}</span><span className="inline-flex items-center gap-1"><Icon name="map-pin" className="w-3.5 h-3.5" />{j.location}</span>{j.openings ? <span>{j.openings} opening{j.openings === 1 ? '' : 's'}</span> : null}</div></div>
                {d.open && d.siteKey ? <button type="button" className="btn btn-p" onClick={() => setPick(pick === j.id ? null : j.id)}>{pick === j.id ? 'Close' : 'Apply'}</button> : <span className="text-[12px] text-muted">Applications open soon</span>}
              </div>
              {j.description ? <p className="text-[13px] mt-3 whitespace-pre-wrap">{j.description}</p> : null}
              {pick === j.id ? <ApplyForm job={j} siteKey={d.siteKey} onDone={() => setPick(null)} /> : null}
            </div>
          ))}</div>}
      </main>
    </div>
  );
}

function ApplyForm({ job, siteKey, onDone }) {
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState(null), [token, setToken] = useState('');
  const widget = useRef(null);
  // a token works once: after every attempt the box is cleared and must be ticked again
  const resetCaptcha = () => { setToken(''); try { if (window.grecaptcha && widget.current !== null) window.grecaptcha.reset(widget.current); } catch (e) { /* widget gone */ } };
  const send = ev => {
    ev.preventDefault();
    const f = ev.currentTarget, fd = new FormData(f);
    const cv = fd.get('file');
    if (cv && cv.size > 5 * 1024 * 1024) return setMsg({ bad: 'The resume must be 5 MB or smaller.' });
    if (cv && cv.size && !/\.(pdf|jpe?g|png)$/i.test(cv.name)) return setMsg({ bad: 'The resume must be a PDF, JPG or PNG file.' });
    if (cv && !cv.size) fd.delete('file');
    if (!token) return setMsg({ bad: 'Tick “I\'m not a robot” before sending.' });
    fd.delete('g-recaptcha-response'); fd.set('captcha', token);
    setBusy(true); setMsg(null);
    careersApi.apply(job.id, fd).then(r => { setMsg({ ok: (r && r.message) || 'Thank you. Your application has been sent.' }); f.reset(); setTimeout(onDone, 2500); })
      .catch(err => setMsg({ bad: serverPending(err) ? 'Applications are not open yet. Please check back soon.' : errorText(err) }))
      .finally(() => { setBusy(false); resetCaptcha(); });
  };
  const fld = (name, label, props = {}) => <label className="block"><span className="block text-[12px] font-medium mb-1">{label}{props.required ? <span className="x-bad"> *</span> : null}</span><input name={name} className="field !h-9" {...props} /></label>;
  return (
    <form onSubmit={send} className="mt-4 pt-4 border-t border-line grid sm:grid-cols-2 gap-3">
      {fld('name', 'Full name', { required: true, minLength: 2, maxLength: 100, autoComplete: 'name' })}
      {fld('phone', 'Mobile', { required: true, type: 'tel', pattern: '[0-9+ \\(\\)\\-]{10,20}' /* HR-097: escaped, or Chrome (v-flag patterns) rejects it and the form cannot be sent */, title: 'A 10-digit mobile number', autoComplete: 'tel' })}
      {fld('email', 'Email', { required: true, type: 'email', autoComplete: 'email' })}
      {fld('experience', 'Experience (years)', { type: 'number', min: 0, max: 60, step: 0.5, defaultValue: 0 })}
      {fld('expectedCtc', 'Expected CTC (₹ a year)', { type: 'number', min: 0, step: 10000 })}
      <label className="block"><span className="block text-[12px] font-medium mb-1">How did you hear about us?</span><select name="source" className="field !h-9" defaultValue="Website">{SOURCES.map(s => <option key={s}>{s}</option>)}</select></label>
      <label className="block sm:col-span-2"><span className="block text-[12px] font-medium mb-1">Resume (PDF, JPG or PNG, up to 5 MB)<span className="x-bad"> *</span></span><input name="file" type="file" required accept=".pdf,.jpg,.jpeg,.png" className="field !h-auto py-1.5" /></label>
      <label className="sm:col-span-2 flex items-start gap-2 text-[12px] text-muted"><input type="checkbox" required className="mt-0.5" />I agree that my details are used to consider me for this and similar roles.</label>
      <Captcha siteKey={siteKey} onToken={setToken} widgetRef={widget} />
      {msg ? <p className={`sm:col-span-2 text-[12.5px] ${msg.ok ? 'x-good' : 'x-bad'}`} role="status">{msg.ok || msg.bad}</p> : null}
      <div className="sm:col-span-2 flex justify-end"><button type="submit" className="btn btn-p" disabled={busy}>{busy ? 'Sending…' : 'Send application'}</button></div>
    </form>
  );
}
