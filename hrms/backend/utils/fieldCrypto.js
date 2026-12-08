/**
 * Field-level encryption for sensitive employee data (bank account, PAN, Aadhaar, UAN, PF, ESI, insurance).
 * AES-256-GCM with a random IV per value; stored as "enc:v1:<iv>:<tag>:<ciphertext>" (base64url).
 * A keyed HMAC ("blind index") lets MongoDB enforce uniqueness of PAN / Aadhaar without storing them in clear.
 *
 * Key: FIELD_ENCRYPTION_KEY in .env, 64 hex characters (32 bytes). Losing it makes these fields unreadable.
 */
const crypto = require('crypto');

const PREFIX = 'enc:v1:';
let KEY = null;

function key() {
  if (KEY) return KEY;
  const hex = process.env.FIELD_ENCRYPTION_KEY || '';
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error('FIELD_ENCRYPTION_KEY must be 64 hex characters (32 bytes). Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  }
  KEY = Buffer.from(hex, 'hex');
  return KEY;
}

function encrypt(plain) {
  if (plain === undefined || plain === null || plain === '') return plain === '' ? '' : undefined;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return PREFIX + [iv, c.getAuthTag(), data].map(b => b.toString('base64url')).join(':');
}

function decrypt(value) {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return value || '';
  try {
    const [iv, tag, data] = value.slice(PREFIX.length).split(':').map(s => Buffer.from(s, 'base64url'));
    const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString('utf8');
  } catch (e) {
    return ''; // tampered value or wrong key: never return ciphertext to a client
  }
}

/** Deterministic keyed hash for uniqueness checks (normalise the value first). */
function blindIndex(value) {
  if (!value) return undefined;
  return crypto.createHmac('sha256', key()).update('bi:' + value).digest('hex');
}

module.exports = { encrypt, decrypt, blindIndex, assertKey: key };
