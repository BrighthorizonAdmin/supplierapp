const mongoose = require('mongoose');
const webpush = require('web-push');
const WebsiteVisitor = require('./model/WebsiteVisitor.model');
const { AppError } = require('../../middlewares/error.middleware');
const { sendEmail } = require('../../utils/mailer');
const { buildMeta } = require('../../utils/pagination');
const logger = require('../../utils/logger');

const WEBSITE_URL = 'https://buvvas.com';
const MAX_RECENT_PAGES = 20;
const MAX_NOTIFICATION_LOG = 20;
const SEND_ALL_LIMIT = 5000;

// ── Web push (VAPID) ────────────────────────────────────────────────────────
// Keys live in the backend .env (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY /
// VAPID_SUBJECT). Without them push is off and only email is used.
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const pushReady = Boolean(VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
if (pushReady) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:info@buvvas.com',
    VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY,
  );
}

// ── Helpers ─────────────────────────────────────────────────────────────────
const str = (v, max) => (v == null ? undefined : String(v).trim().slice(0, max) || undefined);
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isVisitorId = (v) => /^[A-Za-z0-9-]{16,64}$/.test(String(v || ''));

function parseUserAgent(ua = '') {
  const s = String(ua);
  const os = /Windows/i.test(s) ? 'Windows'
    : /Android/i.test(s) ? 'Android'
      : /iPhone|iPad|iPod/i.test(s) ? 'iOS'
        : /Mac OS X|Macintosh/i.test(s) ? 'macOS'
          : /Linux/i.test(s) ? 'Linux' : 'Other';
  const browser = /Edg\//i.test(s) ? 'Edge'
    : /OPR\/|Opera/i.test(s) ? 'Opera'
      : /SamsungBrowser/i.test(s) ? 'Samsung Internet'
        : /Firefox|FxiOS/i.test(s) ? 'Firefox'
          : /Chrome|CriOS/i.test(s) ? 'Chrome'
            : /Safari/i.test(s) ? 'Safari' : 'Other';
  const kind = /iPad|Tablet/i.test(s) || (/Android/i.test(s) && !/Mobile/i.test(s)) ? 'tablet'
    : /Mobi|iPhone|Android/i.test(s) ? 'mobile' : 'desktop';
  return { os, browser, kind };
}

// Only links to the website (or a path on it) — notifications never point elsewhere.
function websiteUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return WEBSITE_URL;
  if (raw.startsWith('/')) return `${WEBSITE_URL}${raw}`;
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' && /(^|\.)buvvas\.com$/i.test(u.hostname)) return u.toString();
  } catch { /* not a URL */ }
  throw new AppError('The link must be a buvvas.com page (e.g. /products or https://buvvas.com/products).', 400);
}

// ── Public (website) ────────────────────────────────────────────────────────
const getPushKey = () => ({ publicKey: pushReady ? VAPID_PUBLIC_KEY : '' });

/**
 * Records a page view for a visitor who accepted offers & notifications cookies.
 * body: { visitorId, consent:{analytics}, newVisit, page:{path,title}, referrer,
 *         utm:{source,medium,campaign}, device:{language,screen,timezone},
 *         customer:{id,name,email,phone}, location:{city,state,pincode} }
 */
const track = async (body = {}, { ip, userAgent } = {}) => {
  const visitorId = body.visitorId;
  if (!isVisitorId(visitorId)) throw new AppError('Invalid visitor', 400);

  const ua = parseUserAgent(userAgent);
  const page = body.page || {};
  const path = str(page.path, 300);
  const customer = body.customer || {};
  const location = body.location || {};
  const now = new Date();

  const set = {
    'consent.analytics': Boolean(body.consent?.analytics),
    'consent.marketing': true,
    'consent.updatedAt': now,
    lastSeenAt: now,
    userAgent: str(userAgent, 400),
    ip: str(ip, 64),
    'device.kind': ua.kind,
    'device.os': ua.os,
    'device.browser': ua.browser,
  };
  const optional = {
    'device.language': str(body.device?.language, 20),
    'device.screen': str(body.device?.screen, 20),
    'device.timezone': str(body.device?.timezone, 60),
    lastPage: path,
    customerId: str(customer.id, 64),
    name: str(customer.name, 120),
    email: str(customer.email, 160)?.toLowerCase(),
    phone: str(customer.phone, 30),
    city: str(location.city, 80),
    state: str(location.state, 80),
    pincode: str(location.pincode, 12),
  };
  Object.entries(optional).forEach(([k, v]) => { if (v) set[k] = v; });

  const setOnInsert = {
    visitorId,
    firstSeenAt: now,
    landingPage: path,
    referrer: str(body.referrer, 300),
    'utm.source': str(body.utm?.source, 80),
    'utm.medium': str(body.utm?.medium, 80),
    'utm.campaign': str(body.utm?.campaign, 120),
  };
  Object.keys(setOnInsert).forEach((k) => setOnInsert[k] === undefined && delete setOnInsert[k]);

  const update = { $set: set, $setOnInsert: setOnInsert, $inc: { pageViewCount: path ? 1 : 0 } };
  // visitCount starts at 1 on insert; later sessions add one.
  const existing = await WebsiteVisitor.exists({ visitorId });
  if (existing && body.newVisit) update.$inc.visitCount = 1;
  if (path) {
    update.$push = { recentPages: { $each: [{ path, title: str(page.title, 200), at: now }], $position: 0, $slice: MAX_RECENT_PAGES } };
  }

  await WebsiteVisitor.updateOne({ visitorId }, update, { upsert: true });
  return { ok: true };
};

/** Saves the browser's push subscription (visitor allowed notifications). */
const savePushSubscription = async ({ visitorId, subscription } = {}) => {
  if (!isVisitorId(visitorId)) throw new AppError('Invalid visitor', 400);
  const endpoint = str(subscription?.endpoint, 1000);
  const p256dh = str(subscription?.keys?.p256dh, 200);
  const auth = str(subscription?.keys?.auth, 100);
  if (!endpoint || !/^https:\/\//.test(endpoint) || !p256dh || !auth) throw new AppError('Invalid subscription', 400);

  await WebsiteVisitor.updateOne({ visitorId }, {
    $set: {
      'push.enabled': true,
      'push.subscription': {
        endpoint,
        expirationTime: Number(subscription.expirationTime) || undefined,
        keys: { p256dh, auth },
      },
      'push.subscribedAt': new Date(),
    },
    $unset: { 'push.lastError': '' },
    $setOnInsert: { visitorId, firstSeenAt: new Date() },
  }, { upsert: true });
  return { ok: true };
};

/** Consent withdrawn on the website: delete everything stored for this visitor. */
const withdraw = async ({ visitorId } = {}) => {
  if (!isVisitorId(visitorId)) throw new AppError('Invalid visitor', 400);
  await WebsiteVisitor.deleteOne({ visitorId });
  return { ok: true };
};

// ── Admin (supplier app) ────────────────────────────────────────────────────
function buildFilter({ search = '', reach = '' } = {}) {
  const filter = {};
  const q = String(search).trim();
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [
      { name: re }, { email: re }, { phone: re }, { city: re }, { state: re },
      { 'device.os': re }, { 'device.browser': re }, { lastPage: re }, { 'utm.source': re }, { referrer: re },
    ];
  }
  if (reach === 'push') filter['push.enabled'] = true;
  if (reach === 'email') filter.email = { $exists: true, $ne: '' };
  if (reach === 'none') Object.assign(filter, { 'push.enabled': { $ne: true }, $and: [{ $or: [{ email: { $exists: false } }, { email: '' }] }] });
  return filter;
}

const list = async (query = {}) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 25));
  const filter = buildFilter(query);

  const [data, total, totals] = await Promise.all([
    WebsiteVisitor.find(filter)
      .select('-push.subscription -userAgent -notifications')
      .sort({ lastSeenAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    WebsiteVisitor.countDocuments(filter),
    WebsiteVisitor.aggregate([{
      $group: {
        _id: null,
        visitors: { $sum: 1 },
        push: { $sum: { $cond: ['$push.enabled', 1, 0] } },
        email: { $sum: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$email', ''] } }, 0] }, 1, 0] } },
        signedIn: { $sum: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$name', ''] } }, 0] }, 1, 0] } },
      },
    }]),
  ]);

  return {
    data,
    pagination: buildMeta(total, page, limit),
    summary: totals[0] ? { visitors: totals[0].visitors, push: totals[0].push, email: totals[0].email, signedIn: totals[0].signedIn } : { visitors: 0, push: 0, email: 0, signedIn: 0 },
    pushReady,
  };
};

function validateMessage({ title, message, url } = {}) {
  const t = str(title, 120);
  const m = str(message, 500);
  if (!t) throw new AppError('Enter a notification title.', 400);
  if (!m) throw new AppError('Enter a notification message.', 400);
  return { title: t, message: m, url: websiteUrl(url) };
}

async function deliver(visitor, msg) {
  const result = { push: 'none', email: 'none' };

  if (pushReady && visitor.push?.enabled && visitor.push?.subscription?.endpoint) {
    try {
      await webpush.sendNotification(visitor.push.subscription, JSON.stringify({
        title: msg.title, body: msg.message, url: msg.url,
      }), { TTL: 24 * 60 * 60 });
      result.push = 'sent';
    } catch (err) {
      result.push = 'failed';
      const gone = err?.statusCode === 404 || err?.statusCode === 410;
      await WebsiteVisitor.updateOne({ _id: visitor._id }, {
        $set: { 'push.lastError': String(err?.body || err?.message || 'Push failed').slice(0, 200), ...(gone ? { 'push.enabled': false } : {}) },
      });
    }
  }

  if (visitor.email) {
    try {
      const greeting = visitor.name ? `Hi ${escapeHtml(visitor.name.split(' ')[0])},` : 'Hi,';
      await sendEmail({
        to: visitor.email,
        subject: msg.title,
        html: `
          <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;border:1px solid #DCE8F3;border-radius:10px;color:#0B2540">
            <div style="font-size:22px;font-weight:700;color:#0393E7;letter-spacing:.04em">BUVVAS</div>
            <p style="margin:18px 0 6px">${greeting}</p>
            <h2 style="margin:0 0 10px;font-size:20px">${escapeHtml(msg.title)}</h2>
            <p style="margin:0 0 20px;line-height:1.6;color:#28324a">${escapeHtml(msg.message)}</p>
            <a href="${escapeHtml(msg.url)}" style="display:inline-block;background:#0277BD;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600">View on buvvas.com</a>
            <p style="margin-top:28px;font-size:12px;color:#5A6573">You are receiving this because you accepted offers &amp; notifications on buvvas.com. To stop, open buvvas.com → Cookie settings and turn off "Offers &amp; notifications".</p>
          </div>`,
      });
      result.email = 'sent';
    } catch (err) {
      logger.warn(`[WebsiteVisitors] email to visitor ${visitor._id} failed: ${err.message}`);
      result.email = 'failed';
    }
  }

  return result;
}

async function logDelivery(visitor, msg, result, user) {
  const delivered = result.push === 'sent' || result.email === 'sent';
  await WebsiteVisitor.updateOne({ _id: visitor._id }, {
    ...(delivered ? { $inc: { notificationsSent: 1 }, $set: { lastNotifiedAt: new Date() } } : {}),
    $push: {
      notifications: {
        $each: [{ ...msg, ...result, sentBy: str(user?.name || user?.email, 120), sentAt: new Date() }],
        $position: 0,
        $slice: MAX_NOTIFICATION_LOG,
      },
    },
  });
}

const notifyOne = async (id, body, user) => {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new AppError('Visitor not found', 404);
  const msg = validateMessage(body);
  const visitor = await WebsiteVisitor.findById(id).lean();
  if (!visitor) throw new AppError('Visitor not found', 404);
  if (!(pushReady && visitor.push?.enabled) && !visitor.email) {
    throw new AppError('This visitor has not allowed browser notifications and has no email, so they cannot be notified.', 400);
  }
  const result = await deliver(visitor, msg);
  await logDelivery(visitor, msg, result, user);
  return result;
};

/** Sends to every visitor matching the current search who can be reached. */
const notifyAll = async (body, user) => {
  const msg = validateMessage(body);
  const filter = buildFilter({ search: body.search });
  filter.$and = [...(filter.$and || []), { $or: [...(pushReady ? [{ 'push.enabled': true }] : []), { email: { $exists: true, $ne: '' } }] }];

  const visitors = await WebsiteVisitor.find(filter).limit(SEND_ALL_LIMIT).lean();
  const summary = { matched: visitors.length, push: 0, email: 0, failed: 0 };

  // A few at a time: push services and the mail server both rate-limit.
  for (let i = 0; i < visitors.length; i += 5) {
    const batch = visitors.slice(i, i + 5);
    const results = await Promise.all(batch.map(async (v) => {
      const r = await deliver(v, msg);
      await logDelivery(v, msg, r, user);
      return r;
    }));
    results.forEach((r) => {
      if (r.push === 'sent') summary.push += 1;
      if (r.email === 'sent') summary.email += 1;
      if (r.push !== 'sent' && r.email !== 'sent') summary.failed += 1;
    });
  }
  return summary;
};

const remove = async (id) => {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new AppError('Visitor not found', 404);
  const deleted = await WebsiteVisitor.findByIdAndDelete(id).lean();
  if (!deleted) throw new AppError('Visitor not found', 404);
  return deleted;
};

module.exports = {
  getPushKey, track, savePushSubscription, withdraw,
  list, notifyOne, notifyAll, remove,
  // exported for tests
  parseUserAgent, websiteUrl,
};
