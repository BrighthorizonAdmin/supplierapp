/**
 * Google reCAPTCHA v2 ("I'm not a robot" checkbox), checked on the server before a public form is accepted.
 *   RECAPTCHA_SITE_KEY     public key; the careers page receives it from GET /api/public/jobs
 *   RECAPTCHA_SECRET_KEY   secret key; stays on the server (.env, never committed)
 *   RECAPTCHA_HOSTNAMES    comma separated: the site hostnames a token must come from (required in production, HR-097)
 * Without both keys public applications are closed (never accepted unchecked).
 * RECAPTCHA_VERIFY_URL may point to a local test double outside production only; in production Google is always used.
 */
const GOOGLE = 'https://www.google.com/recaptcha/api/siteverify';

const siteKey = () => process.env.RECAPTCHA_SITE_KEY || '';
const hostnames = () => String(process.env.RECAPTCHA_HOSTNAMES || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
// HR-097 (decided 17 Dec 2026): in production the careers site's host name(s) must be set too, so a token solved on
// another site that uses the same keys is never accepted; outside production it stays optional for local tests
const missing = () => [!process.env.RECAPTCHA_SITE_KEY && 'RECAPTCHA_SITE_KEY', !process.env.RECAPTCHA_SECRET_KEY && 'RECAPTCHA_SECRET_KEY',
  process.env.NODE_ENV === 'production' && !hostnames().length && 'RECAPTCHA_HOSTNAMES'].filter(Boolean);
let warned = '';
const configured = () => {
  const m = missing();
  if (m.length && warned !== m.join()) { warned = m.join(); console.warn(`[captcha] careers applications are closed until these are set: ${warned}`); }
  return !m.length;
};
const verifyUrl = () => (process.env.NODE_ENV !== 'production' && process.env.RECAPTCHA_VERIFY_URL) || GOOGLE;

const MESSAGES = {
  'missing-input-response': 'Tick “I\'m not a robot” before sending.',
  'invalid-input-response': 'The “I\'m not a robot” check did not pass. Please tick it again.',
  'timeout-or-duplicate': 'The “I\'m not a robot” check expired or was already used. Please tick it again.',
  'missing-input-secret': 'Applications are closed for now. Please try again later.',
  'invalid-input-secret': 'Applications are closed for now. Please try again later.',
  'bad-request': 'The “I\'m not a robot” check did not pass. Please tick it again.',
};

/**
 * Checks a token. Returns { ok: true } or { ok: false, status, code, message }.
 * status 400: the visitor must tick again; 503: the check itself could not be made (Google unreachable, keys missing or wrong).
 */
async function verifyCaptcha(token, ip) {
  if (!configured()) return { ok: false, status: 503, code: 'CAPTCHA_NOT_CONFIGURED', message: 'Applications are closed for now. Please try again later.' };
  const t = typeof token === 'string' ? token.trim() : '';
  if (!t) return { ok: false, status: 400, code: 'missing-input-response', message: MESSAGES['missing-input-response'] };
  if (t.length > 4000) return { ok: false, status: 400, code: 'invalid-input-response', message: MESSAGES['invalid-input-response'] };
  let data;
  try {
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 8000);
    const body = new URLSearchParams({ secret: process.env.RECAPTCHA_SECRET_KEY, response: t, ...(ip ? { remoteip: ip } : {}) });
    const r = await fetch(verifyUrl(), { method: 'POST', body, signal: ac.signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    clearTimeout(timer);
    data = await r.json();
  } catch (e) {
    console.error('[captcha] verification request failed:', e.message);
    return { ok: false, status: 503, code: 'CAPTCHA_UNAVAILABLE', message: 'We could not check “I\'m not a robot” just now. Please try again in a minute.' };
  }
  if (!data || data.success !== true) {
    const codes = (data && data['error-codes']) || [];
    const code = codes.find(c => MESSAGES[c]) || 'invalid-input-response';
    if (/secret/.test(code)) console.error('[captcha] Google refused the secret key:', codes.join(', '));
    return { ok: false, status: /secret/.test(code) ? 503 : 400, code, message: MESSAGES[code] };
  }
  const hosts = hostnames();
  if (hosts.length && !hosts.includes(String(data.hostname || '').toLowerCase())) return { ok: false, status: 400, code: 'hostname-mismatch', message: MESSAGES['invalid-input-response'] };
  return { ok: true };
}

module.exports = { verifyCaptcha, siteKey, configured, verifyUrl, missing };
