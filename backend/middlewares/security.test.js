// Runs the real Express app with the user lookup and mailer stubbed: no database, no email.
process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/never-connected';
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.DEALER_WEBHOOK_SECRET = 'test-webhook-secret';
process.env.FRONTEND_URL = 'https://supplier.example.test';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');

const uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'supplier-uploads-'));
process.env.UPLOAD_PATH = uploads;
for (const dir of ['documents', 'dealership', 'products', 'ledger']) {
  fs.mkdirSync(path.join(uploads, dir));
  fs.writeFileSync(path.join(uploads, dir, 'a.txt'), `file in ${dir}`);
}

const sent = [];
const crmMail = require('../modules/crm/crm.mail');
crmMail.sendMail = async (mail) => { sent.push(mail); return { sent: true }; };

const User = require('../modules/auth/model/User.model');
let account = { isActive: true };
User.findById = () => ({ select: () => ({ lean: async () => account }) });
User.findOne = async ({ email }) => (email === 'staff@example.test'
  ? { name: 'Staff', email, isActive: true, save: async () => {} }
  : null);

const app = require('../server');
const { secretMatches } = require('./webhook.middleware');

let server;
test.before(async () => {
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
});
test.after(() => {
  server.close();
  fs.rmSync(uploads, { recursive: true, force: true });
});

// http.request keeps the path exactly as written (fetch would normalize it).
const call = (method, url, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: server.address().port, method, path: url, headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
    let text = '';
    res.on('data', (d) => { text += d; }).on('end', () => resolve({ status: res.statusCode, text }));
  });
  req.on('error', reject);
  req.end(body && JSON.stringify(body));
});
const token = (iat = Math.floor(Date.now() / 1000)) => jwt.sign({ id: '1', role: ['super-admin'], permissions: ['*'], iat }, process.env.JWT_SECRET, { expiresIn: '8h' });
const auth = (t) => ({ headers: { Authorization: `Bearer ${t}` } });

test('forgot password never returns the reset token, and does not reveal accounts', async () => {
  const known = await call('POST', '/api/auth/forgot-password', { body: { email: 'staff@example.test' } });
  const unknown = await call('POST', '/api/auth/forgot-password', { body: { email: 'nobody@example.test' } });
  assert.equal(known.status, 200);
  assert.deepEqual(known, unknown);
  assert.equal(sent.length, 1);
  const [, emailed] = sent[0].text.match(/https:\/\/supplier\.example\.test\/reset-password\/([0-9a-f]{64})/);
  assert.equal(sent[0].to, 'staff@example.test');
  assert.ok(!known.text.includes(emailed));
});

test('KYC documents need a login, including through disguised paths', async () => {
  for (const url of ['/uploads/documents/a.txt', '/uploads/dealership/a.txt', '/uploads//documents/a.txt', '/uploads/Documents/a.txt',
    '/uploads/%64ocuments/a.txt', '/uploads/products/../documents/a.txt', '/uploads/products/%2e%2e/documents/a.txt',
    '/uploads/products%2f..%2fdocuments/a.txt', '/uploads/products/..%5cdocuments/a.txt', '/dealer-uploads/dealership/a.txt']) {
    const res = await call('GET', url);
    assert.equal(res.status, 401, url);
    assert.ok(!res.text.includes('file in'), url);
  }
  account = { isActive: true };
  assert.equal((await call('GET', '/uploads/documents/a.txt', auth(token()))).text, 'file in documents');
});

test('product images and payment proofs stay available to the website and dealer app', async () => {
  assert.equal((await call('GET', '/uploads/products/a.txt')).status, 200);
  assert.equal((await call('GET', '/uploads/ledger/a.txt')).status, 200);
});

test('sessions end when the account is deactivated, deleted or its password changes', async () => {
  const status = async (t) => (await call('GET', '/uploads/documents/a.txt', auth(t))).status;
  const now = Math.floor(Date.now() / 1000);
  account = { isActive: true };
  assert.equal(await status(token()), 200);
  account = { isActive: false };
  assert.equal(await status(token()), 401);
  account = null;
  assert.equal(await status(token()), 401);
  account = { isActive: true, passwordChangedAt: new Date(now * 1000 + 900) };
  assert.equal(await status(token(now - 60)), 401);
  assert.equal(await status(token(now)), 200, 'token issued by the password change itself');
  assert.equal(await status('not-a-token'), 401);
});

test('webhooks reject missing, empty and wrong secrets, and an unconfigured secret', async () => {
  for (const [url, header] of [['/api/webhooks/ecommerce-lead', 'x-webhook-secret'], ['/api/webhooks/dealer-support-ticket', 'x-webhook-secret'],
    ['/api/webhooks/dealer-service-request', 'x-webhook-secret'], ['/api/webhooks/dealer-order', 'x-webhook-secret'],
    ['/api/dealers/webhook/application', 'x-api-key'], ['/api/dealers/webhook/application-updated', 'x-api-key']]) {
    for (const headers of [{}, { [header]: '' }, { [header]: 'wrong' }]) {
      assert.equal((await call('POST', url, { headers, body: {} })).status, 401, url);
    }
  }
  // The right secret gets past the guard, to the handler's own validation.
  assert.equal((await call('POST', '/api/dealers/webhook/application-updated', { headers: { 'x-api-key': 'test-webhook-secret' }, body: {} })).status, 400);
  assert.equal(secretMatches(undefined, undefined), false);
  assert.equal(secretMatches('', ''), false);
});
