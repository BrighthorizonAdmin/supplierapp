// HR-128: every MongoDB collection the app uses is either backed up or left out on purpose (config/backup.js).
// A new module's collection that is in neither list fails here, so the backup cannot silently miss it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { BACKUP_COLLECTIONS, NOT_BACKED_UP } = require('../config/backup');

const root = path.join(__dirname, '..');
const read = dir => fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(root, dir, f), 'utf8'));

function usedCollections() {
  const names = new Set();
  for (const src of read('models')) for (const m of src.matchAll(/collection:\s*'([a-z_]+)'/g)) names.add(m[1]);
  // collections used directly, without a model
  for (const dir of ['services', 'controllers']) for (const src of read(dir)) for (const m of src.matchAll(/\.collection\('([a-z_]+)'\)/g)) names.add(m[1]);
  return [...names].sort();
}

test('every collection is backed up or left out on purpose', () => {
  const missing = usedCollections().filter(n => !BACKUP_COLLECTIONS.includes(n) && !(n in NOT_BACKED_UP));
  assert.deepStrictEqual(missing, [], `add these to config/backup.js (backed up, or left out with a reason): ${missing.join(', ')}`);
});

test('no collection is in both lists, and none is listed twice', () => {
  assert.deepStrictEqual(BACKUP_COLLECTIONS.filter(n => n in NOT_BACKED_UP), []);
  assert.strictEqual(new Set(BACKUP_COLLECTIONS).size, BACKUP_COLLECTIONS.length);
});

test('logins, sessions, sign-in codes, secrets and the audit log are never backed up', () => {
  for (const n of ['users', 'sessions', 'otp_challenges', 'audit_logs', 'mail_accounts', 'push_subscriptions']) assert.ok(!BACKUP_COLLECTIONS.includes(n), n);
});
