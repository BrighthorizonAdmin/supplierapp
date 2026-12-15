const service = require('./websiteVisitor.service');
const asyncHandler = require('../../utils/asyncHandler');
const { success } = require('../../utils/response');

// Client IP behind the load balancer / proxy.
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || '';

// ── Public (buvvas.com) ──
const pushKey = asyncHandler(async (req, res) => success(res, service.getPushKey()));

const track = asyncHandler(async (req, res) => {
  await service.track(req.body, { ip: clientIp(req), userAgent: req.headers['user-agent'] });
  return res.status(204).end();
});

const pushSubscription = asyncHandler(async (req, res) => {
  await service.savePushSubscription(req.body);
  return res.status(204).end();
});

const withdraw = asyncHandler(async (req, res) => {
  await service.withdraw(req.body);
  return res.status(204).end();
});

// ── Admin (supplier app) ──
const list = asyncHandler(async (req, res) => {
  const { data, pagination, summary, pushReady } = await service.list(req.query);
  return res.status(200).json({ success: true, message: 'Success', data, pagination, summary, pushReady });
});

const notifyOne = asyncHandler(async (req, res) => {
  const result = await service.notifyOne(req.params.id, req.body || {}, req.user);
  return success(res, result, 'Notification sent');
});

const notifyAll = asyncHandler(async (req, res) => {
  const summary = await service.notifyAll(req.body || {}, req.user);
  return success(res, summary, `Sent to ${summary.matched - summary.failed} of ${summary.matched} visitors`);
});

const remove = asyncHandler(async (req, res) => {
  await service.remove(req.params.id);
  return success(res, null, 'Visitor record deleted');
});

module.exports = { pushKey, track, pushSubscription, withdraw, list, notifyOne, notifyAll, remove };
