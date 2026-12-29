/** AES-256-GCM for the Outlook tokens kept in MongoDB. The key is MAIL_TOKEN_KEY (32 random bytes, base64) in .env. */
const crypto = require('crypto');

function key() {
  const k = Buffer.from(process.env.MAIL_TOKEN_KEY || '', 'base64');
  if (k.length !== 32) throw new Error('MAIL_TOKEN_KEY is missing or not 32 bytes');
  return k;
}
const configured = () => { try { key(); return true; } catch { return false; } };

function encrypt(plain) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}
function decrypt(box) {
  const [v, iv, tag, ct] = String(box || '').split('.');
  if (v !== 'v1' || !iv || !tag || !ct) throw new Error('not an encrypted token');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt, configured };
