/**
 * Microsoft identity platform and Microsoft Graph calls (plain fetch, no extra package).
 * Official mailbox: app-only token (client credentials), POST /users/{official}/sendMail; Exchange must restrict the app to that mailbox.
 * Personal mailbox: authorization code flow with PKCE, delegated Mail.Send, POST /me/sendMail (always sends as the signed-in person).
 * Tokens and secrets never leave this module except as encrypted values (services/mail/index.js), and are never logged.
 */
const crypto = require('crypto');

// a stand-in Microsoft can be used for tests, never in production
const base = (k, def) => (process.env.NODE_ENV !== 'production' && process.env[k] ? process.env[k].replace(/\/$/, '') : def);
const LOGIN = () => base('MS_LOGIN_BASE', 'https://login.microsoftonline.com');
const GRAPH = () => base('MS_GRAPH_BASE', 'https://graph.microsoft.com');
const DELEGATED_SCOPES = 'openid profile email offline_access User.Read Mail.Send';

const appConfigured = () => Boolean(process.env.MS_TENANT_ID && process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET);
const delegatedConfigured = () => appConfigured() && Boolean(process.env.MS_REDIRECT_URI);
/** Tenants whose people may connect a mailbox: MS_ALLOWED_TENANTS (comma separated), else the app's own tenant. */
const allowedTenants = () => (process.env.MS_ALLOWED_TENANTS || process.env.MS_TENANT_ID || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
/** Where people sign in: the app's tenant, or "organizations" when several tenants are allowed (multi-tenant app). */
const authTenant = () => (allowedTenants().length > 1 ? 'organizations' : process.env.MS_TENANT_ID);

class GraphError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
  get transient() { return !this.status || this.status === 429 || this.status >= 500; }
}
const short = s => String(s || '').replace(/\s+/g, ' ').slice(0, 200);

async function tokenRequest(tenant, form) {
  let res;
  try { res = await fetch(`${LOGIN()}/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form), signal: AbortSignal.timeout(15000) }); }
  catch (e) { throw new GraphError(0, 'network', `Microsoft sign-in could not be reached (${short(e.cause && e.cause.code || e.message)})`); }
  const j = await res.json().catch(() => ({}));
  // error_description can echo request details; only Microsoft's error code and the first line are kept
  if (!res.ok) throw new GraphError(res.status, j.error || 'token_error', `Microsoft sign-in refused: ${j.error || res.status}${j.error_description ? ' – ' + short(String(j.error_description).split(/\r?\n/)[0]) : ''}`);
  return j;
}

let appToken = { value: '', exp: 0 };
async function appAccessToken() {
  if (appToken.value && appToken.exp - Date.now() > 120000) return appToken.value;
  const j = await tokenRequest(process.env.MS_TENANT_ID, { client_id: process.env.MS_CLIENT_ID, client_secret: process.env.MS_CLIENT_SECRET, grant_type: 'client_credentials', scope: 'https://graph.microsoft.com/.default' });
  appToken = { value: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return appToken.value;
}
const forgetAppToken = () => { appToken = { value: '', exp: 0 }; };

const pkce = () => { const verifier = crypto.randomBytes(48).toString('base64url'); return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') }; };
function authorizeUrl({ state, challenge, loginHint }) {
  const q = new URLSearchParams({ client_id: process.env.MS_CLIENT_ID, response_type: 'code', redirect_uri: process.env.MS_REDIRECT_URI, response_mode: 'query', scope: DELEGATED_SCOPES, state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' });
  if (loginHint) q.set('login_hint', loginHint);
  return `${LOGIN()}/${encodeURIComponent(authTenant())}/oauth2/v2.0/authorize?${q}`;
}
const delegatedForm = extra => ({ client_id: process.env.MS_CLIENT_ID, client_secret: process.env.MS_CLIENT_SECRET, scope: DELEGATED_SCOPES, ...extra });
const exchangeCode = (code, verifier) => tokenRequest(authTenant(), delegatedForm({ grant_type: 'authorization_code', code, redirect_uri: process.env.MS_REDIRECT_URI, code_verifier: verifier }));
const refresh = (refreshToken, tenant) => tokenRequest(tenant || authTenant(), delegatedForm({ grant_type: 'refresh_token', refresh_token: refreshToken }));

/** Claims of the ID token. It comes straight from Microsoft's token endpoint over TLS, so it is read, not re-verified; /me confirms the identity. */
function idClaims(idToken) {
  try { return JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8')); } catch { return {}; }
}

async function graphCall(token, method, path, body) {
  let res;
  try { res = await fetch(`${GRAPH()}/v1.0${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) }); }
  catch (e) { throw new GraphError(0, 'network', `Microsoft Graph could not be reached (${short(e.cause && e.cause.code || e.message)})`); }
  const requestId = res.headers.get('request-id') || res.headers.get('client-request-id') || '';
  if (!res.ok) { const j = await res.json().catch(() => ({})); const e = j.error || {}; throw Object.assign(new GraphError(res.status, e.code || 'graph_error', `Microsoft Graph refused (${res.status}${e.code ? ' ' + e.code : ''})${e.message ? ': ' + short(e.message) : ''}`), { requestId }); }
  return { status: res.status, requestId, json: res.status === 202 || res.status === 204 ? null : await res.json().catch(() => null) };
}
const me = token => graphCall(token, 'GET', '/me?$select=id,mail,userPrincipalName,displayName').then(r => r.json);

/** message: { subject, text, html?, to: [], bcc: [], attachments: [{ filename, content (Buffer|string), contentType }] } */
function graphMessage(m) {
  const files = (m.attachments || []).map(a => {
    const buf = Buffer.isBuffer(a.content) ? a.content : Buffer.from(String(a.content || ''), 'utf8');
    if (buf.length > 3 * 1024 * 1024) throw new GraphError(400, 'attachment_too_large', `${a.filename} is over 3 MB`);
    return { '@odata.type': '#microsoft.graph.fileAttachment', name: a.filename, contentType: String(a.contentType || 'application/octet-stream').split(';')[0], contentBytes: buf.toString('base64') };
  });
  const rcpt = list => (list || []).map(address => ({ emailAddress: { address } }));
  return { subject: m.subject, body: m.html ? { contentType: 'HTML', content: m.html } : { contentType: 'Text', content: m.text || '' }, toRecipients: rcpt(m.to), bccRecipients: rcpt(m.bcc), ...(files.length ? { attachments: files } : {}) };
}
/** 202 = Microsoft accepted the message for sending. That is not proof the recipient received it. */
async function sendMail(token, mailboxPath, message) {
  const r = await graphCall(token, 'POST', `${mailboxPath}/sendMail`, { message: graphMessage(message), saveToSentItems: true });
  return { requestId: r.requestId };
}

module.exports = { appConfigured, delegatedConfigured, allowedTenants, authTenant, GraphError, appAccessToken, forgetAppToken, pkce, authorizeUrl, exchangeCode, refresh, idClaims, me, sendMail };
