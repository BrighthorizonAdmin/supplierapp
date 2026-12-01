/**
 * Buvvas CRM — "not started" alert.
 * Every 30 seconds: a lead assigned to a salesperson more than 4 minutes ago, with no call, note, message,
 * activity or stage change by that salesperson yet, raises a bell notification to every manager
 * (super-admin, or a role with '*', 'crm:*' or 'crm:all'). One alert per assignment.
 */
const mongoose = require('mongoose');
const CrmLead = require('./model/CrmLead.model');
const User = require('../auth/model/User.model');
const Role = require('../roles/role.model');
const notificationService = require('../notifications/notification.service');
const logger = require('../../utils/logger');

const LIMIT_MIN = 4;
const EVERY_MS = 30 * 1000;
let running = false;
let timer = null;

const managerIds = async () => {
  const roles = await Role.find({ permissions: { $in: ['*', 'crm:*', 'crm:all'] } }).select('name').lean();
  const names = ['super-admin', ...roles.map((r) => r.name)];
  const users = await User.find({ role: { $in: names }, isActive: { $ne: false } }).select('_id').lean();
  return users.map((u) => u._id);
};

const check = async () => {
  if (running || mongoose.connection.readyState !== 1) return;
  running = true;
  try {
    const cutoff = new Date(Date.now() - LIMIT_MIN * 60 * 1000);
    const leads = await CrmLead.find({
      salesperson: { $exists: true, $ne: null },
      assignedAt: { $lte: cutoff },
      startedAt: { $exists: false },
      notStartedAlertAt: { $exists: false },
      lost: { $ne: true }, archived: { $ne: true }, converted: { $exists: false },
    }).select('leadCode name salesperson assignedAt').populate('salesperson', 'name').limit(200);
    if (!leads.length) return;
    const mgrs = await managerIds();
    for (const l of leads) {
      const sp = (l.salesperson && l.salesperson.name) || 'The salesperson';
      const mins = Math.round((Date.now() - l.assignedAt) / 60000);
      // mark first so a slow notification never repeats the alert
      const res = await CrmLead.updateOne({ _id: l._id, notStartedAlertAt: { $exists: false } }, {
        $set: { notStartedAlertAt: new Date() },
        $push: { timeline: { kind: 'sys', byName: 'System', at: new Date(), text: `Not started within ${LIMIT_MIN} minutes of assigning to <b>${sp}</b>. Manager alerted` } },
      });
      if (!res.modifiedCount) continue;
      for (const m of mgrs) {
        if (String(m) === String(l.salesperson && l.salesperson._id)) continue;
        await notificationService.create({
          recipientId: m,
          title: `Lead not started: ${l.leadCode}`,
          message: `${sp} has not started on "${l.name}" (${l.leadCode}). Assigned ${mins} min ago.`,
          type: 'error',
          relatedEntity: { entityType: 'CrmLead', entityId: l._id },
        }).catch(() => {});
      }
    }
  } catch (e) {
    logger.error(`CRM not-started check failed: ${e.message}`);
  } finally {
    running = false;
  }
};

const startWatcher = () => {
  if (timer) return;
  timer = setInterval(check, EVERY_MS);
  if (timer.unref) timer.unref();
};

module.exports = { startWatcher, check, LIMIT_MIN };
