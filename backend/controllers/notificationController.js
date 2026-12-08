/** The signed-in person's own notifications (the bell). Nobody can read or change someone else's. */
const Notification = require('../models/Notification');
const T = require('../services/teamScope');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });

/** GET /api/notifications?unread=true&limit= */
exports.list = async (req, res) => {
  const f = { user: req.user._id }; if (req.query.unread === 'true') f.readAt = null;
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const [rows, unread] = await Promise.all([Notification.find(f).sort({ createdAt: -1 }).limit(limit).lean(), Notification.countDocuments({ user: req.user._id, readAt: null })]);
  ok(res, { items: rows.map(n => ({ id: String(n._id), icon: n.icon, text: n.text, link: n.link, read: !!n.readAt, at: n.createdAt })), unread });
};

/** POST /api/notifications/read { ids?: [...], all?: true } */
exports.markRead = async (req, res) => {
  const b = req.body || {}, f = { user: req.user._id, readAt: null };
  if (b.all !== true) {
    const ids = Array.isArray(b.ids) ? b.ids.filter(id => /^[a-f0-9]{24}$/.test(String(id))).slice(0, 200) : [];
    if (!ids.length) return T.bad(res, [['ids', 'Send the notification IDs, or all: true']]);
    f._id = { $in: ids };
  }
  const r = await Notification.updateMany(f, { $set: { readAt: new Date() } });
  ok(res, { message: r.modifiedCount ? `${r.modifiedCount} marked as read` : 'Nothing new', marked: r.modifiedCount });
};
