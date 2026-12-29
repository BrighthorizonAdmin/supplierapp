/**
 * Browser and phone push notifications (Web Push with VAPID keys from .env).
 * Every in-app notification (services/inbox.js) is also pushed to the devices of the same login, if that login allows it.
 * Never throws: a push can never make the action it reports fail. Message text and device secrets are never logged.
 */
const crypto = require('crypto');
const webpush = require('web-push');
const PushSubscription = require('../models/PushSubscription');
const NotificationPref = require('../models/NotificationPref');
const PushLog = require('../models/PushLog');

// [key, label, essential]. Essential ones cannot be switched off (security and official HR communications).
const CATEGORIES = [
  ['security', 'Security and sign-in', true],
  ['official', 'Official HR communications', true],
  ['leave', 'Leave', false],
  ['attendance', 'Attendance and shifts', false],
  ['payroll', 'Payroll, payslips, claims and tax', false],
  ['helpdesk', 'Helpdesk', false],
  ['assets', 'Assets', false],
  ['tasks', 'Tasks', false],
  ['people', 'People, hiring, performance and exits', false],
  ['reminders', 'Reminders', false],
  ['general', 'Everything else', false],
];
const CAT_KEYS = CATEGORIES.map(c => c[0]);
const ESSENTIAL = new Set(CATEGORIES.filter(c => c[2]).map(c => c[0]));
const LINK_CAT = {
  'hr-leave': 'leave',
  'hr-attendance': 'attendance', 'hr-shifts': 'attendance', 'hr-timesheets': 'attendance', 'hr-biometric': 'attendance',
  'hr-payroll': 'payroll', 'hr-payslip': 'payroll', 'hr-claims': 'payroll', 'hr-tax': 'payroll',
  'hr-helpdesk': 'helpdesk', 'hr-assets': 'assets', 'hr-tasks': 'tasks',
  'hr-recruit': 'people', 'hr-onboard': 'people', 'hr-perf': 'people', 'hr-employees': 'people', 'hr-exit': 'people', 'hr-docs': 'people', 'hr-org': 'people',
  'hr-announce': 'official', 'hr-policies': 'official', 'hr-holidays': 'official',
  'admin-access': 'security', 'hr-security': 'security', 'hr-data': 'security', 'hr-settings': 'security',
};
const ICON_CAT = { wallet: 'payroll' }; // payroll notices link to My workspace

/** The category of a notification: given by the caller, else from its icon, else from the screen it links to. */
function categoryOf({ category, icon, link } = {}) {
  if (CAT_KEYS.includes(category)) return category;
  return ICON_CAT[icon] || LINK_CAT[link] || 'general';
}

let vapidSet = false;
function configured() {
  const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: subj } = process.env;
  if (!pub || !priv) return false;
  if (!vapidSet) {
    try { webpush.setVapidDetails(subj || 'https://buvvas.com', pub, priv); vapidSet = true; } catch (e) { console.error('[push] VAPID keys are not valid:', e.message); return false; }
  }
  return true;
}
const publicKey = () => (configured() ? process.env.VAPID_PUBLIC_KEY : '');
const hashEndpoint = endpoint => crypto.createHash('sha256').update(String(endpoint)).digest('base64url').slice(0, 22);

async function prefsOf(userIds) {
  const rows = await NotificationPref.find({ user: { $in: userIds } }).lean();
  return new Map(rows.map(r => [String(r.user), r]));
}
/** Logins (ids) that want this category in the bell. Essential categories always go to the bell. */
async function wantsInApp(userIds, category) {
  if (ESSENTIAL.has(category) || !userIds.length) return userIds;
  const p = await prefsOf(userIds);
  return userIds.filter(id => !((p.get(String(id)) || {}).inAppOff || []).includes(category));
}

/**
 * The tester login with personas reads the bells of the people it acts as (Admin = Meera …), so their pushes also go to its
 * devices, labelled with whose notification it is. Returns [{ login, forName }] for these user ids.
 */
async function personaLogins(userIds) {
  const Employee = require('../models/Employee'), User = require('../models/User');
  const emps = await Employee.find({ user: { $in: userIds } }, 'employeeId name user').lean();
  if (!emps.length) return [];
  const byEmpId = new Map(emps.map(e => [e.employeeId, e]));
  const testers = await User.find({ personas: { $exists: true, $ne: null }, isActive: true }, 'personas').lean();
  const out = [];
  for (const t of testers) for (const [role, empId] of Object.entries(t.personas || {})) {
    const e = byEmpId.get(empId);
    if (e && String(e.user) !== String(t._id)) out.push({ login: String(t._id), forUser: String(e.user), forName: `${e.name} (${role === 'ADMIN' ? 'Admin' : role === 'HR' ? 'HR' : role === 'MANAGER' ? 'Manager' : 'Employee'})` });
  }
  return out;
}

const TRANSIENT = s => s === 429 || (s >= 500 && s < 600) || !s;
async function deliver(sub, payload, urgency) {
  const target = { endpoint: sub.endpoint, keys: sub.keys };
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await webpush.sendNotification(target, payload, { TTL: 24 * 3600, urgency, timeout: 10000 });
      return { status: 'sent' };
    } catch (err) {
      const code = err.statusCode;
      if (code === 404 || code === 410) return { status: 'expired', error: `push service answered ${code}` };
      if (attempt === 2 || !TRANSIENT(code)) return { status: 'failed', error: code ? `push service answered ${code}` : String(err.code || err.message || 'network error').slice(0, 120) };
      await new Promise(r => setTimeout(r, 1500));
    }
  }
  return { status: 'failed', error: 'unknown' };
}

/**
 * Push one notification to these logins' devices.
 * msg: { text, link, icon, category, notifByUser?: Map(userId → notification _id), title? }. Returns how many devices got it.
 */
async function sendToUsers(userIds, msg, { force = false } = {}) {
  try {
    if (!configured()) return 0;
    const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
    if (!ids.length || !msg || !msg.text) return 0;
    const category = categoryOf(msg);
    // whose devices: each login itself, plus a tester acting as that person
    const targets = ids.map(id => ({ login: id, forUser: id, forName: '' })).concat(await personaLogins(ids));
    const logins = [...new Set(targets.map(t => t.login))];
    const User = require('../models/User');
    const active = new Set((await User.find({ _id: { $in: logins }, isActive: true }, '_id').lean()).map(u => String(u._id)));
    const prefs = await prefsOf(logins);
    const allowed = t => {
      if (!active.has(t.login)) return false;
      if (force) return true;
      const p = prefs.get(t.login) || {};
      if (p.pushEnabled === false) return false;
      return ESSENTIAL.has(category) || !(p.pushOff || []).includes(category);
    };
    const live = targets.filter(allowed);
    if (!live.length) return 0;
    const subs = await PushSubscription.find({ user: { $in: [...new Set(live.map(t => t.login))] } }).select('+endpoint +keys').lean();
    if (!subs.length) return 0;
    const since = new Date(Date.now() - 60000);
    let sent = 0;
    for (const t of live) {
      const key = crypto.createHash('sha1').update(`${t.forUser}|${category}|${msg.link || ''}|${msg.text}`).digest('base64url');
      // the same event for the same person within a minute is sent once
      if (!force && await PushLog.exists({ user: t.login, key, status: 'sent', at: { $gte: since } })) continue;
      const nid = msg.notifByUser && msg.notifByUser.get(t.forUser);
      const payload = JSON.stringify({
        title: msg.title || (t.forName ? `Buvvas HRMS · for ${t.forName}` : 'Buvvas HRMS'),
        body: String(msg.text).slice(0, 240),
        url: msg.link ? `/#/${msg.link}` : '/#/hr-me',
        tag: nid ? String(nid) : key,
        category,
      });
      for (const sub of subs.filter(s => String(s.user) === t.login)) {
        const r = await deliver(sub, payload, ESSENTIAL.has(category) ? 'high' : 'normal');
        await PushLog.create({ user: t.login, device: sub._id, notification: nid || null, key, category, status: r.status, error: r.error || '' });
        if (r.status === 'sent') { sent++; await PushSubscription.updateOne({ _id: sub._id }, { $set: { lastOkAt: new Date(), failures: 0 } }); }
        else if (r.status === 'expired') await PushSubscription.deleteOne({ _id: sub._id }); // the browser dropped it: forget the device
        else await PushSubscription.updateOne({ _id: sub._id }, { $inc: { failures: 1 } });
      }
    }
    return sent;
  } catch (e) { console.error('[push]', e.message); return 0; }
}

/** Sign-out paths call these (services/session.js): an ended session stops pushing to its device. */
const forgetSession = sid => (sid ? PushSubscription.deleteMany({ sid }).catch(() => {}) : null);
const forgetUser = userId => (userId ? PushSubscription.deleteMany({ user: userId }).catch(() => {}) : null);

module.exports = { CATEGORIES, ESSENTIAL, categoryOf, configured, publicKey, hashEndpoint, wantsInApp, sendToUsers, forgetSession, forgetUser, prefsOf };
