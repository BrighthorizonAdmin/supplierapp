/**
 * /api/mail: your own Outlook connection, writing emails, email preferences and the delivery log.
 * Every rule is checked here, never only in the screen:
 *  - a person connects only their own mailbox (Microsoft's answer must match the login's own email, from an allowed tenant);
 *  - a written email goes from the writer's own connected mailbox, or, for HR and Admin only, from the official HR mailbox;
 *  - recipients: Employee → their manager, HR, Admin; Manager → their authorised team (the HRMS team scope), their manager, HR, Admin;
 *    HR and Admin → any active employee;
 *  - no token, secret or code is ever returned.
 */
const crypto = require('crypto');
const Employee = require('../models/Employee');
const User = require('../models/User');
const MailAccount = require('../models/MailAccount');
const MailOAuthState = require('../models/MailOAuthState');
const EmailLog = require('../models/EmailLog');
const NotificationPref = require('../models/NotificationPref');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const { selfEmployee } = require('../services/employeeAccess');
const G = require('../services/mail/graph');
const C = require('../services/mail/crypto');
const M = require('../services/mail');
const E = require('../services/mail/events');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const isOfficialRole = req => ['ADMIN', 'HR'].includes(req.role);
const accountOut = a => (a ? { connected: a.status === 'connected', status: a.status, address: a.address, displayName: a.displayName, connectedAt: a.connectedAt, lastUsedAt: a.lastUsedAt } : { connected: false });

/** GET /api/mail/status */
exports.status = async (req, res) => {
  const acc = await MailAccount.findOne({ user: req.user._id }).lean();
  ok(res, {
    official: { address: M.official(), configured: M.officialConfigured(), via: G.appConfigured() ? 'Microsoft Graph' : M.smtpOfficial() ? 'SMTP' : 'not configured' },
    outlook: { available: M.personalConfigured() },
    account: accountOut(acc),
    canSendOfficial: isOfficialRole(req),
    testAllowList: !!M.allowList(),
  });
};

/** GET /api/mail/oauth/start – the Microsoft sign-in address for connecting my own mailbox */
exports.oauthStart = async (req, res) => {
  if (!M.personalConfigured()) return T.fail(res, 503, 'Outlook accounts are not set up on this server yet (Microsoft app registration needed).');
  const state = crypto.randomBytes(24).toString('base64url'), { verifier, challenge } = G.pkce();
  await MailOAuthState.create({ _id: state, user: req.user._id, verifier });
  ok(res, { url: G.authorizeUrl({ state, challenge, loginHint: req.user.email }) });
};

/** GET /api/mail/oauth/callback – Microsoft sends the browser back here. The person is known only from the single-use state. */
exports.oauthCallback = async (req, res) => {
  const back = code => res.redirect(302, `/#/hr-me?mail=${encodeURIComponent(code)}`);
  const state = String(req.query.state || '');
  const st = state && await MailOAuthState.findOneAndDelete({ _id: state }).lean(); // single use
  if (!st || Date.now() - new Date(st.createdAt).getTime() > 600000) return back('expired');
  if (req.query.error) return back(req.query.error === 'access_denied' ? 'cancelled' : 'refused');
  if (!req.query.code) return back('refused');
  const user = await User.findById(st.user);
  if (!user || !user.isActive) return back('refused');
  let tok, me;
  try { tok = await G.exchangeCode(String(req.query.code), st.verifier); me = await G.me(tok.access_token); }
  catch (e) { console.error('[mail] Outlook connection failed:', e.message); return back('failed'); }
  const claims = G.idClaims(tok.id_token);
  const tid = String(claims.tid || '').toLowerCase(), address = String((me && (me.mail || me.userPrincipalName)) || '').toLowerCase();
  const fake = { user: { _id: user._id, name: user.name }, ip: req.ip, headers: req.headers, role: user.role };
  if (!G.allowedTenants().includes(tid)) { await S.audit(fake, 'Email', `Refused to connect an Outlook account from another organisation (${address || 'unknown'})`); return back('wrong_org'); }
  if (!address || address !== String(user.email || '').toLowerCase()) { await S.audit(fake, 'Email', `Refused to connect ${address || 'an Outlook account'}: it is not this login's own email`); return back('not_yours'); }
  if (!tok.refresh_token) return back('failed');
  await MailAccount.findOneAndUpdate({ user: user._id }, { $set: {
    address, displayName: String(me.displayName || '').slice(0, 120), tenantId: tid, msUserId: String(me.id || claims.oid || '').slice(0, 60),
    refreshTokenEnc: C.encrypt(tok.refresh_token), accessTokenEnc: C.encrypt(tok.access_token), accessExpiresAt: new Date(Date.now() + (Number(tok.expires_in) || 3600) * 1000),
    status: 'connected', connectedAt: new Date(),
  } }, { upsert: true });
  await S.audit(fake, 'Email', `Connected the Outlook account ${address}`);
  return back('connected');
};

/** DELETE /api/mail/account – disconnect my Outlook account (the stored tokens are deleted) */
exports.disconnect = async (req, res) => {
  const a = await MailAccount.findOneAndDelete({ user: req.user._id }).lean();
  if (!a) return T.fail(res, 404, 'No Outlook account is connected.');
  await S.audit(req, 'Email', `Disconnected the Outlook account ${a.address}`);
  ok(res, { message: `${a.address} disconnected. To remove the HRMS from your Microsoft account completely, also remove it at myapps.microsoft.com.` });
};

/** Who this login may write to: [{ employeeId, name, email, why }] */
async function allowedRecipients(req) {
  const role = req.role, me = await selfEmployee(req);
  const out = new Map();
  const add = (e, email, why) => { if (email && (!me || !e._id || !me._id.equals(e._id))) out.set(email.toLowerCase(), { employeeId: e.employeeId || '', name: e.name, email: email.toLowerCase(), why }); };
  const withLogins = async filter => {
    const emps = await Employee.find({ isActive: true, user: { $ne: null }, ...filter }, 'employeeId name user').lean();
    const users = new Map((await User.find({ _id: { $in: emps.map(e => e.user) }, isActive: true }, 'email').lean()).map(u => [String(u._id), u.email]));
    return emps.map(e => ({ ...e, email: users.get(String(e.user)) })).filter(e => e.email);
  };
  if (role === 'ADMIN' || role === 'HR') { for (const e of await withLogins({})) add(e, e.email, 'Employee'); return [...out.values()]; }
  // HR and Admin are always reachable
  const staff = await User.find({ role: { $in: ['HR', 'ADMIN'] }, isActive: true }, 'name email role').lean();
  for (const u of staff) { const e = await Employee.findOne({ user: u._id }, 'employeeId name').lean(); add(e || { name: u.name }, u.email, u.role === 'HR' ? 'HR' : 'Admin'); }
  if (me && me.reportingManager) for (const e of await withLogins({ _id: me.reportingManager })) add(e, e.email, 'Your manager');
  if (role === 'MANAGER') { const ids = await T.teamIds(req); for (const e of await withLogins({ _id: { $in: ids } })) add(e, e.email, 'Your team'); }
  return [...out.values()];
}

/** GET /api/mail/recipients */
exports.recipients = async (req, res) => ok(res, { items: (await allowedRecipients(req)).sort((a, b) => a.name.localeCompare(b.name)), canSendOfficial: isOfficialRole(req) });

const sent = new Map(); // writer → timestamps (at most 30 written emails an hour)
/** POST /api/mail/send { to: [email], subject, body, official?: true } */
exports.send = async (req, res) => {
  const b = req.body || {}, errs = [];
  const to = [...new Set((Array.isArray(b.to) ? b.to : []).map(x => String(x || '').trim().toLowerCase()).filter(Boolean))];
  const subject = T.clean(b.subject, 200), body = String(b.body || '').trim().slice(0, 20000), official = b.official === true;
  if (!to.length) errs.push(['to', 'Choose at least one recipient']);
  if (to.length > 50) errs.push(['to', 'At most 50 recipients']);
  if (subject.length < 2) errs.push(['subject', 'Add a subject']);
  if (body.length < 2) errs.push(['body', 'Write a message']);
  if (errs.length) return T.bad(res, errs);
  if (official && !isOfficialRole(req)) return T.fail(res, 403, 'Only HR and Admin can send official HR emails.');
  const allowed = new Map((await allowedRecipients(req)).map(r => [r.email, r]));
  const notAllowed = to.filter(x => !allowed.has(x));
  if (notAllowed.length) return T.fail(res, 403, `You cannot email ${notAllowed.length === 1 ? notAllowed[0] : notAllowed.length + ' of these people'} from the HRMS.`);
  const k = String(req.user._id), now = Date.now(), times = (sent.get(k) || []).filter(t => now - t < 3600e3);
  if (times.length >= 30) return T.fail(res, 429, 'You have sent 30 emails in the last hour. Try again later.');
  const writer = { user: req.user._id, name: await S.actorName(req) };
  let from = null;
  if (!official) {
    const acc = await MailAccount.findOne({ user: req.user._id }).lean();
    if (!acc || acc.status !== 'connected') return T.fail(res, 409, 'Connect your Outlook account first (Notification settings › Email).');
    from = { user: req.user._id, address: acc.address };
  }
  const html = `<div style="font:14px/1.55 system-ui,-apple-system,'Segoe UI',sans-serif;color:#1d1d22;white-space:pre-wrap">${body.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))}</div>${official ? `<p style="font-size:12px;color:#777;margin-top:18px">Official message from the HR team, written by ${writer.name.replace(/[<>&]/g, '')}.</p>` : ''}`;
  const r = await M.send({ event: official ? 'official_compose' : 'compose', to: official ? [] : to, bcc: official ? to : [], subject, text: body + (official ? `\n\nOfficial message from the HR team, written by ${writer.name}.` : ''), html, personal: from, composedBy: writer,
    dedupeKey: crypto.createHash('sha1').update(`${k}|${subject}|${body}|${to.join(',')}`).digest('base64url') });
  times.push(now); sent.set(k, times);
  await S.audit(req, 'Email', `${official ? 'Official email' : 'Email'} "${subject}" to ${to.length} recipient(s): ${r.status}`, r.emailId);
  const msg = { accepted: `Sent: Microsoft accepted the email (${r.emailId}). Delivery to the inbox is not confirmed.`, queued: `Waiting to retry (${r.emailId}): ${r.reason}`, skipped: `Not sent (${r.emailId}): ${r.reason}`, failed: `Not sent (${r.emailId}): ${r.reason}` }[r.status];
  ok(res, { message: msg, emailId: r.emailId, status: r.status }, r.status === 'accepted' || r.status === 'queued' ? 201 : 200);
};

/** GET /api/mail/logs?status=&q= – HR and Admin see every email; everyone else the emails they wrote */
exports.logs = async (req, res) => {
  const f = isOfficialRole(req) ? {} : { 'composedBy.user': req.user._id };
  if (['queued', 'accepted', 'failed', 'skipped'].includes(req.query.status)) f.status = req.query.status;
  const q = T.clean(req.query.q, 80);
  if (q) { const rx = new RegExp(T.esc(q), 'i'); f.$or = [{ subject: rx }, { to: rx }, { emailId: rx }, { event: rx }]; }
  const rows = await EmailLog.find(f).sort({ createdAt: -1 }).limit(200).lean();
  ok(res, { items: rows.map(r => ({ emailId: r.emailId, event: r.event, category: r.category, official: r.official, sender: r.sender, provider: r.provider, to: r.to, subject: r.subject, composedBy: r.composedBy && r.composedBy.name || '', approvedBy: r.approvedBy && r.approvedBy.name || '', status: r.status, reason: r.reason, attempts: r.attempts, createdAt: r.createdAt, acceptedAt: r.acceptedAt })) });
};

function prefsOut(p) {
  const off = new Set((p && p.emailOff) || []);
  return { categories: E.CATEGORIES.map(([key, label, essential]) => ({ key, label, essential, email: essential || !off.has(key) })) };
}
/** GET /api/mail/prefs */
exports.getPrefs = async (req, res) => ok(res, prefsOut(await NotificationPref.findOne({ user: req.user._id }, 'emailOff').lean()));
/** PUT /api/mail/prefs { categories: { key: true|false } } – essential categories cannot be switched off */
exports.setPrefs = async (req, res) => {
  const b = req.body || {}, cur = await NotificationPref.findOne({ user: req.user._id }, 'emailOff').lean(), off = new Set((cur && cur.emailOff) || []), errs = [];
  for (const [key, on] of Object.entries(b.categories && typeof b.categories === 'object' ? b.categories : {})) {
    const c = E.CATEGORIES.find(x => x[0] === key);
    if (!c) errs.push(['categories', `Unknown category: ${key}`]);
    else if (typeof on !== 'boolean') errs.push(['categories', `${c[1]}: on or off`]);
    else if (c[2] && !on) errs.push(['categories', `${c[1]} emails cannot be switched off`]);
    else if (on) off.delete(key); else off.add(key);
  }
  if (errs.length) return T.bad(res, errs);
  const doc = await NotificationPref.findOneAndUpdate({ user: req.user._id }, { $set: { emailOff: [...off], updatedAt: new Date() } }, { upsert: true, new: true }).lean();
  ok(res, { message: 'Email settings saved', ...prefsOut(doc) });
};
