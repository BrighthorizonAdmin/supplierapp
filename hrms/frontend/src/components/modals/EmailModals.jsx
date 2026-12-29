import { useEffect, useMemo, useState } from 'react';
import Modal from '../common/Modal.jsx';
import Icon from '../common/Icon.jsx';
import Pill from '../common/Pill.jsx';
import { mailApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { closeModal, openModal, toast } from '../../utils/ui.js';
import { fmtDY } from '../../utils/format.js';

const STATUS_TONE = { accepted: 'good', queued: 'warn', failed: 'bad', skipped: 'neu' };
const STATUS_TEXT = { accepted: 'Accepted by Microsoft (delivery not confirmed)', queued: 'Waiting to retry', failed: 'Failed', skipped: 'Not sent' };
const when = d => (d ? `${fmtDY(String(d).slice(0, 10))} ${new Date(d).toTimeString().slice(0, 5)}` : '');

// Email settings of the signed-in person: the official mailbox, their own Outlook account, what they get by email, and the log.
export function EmailSettingsModal() {
  const [st, setSt] = useState(null), [prefs, setPrefs] = useState(null), [busy, setBusy] = useState(false);
  const load = async () => { try { const [s, p] = await Promise.all([mailApi.status(), mailApi.prefs()]); setSt(s); setPrefs(p); } catch (err) { toast(errorText(err)); } };
  useEffect(() => { load(); }, []);
  const run = async fn => { if (busy) return; setBusy(true); try { await fn(); } catch (err) { toast(errorText(err)); } finally { setBusy(false); } };
  const connect = () => run(async () => { const r = await mailApi.connectUrl(); window.location.assign(r.url); }); // Microsoft's own sign-in page
  const disconnect = () => run(async () => { toast((await mailApi.disconnect()).message); await load(); });
  const setCat = (key, on) => run(async () => { const r = await mailApi.setPrefs({ [key]: on }); setPrefs(r); toast(r.message); });
  const acc = st && st.account;
  return (
    <Modal title="Email settings" sub="Who emails come from, and which ones you get" wide footer={<button type="button" className="btn btn-p" onClick={closeModal}>Done</button>}>
      {!st ? <p className="text-[12.5px] text-muted">Loading…</p> : <>
        <section className="mb-5" data-mail-official>
          <div className="text-[12px] font-semibold text-muted mb-1.5">Official HR mailbox</div>
          <p className="text-[12.5px]">Automatic emails, login codes, password resets and official HR messages always come from <b>{st.official.address || 'the official HR mailbox'}</b>, never from a person's own mailbox.</p>
          <div className="mt-2 flex flex-wrap gap-2">{st.official.configured ? <Pill tone="good" icon="check">Set up · {st.official.via}</Pill> : <Pill tone="warn" icon="triangle-alert">Not set up yet: no email is sent</Pill>}
            {st.testAllowList ? <Pill tone="info">Test server: email goes only to approved test addresses</Pill> : null}</div>
        </section>
        <section className="mb-5" data-mail-account>
          <div className="text-[12px] font-semibold text-muted mb-1.5">My Outlook account</div>
          <p className="text-[12.5px] mb-2">Used only for emails you write here. You sign in at Microsoft; the HRMS never sees your password, and only your own work account can be connected.</p>
          {acc && acc.connected ? <div className="flex flex-wrap items-center gap-2"><Pill tone="good" icon="mail-check">Connected: {acc.address}</Pill><span className="flex-1" />
            <button type="button" className="btn btn-s" disabled={busy} onClick={() => openModal(<ComposeModal />)} data-mail-compose><Icon name="pen-line" />Write an email</button>
            <button type="button" className="btn btn-s" disabled={busy} onClick={disconnect} data-mail-disconnect><Icon name="unlink" />Disconnect</button></div>
            : acc && acc.status === 'reconnect' ? <div className="flex flex-wrap items-center gap-2"><Pill tone="warn">The connection to {acc.address} expired</Pill><button type="button" className="btn btn-p" disabled={busy || !st.outlook.available} onClick={connect}><Icon name="mail" />Connect again</button></div>
            : st.outlook.available ? <button type="button" className="btn btn-p" disabled={busy} onClick={connect} data-mail-connect><Icon name="mail" />Connect my Outlook account</button>
            : <p className="text-[12.5px] rounded-[10px] t-neu p-3" data-mail-unavailable>Outlook accounts are not set up on this server yet. Your Microsoft 365 administrator registers the app first.</p>}
          {st.canSendOfficial ? <div className="mt-2"><button type="button" className="btn btn-g" onClick={() => openModal(<ComposeModal />)} data-mail-compose-official><Icon name="megaphone" />Write an official HR email</button></div> : null}
        </section>
        {prefs ? <section className="mb-4" data-mail-prefs>
          <div className="text-[12px] font-semibold text-muted mb-1.5">What you get by email</div>
          <ul className="divide-y divide-line">{prefs.categories.map(c => <li key={c.key} className="flex items-center gap-2 py-2 text-[12.5px]" data-mail-cat={c.key}>
            <span className="flex-1">{c.label}{c.essential ? <span className="block text-[11px] text-muted">Always on: security and official HR messages</span> : null}</span>
            <input type="checkbox" aria-label={`${c.label} by email`} checked={c.email} disabled={c.essential || busy} onChange={e => setCat(c.key, e.target.checked)} /></li>)}</ul>
        </section> : null}
        <button type="button" className="btn btn-g" onClick={() => openModal(<EmailLogModal />)} data-mail-log><Icon name="scroll-text" />{st.canSendOfficial ? 'Email log' : 'Emails I wrote'}</button>
      </>}
    </Modal>
  );
}

// Write an email. Recipients are only the people the server allows for this role; HR and Admin may send it as official HR.
export function ComposeModal() {
  const [st, setSt] = useState(null), [list, setList] = useState([]), [q, setQ] = useState(''), [picked, setPicked] = useState([]), [official, setOfficial] = useState(false);
  useEffect(() => { Promise.all([mailApi.status(), mailApi.recipients()]).then(([s, r]) => { setSt(s); setList(r.items); if (!(s.account && s.account.connected) && r.canSendOfficial) setOfficial(true); }).catch(err => toast(errorText(err))); }, []);
  const shown = useMemo(() => list.filter(r => !q || (r.name + r.email + r.employeeId + r.why).toLowerCase().includes(q.toLowerCase())), [list, q]);
  const toggle = e => setPicked(p => (p.includes(e) ? p.filter(x => x !== e) : [...p, e]));
  const personalOk = st && st.account && st.account.connected;
  const from = !st ? '' : official ? `${st.official.address} (official HR)` : personalOk ? st.account.address : '';
  const onSubmit = d => {
    if (!picked.length) { toast('Choose at least one recipient'); return false; }
    if (!official && !personalOk) { toast('Connect your Outlook account first'); return false; }
    return mailApi.send({ to: picked, subject: d.subject, body: d.body, official }).then(r => r.message);
  };
  return (
    <Modal title={official ? 'Official HR email' : 'Write an email'} sub={from ? `From ${from}` : 'Connect your Outlook account to send from it'} wide submit="Send" onSubmit={onSubmit}>
      {st && st.canSendOfficial ? <label className="flex items-center gap-2 text-[12.5px] mb-3"><input type="checkbox" checked={official} onChange={e => setOfficial(e.target.checked)} data-mail-official-toggle />Send as official HR from {st.official.address} (your name is recorded as the writer)</label> : null}
      <div className="text-[12px] font-semibold text-muted mb-1">To</div>
      <input className="field mb-2" placeholder="Search people you can email" value={q} onChange={e => setQ(e.target.value)} aria-label="Search recipients" />
      <div className="max-h-44 overflow-y-auto scroll-thin rounded-[10px] border border-line mb-3" data-mail-recipients>
        {shown.length ? shown.map(r => <label key={r.email} className="flex items-center gap-2 px-3 py-1.5 text-[12.5px] border-b border-line last:border-0"><input type="checkbox" checked={picked.includes(r.email)} onChange={() => toggle(r.email)} /><span className="flex-1 min-w-0 truncate">{r.name} <span className="text-muted">· {r.email}</span></span><span className="text-[11px] text-muted">{r.why}</span></label>)
          : <p className="px-3 py-2 text-[12.5px] text-muted">{list.length ? 'Nobody matches.' : 'Loading…'}</p>}
      </div>
      {picked.length ? <p className="text-[11.5px] text-muted mb-2">{picked.length} recipient{picked.length === 1 ? '' : 's'}{official ? ' (in Bcc)' : ''}</p> : null}
      <label className="block mb-2"><span className="text-[12px] font-semibold text-muted">Subject</span><input name="subject" className="field mt-1" maxLength={200} required /></label>
      <label className="block"><span className="text-[12px] font-semibold text-muted">Message</span><textarea name="body" className="field mt-1 !h-40 py-2" maxLength={20000} required /></label>
    </Modal>
  );
}

// The delivery log: HR and Admin see every email; others the emails they wrote. "Accepted" never means "delivered".
export function EmailLogModal() {
  const [rows, setRows] = useState(null), [status, setStatus] = useState('');
  useEffect(() => { mailApi.logs(status ? { status } : undefined).then(r => setRows(r.items)).catch(err => toast(errorText(err))); }, [status]);
  return (
    <Modal title="Email log" sub="Accepted means Microsoft took the email; it does not confirm it reached the inbox" wide footer={<button type="button" className="btn btn-p" onClick={closeModal}>Done</button>}>
      <select className="field !w-auto mb-3" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status"><option value="">Every status</option>{Object.entries(STATUS_TEXT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      {!rows ? <p className="text-[12.5px] text-muted">Loading…</p> : rows.length ? <ul className="divide-y divide-line" data-mail-log-rows>{rows.map(r => <li key={r.emailId} className="py-2 text-[12.5px]">
        <div className="flex flex-wrap items-center gap-2"><span className="font-medium flex-1 min-w-[180px]">{r.subject || '(no subject)'}</span><Pill tone={STATUS_TONE[r.status]}>{STATUS_TEXT[r.status]}</Pill></div>
        <div className="text-[11.5px] text-muted mt-0.5">{r.emailId} · {when(r.createdAt)} · from {r.sender}{r.official ? ' (official)' : ''} · {r.event}{r.composedBy ? ` · written by ${r.composedBy}` : ''} · to {r.to.length > 3 ? `${r.to.slice(0, 3).join(', ')} +${r.to.length - 3}` : r.to.join(', ')}{r.attempts > 1 ? ` · ${r.attempts} tries` : ''}</div>
        {r.reason ? <div className="text-[11.5px] mt-0.5">{r.reason}</div> : null}</li>)}</ul> : <p className="text-[12.5px] text-muted">No emails yet.</p>}
    </Modal>
  );
}
