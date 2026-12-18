const mongoose = require('mongoose');
const { CATEGORIES, SLA_DAYS, STATUSES } = require('../config/helpdesk');

/** A helpdesk request. Never deleted: it is resolved and closed. Every change is in `history`; the conversation is in `thread`. */
const schema = new mongoose.Schema(
  {
    ticketId: { type: String, required: true, unique: true }, // HR-0001
    raisedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    raisedByEmployee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    raisedByName: String,
    category: { type: String, enum: Object.keys(CATEGORIES), required: true },
    queue: { type: String, enum: ['HR', 'ADMIN'], required: true, index: true },
    priority: { type: String, enum: Object.keys(SLA_DAYS), required: true },
    subject: { type: String, required: true, trim: true, maxlength: 150 },
    status: { type: String, enum: STATUSES, default: 'Open', index: true },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    assigneeName: String,
    dueDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ }, // resolve by (service level)
    escalatedAt: { type: Date, default: null }, // HR-115: set once when the scheduler escalates an overdue request
    slaFrom: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ }, // HR-115: the day the service level runs from (raised, or reopened)
    thread: [{ _id: false, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, name: String, at: { type: Date, default: Date.now }, text: { type: String, maxlength: 4000 } }],
    history: [{ _id: false, at: { type: Date, default: Date.now }, by: String, action: String }],
    resolvedAt: Date,
    closedAt: Date,
  },
  { timestamps: true, collection: 'helpdesk_tickets' }
);
schema.index({ queue: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('HelpdeskTicket', schema);
