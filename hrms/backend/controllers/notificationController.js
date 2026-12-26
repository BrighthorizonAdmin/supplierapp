/** The signed-in person's own notifications (the bell). Nobody can read or change someone else's. */
const Notification = require('../models/Notification');
const T = require('../services/teamScope');
const { selfEmployee } = require('../services/employeeAccess');

/**
 * Whose bell this is. A login with personas (the multi-role tester: Admin = Meera, HR = Lavanya …) sees the inbox of the person
 * it is acting as in the current role, so each role gets only that person's notifications. Everyone else: their own login.
 */
async function inboxOf(req) {
  if (!(req.user.personas && req.user.personas.size)) return req.user._id;
  const me = await selfEmployee(req);
  return me && me.user ? me.user : req.user._id;
}

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });

/** GET /api/notifications?unread=true&limit= */
exports.list = async (req, res) => {
  const who = await inboxOf(req), f = { user: who }; if (req.query.unread === 'true') f.readAt = null;
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const [rows, unread] = await Promise.all([Notification.find(f).sort({ createdAt: -1 }).limit(limit).lean(), Notification.countDocuments({ user: who, readAt: null })]);
  ok(res, { items: rows.map(n => ({ id: String(n._id), icon: n.icon, text: n.text, link: n.link, read: !!n.readAt, at: n.createdAt })), unread });
};

/** POST /api/notifications/read { ids?: [...], all?: true } */
exports.markRead = async (req, res) => {
  const b = req.body || {}, f = { user: await inboxOf(req), readAt: null };
  if (b.all !== true) {
    const ids = Array.isArray(b.ids) ? b.ids.filter(id => /^[a-f0-9]{24}$/.test(String(id))).slice(0, 200) : [];
    if (!ids.length) return T.bad(res, [['ids', 'Send the notification IDs, or all: true']]);
    f._id = { $in: ids };
  }
  const r = await Notification.updateMany(f, { $set: { readAt: new Date() } });
  ok(res, { message: r.modifiedCount ? `${r.modifiedCount} marked as read` : 'Nothing new', marked: r.modifiedCount });
};
