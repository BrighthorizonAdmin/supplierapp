/**
 * The one way the HRMS sends email.
 *
 * Senders
 *  - official: the official HR mailbox (MAIL_OFFICIAL_ADDRESS, myhr@buvvas.com). Every automatic email, every login and reset code,
 *    every official HR communication. Microsoft Graph with an app-only token; if Graph is not set up, the existing SMTP settings may
 *    send it, but only when their sender IS the official address. Never a person's mailbox.
 *  - personal: a person's own connected Outlook mailbox (delegated token), only for emails that person writes in the HRMS.
 *
 * Status in email_logs: queued → accepted (the provider took it; NOT proof of delivery) | failed (refused or retries used up)
 * | skipped (preference, allow-list, duplicate, not configured). Transient errors are retried up to 3 times (1, 5, 15 minutes).
 * Login codes are sent at once with up to 3 quick tries and are never stored. Nothing here logs a token, secret, code or body.
 */
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const EmailLog = require('../../models/EmailLog');
const MailAccount = require('../../models/MailAccount');
const G = require('./graph');
const C = require('./crypto');
const E = require('./events');

const EMAIL_RX = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
const official = () => String(process.env.MAIL_OFFICIAL_ADDRESS || '').trim().toLowerCase();
const addrOf = from => { const m = String(from || '').match(/<([^>]+)>/); return (m ? m[1] : String(from || '')).trim().toLowerCase(); };
const smtpConfigured = () => Boolean(process.env.SMTP_HOST && process.env.MAIL_FROM);
/** The existing SMTP settings may send official mail only if their sender is the official mailbox. */
const smtpOfficial = () => smtpConfigured() && !!official() && addrOf(process.env.MAIL_FROM) === official();
const graphOfficial = () => G.appConfigured() && !!official();
const officialConfigured = () => graphOfficial() || smtpOfficial();
const personalConfigured = () => G.delegatedConfigured() && C.configured();

/** Outside production, email goes only to MAIL_ALLOWLIST (empty = nobody), so a test or development database never emails real people.
 *  Entries are addresses, or @domain for a whole test domain (e.g. @test.local). */
function allowList() {
  const set = String(process.env.MAIL_ALLOWLIST || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (process.env.NODE_ENV === 'production' && !set.length) return null; // production: no list
  return new Set(set);
}

let transporter = null;
function smtp() {
  if (!transporter) transporter = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT) || 587, secure: process.env.SMTP_SECURE === 'true', auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined });
  return transporter;
}

const newId = () => 'EM-' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(3).toString('hex').toUpperCase();
const BACKOFF = [60e3, 5 * 60e3, 15 * 60e3];

/** The personal mailbox's access token, refreshed when needed. Marks the account for reconnecting if Microsoft refuses. */
async function personalToken(userId) {
  const acc = await MailAccount.findOne({ user: userId }).select('+refreshTokenEnc +accessTokenEnc');
  if (!acc) throw Object.assign(new Error('Connect your Outlook account first (Notification settings › Email).'), { permanent: true });
  if (acc.status !== 'connected') throw Object.assign(new Error('Your Outlook connection has expired. Connect it again.'), { permanent: true });
  // tokens that cannot be decrypted (MAIL_TOKEN_KEY changed): the person connects again
  const open = box => { try { return C.decrypt(box); } catch { return null; } };
  const reconnect = async () => { await MailAccount.updateOne({ _id: acc._id }, { $set: { status: 'reconnect' }, $unset: { accessTokenEnc: 1 } }); return Object.assign(new Error('Your Outlook connection has expired. Connect it again.'), { permanent: true }); };
  if (acc.accessTokenEnc && acc.accessExpiresAt && acc.accessExpiresAt.getTime() - Date.now() > 120000) { const t = open(acc.accessTokenEnc); if (t) return { token: t, acc }; }
  const rt = open(acc.refreshTokenEnc);
  if (!rt) throw await reconnect();
  let j;
  try { j = await G.refresh(rt, acc.tenantId); }
  catch (e) {
    if (e.transient) throw e;
    await MailAccount.updateOne({ _id: acc._id }, { $set: { status: 'reconnect' }, $unset: { accessTokenEnc: 1 } });
    throw Object.assign(new Error('Your Outlook connection has expired. Connect it again.'), { permanent: true });
  }
  await MailAccount.updateOne({ _id: acc._id }, { $set: { accessTokenEnc: C.encrypt(j.access_token), accessExpiresAt: new Date(Date.now() + (Number(j.expires_in) || 3600) * 1000), ...(j.refresh_token ? { refreshTokenEnc: C.encrypt(j.refresh_token) } : {}) } });
  return { token: j.access_token, acc };
}

/** One try at handing the message to a provider. Returns { provider, sender, ref } or throws (err.transient / err.permanent). */
async function handOver(log, payload, user) {
  const msg = { subject: log.subject, text: payload.text, html: payload.html, to: payload.to || [], bcc: payload.bcc || [], attachments: payload.attachments || [] };
  if (!log.official) {
    const { token, acc } = await personalToken(user);
    if (addrOf(acc.address) !== addrOf(log.sender)) throw Object.assign(new Error('The connected mailbox is not this sender.'), { permanent: true });
    const r = await G.sendMail(token, '/me', msg); // /me: always the signed-in person, never anyone else
    await MailAccount.updateOne({ _id: acc._id }, { $set: { lastUsedAt: new Date() } });
    return { provider: 'graph', ref: r.requestId };
  }
  if (graphOfficial()) {
    try {
      const r = await G.sendMail(await G.appAccessToken(), `/users/${encodeURIComponent(official())}`, msg);
      return { provider: 'graph', ref: r.requestId };
    } catch (e) {
      if (e.status === 401) G.forgetAppToken();
      // optional: the same official address through SMTP (MAIL_SMTP_FALLBACK=true); never a person's mailbox
      if (!(process.env.MAIL_SMTP_FALLBACK === 'true' && smtpOfficial())) throw e;
    }
  }
  if (smtpOfficial()) {
    const info = await smtp().sendMail({ from: process.env.MAIL_FROM, to: msg.to.length ? msg.to : process.env.MAIL_FROM, bcc: msg.bcc, subject: msg.subject, text: msg.text, ...(msg.html ? { html: msg.html } : {}), ...(msg.attachments.length ? { attachments: msg.attachments } : {}) });
    return { provider: 'smtp', ref: String(info.messageId || '').slice(0, 120) };
  }
  throw Object.assign(new Error('The official mailbox is not configured'), { permanent: true, notConfigured: true });
}

const transientErr = e => !e.permanent && (e.transient === true || (e.transient === undefined && (/ECONN|ETIMEDOUT|EAI_AGAIN|ESOCKET/.test(String(e.code || e.message)) || (e.responseCode >= 400 && e.responseCode < 500))));

async function attempt(log, payload, { quick = false } = {}) {
  const tries = quick ? 3 : 1;
  for (let i = 0; i < tries; i++) {
    const n = log.attempts + 1;
    try {
      const r = await handOver(log, payload, log.composedBy && log.composedBy.user);
      await EmailLog.updateOne({ _id: log._id }, { $set: { status: 'accepted', provider: r.provider, providerRef: r.ref || '', attempts: n, acceptedAt: new Date(), updatedAt: new Date(), reason: '', nextAttemptAt: null, payload: null } });
      return { status: 'accepted', provider: r.provider };
    } catch (e) {
      log.attempts = n;
      const why = String(e.message || 'failed').slice(0, 280);
      if (e.notConfigured) { await EmailLog.updateOne({ _id: log._id }, { $set: { status: 'skipped', reason: 'Email is not configured (official mailbox)', attempts: 0, updatedAt: new Date(), payload: null } }); return { status: 'skipped', reason: 'not configured' }; }
      const retry = transientErr(e) && n < log.maxAttempts;
      if (retry && quick && i < tries - 1) { await new Promise(r => setTimeout(r, 800)); continue; }
      if (retry && !quick) {
        await EmailLog.updateOne({ _id: log._id }, { $set: { status: 'queued', attempts: n, reason: why, nextAttemptAt: new Date(Date.now() + BACKOFF[Math.min(n - 1, 2)]), updatedAt: new Date() } });
        return { status: 'queued', reason: why };
      }
      await EmailLog.updateOne({ _id: log._id }, { $set: { status: 'failed', attempts: n, reason: why, nextAttemptAt: null, updatedAt: new Date(), payload: null } });
      console.error(`[mail] ${log.emailId} failed (${log.event}): ${why}`);
      return { status: 'failed', reason: why };
    }
  }
  return { status: 'failed', reason: 'unknown' };
}

/**
 * Send one message. opts:
 *  event (events.js key), to [], bcc [], subject?, text, html?, attachments?,
 *  personal: { user, address } to send from that person's own mailbox (compose only), composedBy/approvedBy { user, name },
 *  dedupeKey (same key + recipients within 10 minutes = sent once), secret: true for login codes (sent now, never stored).
 * Returns { emailId, status, reason, recipients }.
 */
async function send(opts) {
  const ev = E.eventOf(opts.event) || E.eventOf('notice');
  const personal = !!opts.personal;
  const clean = list => [...new Set((list || []).map(a => String(a || '').trim().toLowerCase()).filter(a => EMAIL_RX.test(a)))];
  let to = clean(opts.to), bcc = clean(opts.bcc).filter(a => !to.includes(a));
  const subject = String(opts.subject || ev.subject || 'Buvvas HRMS').slice(0, 250);
  const base = {
    emailId: newId(), event: ev.key, category: ev.category, official: !personal,
    sender: personal ? addrOf(opts.personal.address) : official(), to: [...to, ...bcc], subject,
    composedBy: opts.composedBy || {}, approvedBy: opts.approvedBy || {}, dedupeKey: opts.dedupeKey || undefined,
  };
  const skip = async reason => { await EmailLog.create({ ...base, status: 'skipped', reason }); return { emailId: base.emailId, status: 'skipped', reason, recipients: base.to.length }; };
  if (!base.to.length) return skip('No valid recipient');
  const list = allowList();
  if (list) {
    const keep = a => list.has(a) || list.has(a.slice(a.indexOf('@'))), dropped = base.to.filter(a => !keep(a));
    to = to.filter(keep); bcc = bcc.filter(keep); base.to = [...to, ...bcc];
    if (!base.to.length) return skip(list.size ? 'Not on the test allow-list (MAIL_ALLOWLIST)' : 'No test allow-list is set (MAIL_ALLOWLIST), so nothing is sent outside production');
    if (dropped.length) base.reason = `${dropped.length} recipient(s) left out: not on the test allow-list`;
  }
  if (base.dedupeKey && await EmailLog.exists({ dedupeKey: base.dedupeKey, to: { $all: base.to }, status: { $in: ['queued', 'accepted'] }, createdAt: { $gte: new Date(Date.now() - 10 * 60e3) } })) return skip('Duplicate: the same email went out in the last 10 minutes');
  if (personal ? !personalConfigured() : !officialConfigured()) return skip(personal ? 'Outlook accounts are not configured on this server' : 'Email is not configured (official mailbox)');
  const payload = { text: opts.text || '', html: opts.html || '', to, bcc, attachments: (opts.attachments || []).map(a => ({ filename: a.filename, contentType: a.contentType, content: Buffer.isBuffer(a.content) ? a.content.toString('base64') : Buffer.from(String(a.content || ''), 'utf8').toString('base64'), b64: true })) };
  const log = await EmailLog.create({ ...base, status: 'queued', ...(opts.secret ? {} : { payload }) });
  const r = await attempt(log, decode(payload), { quick: !!opts.secret });
  return { emailId: base.emailId, status: r.status, reason: r.reason || base.reason || '', recipients: base.to.length };
}
const decode = p => ({ ...p, attachments: (p.attachments || []).map(a => ({ filename: a.filename, contentType: a.contentType, content: a.b64 ? Buffer.from(a.content, 'base64') : a.content })) });

/** Scheduler (services/jobs.js, every minute): queued emails whose retry time has come. */
async function retryDue() {
  let n = 0;
  for (let i = 0; i < 20; i++) {
    const log = await EmailLog.findOneAndUpdate({ status: 'queued', nextAttemptAt: { $lte: new Date() } }, { $set: { nextAttemptAt: new Date(Date.now() + 10 * 60e3) } }, { new: true }).select('+payload');
    if (!log) break;
    if (!log.payload) { await EmailLog.updateOne({ _id: log._id }, { $set: { status: 'failed', reason: 'Nothing to retry', nextAttemptAt: null } }); continue; }
    await attempt(log, decode(log.payload)); n++;
  }
  return n;
}

const APP = () => (process.env.PUBLIC_APP_URL || 'http://localhost:5000').replace(/\/$/, '');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** The HRMS email look: plain, branded, one link back to the right screen. */
function layout({ heading, lines, link, essential, footer }) {
  const url = link ? `${APP()}/#/${String(link).replace(/^\/+/, '')}` : APP();
  const text = `${heading ? heading + '\n\n' : ''}${lines.join('\n\n')}\n\nOpen Buvvas HRMS: ${url}\n\n${footer || (essential ? 'This is an official message from the HR team (' + official() + ').' : 'This is an automatic message from Buvvas HRMS (' + official() + '). You can switch these emails off in Buvvas HRMS › Notification settings › Email.')}`;
  const html = `<div style="font:14px/1.55 system-ui,-apple-system,'Segoe UI',sans-serif;color:#1d1d22;max-width:560px">
<div style="font-weight:700;font-size:13px;letter-spacing:.3px;color:#3e62d4;margin-bottom:14px">BUVVAS HRMS</div>
${heading ? `<p style="font-size:16px;font-weight:600;margin:0 0 10px">${esc(heading)}</p>` : ''}${lines.map(l => `<p style="margin:0 0 10px">${esc(l)}</p>`).join('')}
<p style="margin:18px 0"><a href="${esc(url)}" style="background:#3e62d4;color:#fff;text-decoration:none;padding:9px 16px;border-radius:8px;display:inline-block">Open Buvvas HRMS</a></p>
<p style="font-size:12px;color:#777;margin-top:22px">${esc(footer || (essential ? `This is an official message from the HR team (${official()}).` : `This is an automatic message from Buvvas HRMS (${official()}). You can switch these emails off in Buvvas HRMS › Notification settings › Email.`))}</p></div>`;
  return { text, html };
}

/**
 * Email copies of bell notifications (services/inbox.js). Only events in events.js; one email per person, to their login email,
 * from the official mailbox; non-essential categories respect each person's email preference. Never throws.
 */
async function notifyUsers(userIds, { email, text, link }) {
  try {
    // the same master switch as every other automatic email (announcements, holidays): off unless NOTIFY_EMAIL_ENABLED=true
    if (process.env.NOTIFY_EMAIL_ENABLED !== 'true') return 0;
    const ev = E.eventOf(email);
    if (!ev || !text) return 0;
    const User = require('../../models/User'), NotificationPref = require('../../models/NotificationPref');
    const users = await User.find({ _id: { $in: userIds }, isActive: true }, 'email').lean();
    const prefs = ev.essential ? new Map() : new Map((await NotificationPref.find({ user: { $in: users.map(u => u._id) } }, 'user emailOff').lean()).map(p => [String(p.user), p.emailOff || []]));
    let n = 0;
    for (const u of users) {
      if (!ev.essential && (prefs.get(String(u._id)) || []).includes(ev.category)) continue;
      const body = layout({ heading: ev.subject, lines: [text], link, essential: ev.essential });
      const r = await send({ event: ev.key, to: [u.email], subject: ev.subject, ...body, dedupeKey: crypto.createHash('sha1').update(`${ev.key}|${u._id}|${text}`).digest('base64url') });
      if (r.status === 'accepted' || r.status === 'queued') n++;
    }
    return n;
  } catch (e) { console.error('[mail]', e.message); return 0; }
}

module.exports = { send, retryDue, notifyUsers, layout, official, officialConfigured, personalConfigured, smtpConfigured, smtpOfficial, allowList, addrOf };
