/**
 * Team-scope checks for the Manager module. Every route that touches an employee goes through here,
 * so a manager can never reach someone outside their reporting tree by editing an ID in the URL.
 *
 *   MANAGER      → direct and indirect reports (never themselves for approvals)
 *   ADMIN, HR    → everyone (read access on the shared routes)
 *
 * The caller's role and employee record always come from MongoDB (req.role, req.user), never from the request body.
 */
const Employee = require('../models/Employee');
const { isHR, selfEmployee, reportsUnder } = require('./employeeAccess');
const S = require('./employeeService');

const EMP_ID_RX = /^BV-\d{4,}$/;
const ISO_RX = /^\d{4}-\d{2}-\d{2}$/;
const HM_RX = /^([01]\d|2[0-3]):[0-5]\d$/;

// Job and directory fields a manager may see. Personal, bank, statutory, salary, CTC and HR notes are NOT in this list.
const TEAM_FIELDS = 'employeeId name designation department reportingManager office dateOfJoining workEmail status photo employmentType grade shift probationMonths probationEnd isActive';

const fail = (res, status, message, errors) => res.status(status).json({ success: false, message, ...(errors ? { errors } : {}) });
const bad = (res, errors) => fail(res, 400, errors.length === 1 ? errors[0][1] : 'Some fields are not valid', errors.map(([field, message]) => ({ field, message })));
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const today = () => S.localToday();
const isoOk = s => ISO_RX.test(String(s || '')) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const page = q => { const p = Math.max(1, parseInt(q.page, 10) || 1), l = Math.min(100, Math.max(1, parseInt(q.limit, 10) || 25)); return { page: p, limit: l, skip: (p - 1) * l }; };
const pageMeta = (pg, total) => ({ page: pg.page, limit: pg.limit, total, pages: Math.max(1, Math.ceil(total / pg.limit)) });

/** The signed-in user's own employee record, or a 403 if their login is not linked to one. */
async function me(req, res) {
  const m = await selfEmployee(req);
  if (!m) { fail(res, 403, 'Your login is not linked to an employee record. Ask HR to link it.'); return null; }
  return m;
}

/** _ids of the people this request may see as "the team": reports for a manager, everyone for HR/Admin. Never includes the caller for a manager. */
async function teamIds(req) {
  if (req._team) return req._team;
  if (isHR(req)) { const all = await Employee.find({ isActive: true }, '_id').lean(); req._team = all.map(e => e._id); return req._team; }
  const m = await selfEmployee(req);
  // a manager's reporting tree, plus the teams delegated to them today (Leave › Approval delegation)
  req._team = m && req.role === 'MANAGER' ? [...await reportsUnder(m._id), ...await require('./delegation').delegatedTree(m._id, today())] : [];
  return req._team;
}

const inTeam = async (req, id) => (await teamIds(req)).some(t => t.equals(id));

/** Looks up an employee by ID (BV-1021) and checks they are in the caller's team. Sends 400/403/404 and returns null on failure. */
async function teamMember(req, res, employeeId, { fields = TEAM_FIELDS, allowSelf = false } = {}) {
  const id = String(employeeId || '').toUpperCase();
  if (!EMP_ID_RX.test(id)) { fail(res, 400, 'Employee ID must look like BV-1021'); return null; }
  const emp = await Employee.findOne({ employeeId: id }).select(fields);
  if (!emp) { fail(res, 404, 'Employee not found'); return null; }
  const m = await selfEmployee(req);
  if (m && m._id.equals(emp._id)) {
    if (allowSelf) return emp;
    fail(res, 403, 'You cannot do this for yourself.'); return null;
  }
  if (!(await inTeam(req, emp._id))) { fail(res, 403, 'This employee is not in your reporting team.'); return null; }
  return emp;
}

/** {_id → name/employeeId} for a set of employees, for rendering rows. */
async function directory(ids) {
  const rows = await Employee.find({ _id: { $in: ids } }, 'employeeId name designation department photo').lean();
  return new Map(rows.map(r => [String(r._id), r]));
}
const person = d => d ? { employeeId: d.employeeId, name: d.name, designation: d.designation, department: d.department, photo: d.photo } : null;

module.exports = { EMP_ID_RX, ISO_RX, HM_RX, TEAM_FIELDS, fail, bad, clean, esc, today, isoOk, daysBetween, addDays, page, pageMeta, me, teamIds, inTeam, teamMember, directory, person };
