const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isEmail = v => typeof v === 'string' && EMAIL_RE.test(v.trim());

/**
 * Normalises a mobile number to E.164 (+919876543210).
 * Accepts "+91 98765 43210", "09876543210" or a bare 10-digit number (DEFAULT_COUNTRY_CODE is added).
 * Returns null if it cannot be a valid number.
 */
function normalizeMobile(input) {
  if (typeof input !== 'string' && typeof input !== 'number') return null;
  let s = String(input).trim().replace(/[\s\-().]/g, '');
  if (!s) return null;
  const cc = (process.env.DEFAULT_COUNTRY_CODE || '+91').replace(/[^\d+]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (!s.startsWith('+')) {
    s = s.replace(/^0+/, '');
    if (!/^\d{10}$/.test(s)) return null;
    s = cc + s;
  }
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null;
}

const maskEmail = e => {
  const [u, d] = String(e).split('@');
  return (u.length <= 2 ? u[0] + '*' : u[0] + '*'.repeat(Math.min(u.length - 2, 5)) + u.slice(-1)) + '@' + d;
};
const maskMobile = m => String(m).slice(0, 3) + ' ' + '•'.repeat(Math.max(String(m).length - 7, 3)) + String(m).slice(-4);

/** Password rule shared by password reset and future password changes. Returns an error message or null. */
function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Use at least 8 characters.';
  if (pw.length > 128) return 'Use at most 128 characters.';
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw)) return 'Use both upper-case and lower-case letters.';
  if (!/\d/.test(pw)) return 'Include at least one number.';
  if (!/[^A-Za-z0-9]/.test(pw)) return 'Include at least one symbol, such as @ # $ !';
  return null;
}

module.exports = { isEmail, normalizeMobile, maskEmail, maskMobile, passwordProblem };
