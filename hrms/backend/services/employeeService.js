/** Helpers shared by the employee controllers. */
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const EmploymentHistory = require('../models/EmploymentHistory');
const AuditLog = require('../models/AuditLog');
const HrMaster = require('../models/HrMaster');
const User = require('../models/User');
const { selfEmployee, accessLevel, isHR } = require('./employeeAccess');
const { toClient, digits, squash } = require('./employeeFields');
const { blindIndex } = require('../utils/fieldCrypto');

// Defaults match the lists built into the page (Departments, Designations, Offices, Shifts)
const DEFAULT_MASTERS = {
  departments: ['Management', 'Sales', 'Support', 'Engineering', 'Operations', 'Finance', 'Human Resources'],
  designations: ['Accounts Assistant', 'Accounts Executive', 'Director', 'Engineering Lead', 'Field Service Technician', 'Finance & Admin Manager', 'HR Executive', 'HR Manager', 'Inside Sales Executive', 'Sales Executive', 'Sales Manager', 'Software Developer', 'Sr. Sales Executive', 'Support Engineer', 'Support Lead'],
  offices: ['Hyderabad', 'Visakhapatnam'],
  shifts: [{ id: 'S1', name: 'General' }, { id: 'S2', name: 'Support morning' }, { id: 'S3', name: 'Support evening' }, { id: 'S4', name: 'Field sales' }, { id: 'S5', name: 'Warehouse' }],
};

/**
 * The lists employee data is checked against. Offices and designations already used by employees stay valid, and the job title
 * of every requisition Admin approved counts as a designation (decided 26 Dec 2026), so a new role's joiner can be created.
 */
async function getMasters() {
  let m = await HrMaster.findById('employees').lean();
  if (!m) m = (await HrMaster.findOneAndUpdate({ _id: 'employees' }, { $setOnInsert: DEFAULT_MASTERS }, { upsert: true, new: true })).toObject();
  const [offices, designations, roles] = await Promise.all([Employee.distinct('office'), Employee.distinct('designation'),
    require('../models/RecruitmentJob').distinct('title', { status: { $nin: ['Pending approval', 'Rejected'] } })]);
  return {
    departments: m.departments || [],
    designations: [...new Set([...(m.designations || []), ...designations, ...roles.map(t => String(t || '').trim())])].filter(Boolean),
    offices: [...new Set([...(m.offices || []), ...offices])].filter(Boolean),
    shifts: m.shifts || [],
  };
}

const EMP_ID_RX = /^BV-\d{4,}$/i;

/** Loads an employee by its employee ID (BV-1021). Sends 400/404 and returns null when it can't. */
async function findEmployee(req, res, id, { withNotes = false } = {}) {
  if (!EMP_ID_RX.test(String(id || ''))) { res.status(400).json({ success: false, message: 'Employee ID must look like BV-1021' }); return null; }
  const q = Employee.findOne({ employeeId: String(id).toUpperCase() });
  if (withNotes) q.select('+hrNotes');
  const emp = await q;
  if (!emp) { res.status(404).json({ success: false, message: 'Employee not found' }); return null; }
  return emp;
}

/** Name of the person making the change, as it appears in history and audit (their employee name when linked). */
async function actorName(req) {
  const me = await selfEmployee(req);
  return me ? me.name : req.user.name;
}

async function audit(req, area, action, target = '', fields = []) {
  try {
    await AuditLog.create({ actor: req.user._id, actorName: await actorName(req), actorRole: req.role, area, action, target, fields, ip: req.ip });
  } catch (e) { console.error('Audit log write failed:', e.message); }
}

async function addHistory(req, emp, type, detail, effectiveDate, { changes = [], payRelated = false } = {}) {
  return EmploymentHistory.create({ employee: emp._id, type, detail, effectiveDate, changes, payRelated, by: req.user._id, byName: await actorName(req) });
}

/** Employee _id → name, for showing "Reports to" by name like the page does. */
async function managerNames(ids) {
  const list = await Employee.find(ids ? { _id: { $in: ids } } : {}, 'name').lean();
  return new Map(list.map(e => [String(e._id), e.name]));
}

/**
 * Turns the page's "Reports to" value (a name, or "—" for nobody) into a manager _id.
 * Refuses unknown, ambiguous or exited managers, the person themselves, and loops (A → B → A).
 */
async function resolveManager(value, emp) {
  const v = String(value ?? '').trim();
  if (!v || v === '—' || v === '-') return { id: null };
  const matches = await Employee.find({ name: v, status: { $ne: 'Exited' }, isActive: true }, '_id name reportingManager');
  if (!matches.length) return { error: `Manager “${v}” not found among active employees` };
  if (matches.length > 1) return { error: `More than one active employee is called “${v}”` };
  const mgr = matches[0];
  if (emp && mgr._id.equals(emp._id)) return { error: 'Someone cannot report to themselves' };
  if (emp) {
    let cur = mgr, guard = 0;
    while (cur && cur.reportingManager && guard++ < 50) {
      if (cur.reportingManager.equals(emp._id)) return { error: `${v} already reports to ${emp.name}; this would make a loop` };
      cur = await Employee.findById(cur.reportingManager, 'reportingManager');
    }
  }
  return { id: mgr._id, name: mgr.name };
}

/** Friendly duplicate checks before MongoDB's unique indexes. */
async function duplicateErrors(values, selfId) {
  const errors = [], not = selfId ? { _id: { $ne: selfId } } : {};
  if (values.email) if (await Employee.exists({ ...not, workEmail: values.email.toLowerCase() })) errors.push(['email', 'Someone else already has this work email']);
  if (values.phone && digits(values.phone).length >= 10) if (await Employee.exists({ ...not, phoneKey: digits(values.phone).slice(-10) })) errors.push(['phone', 'This mobile number belongs to another employee']);
  if (values.pan) if (await Employee.exists({ ...not, panHash: blindIndex('pan:' + squash(values.pan)) })) errors.push(['pan', 'This PAN is already on another record']);
  if (values.aadhaarDigits) if (await Employee.exists({ ...not, aadhaarHash: blindIndex('aadhaar:' + values.aadhaarDigits) })) errors.push(['aadhaar', 'This Aadhaar is already on another record']);
  return errors;
}

/** MongoDB duplicate-key error → field error (for races the pre-checks can't see). */
function duplicateKeyError(err) {
  if (!err || err.code !== 11000) return null;
  const k = Object.keys(err.keyPattern || {})[0] || '';
  return { employeeId: ['id', 'This employee ID is already used'], workEmail: ['email', 'Someone else already has this work email'], phoneKey: ['phone', 'This mobile number belongs to another employee'], panHash: ['pan', 'This PAN is already on another record'], aadhaarHash: ['aadhaar', 'This Aadhaar is already on another record'], user: ['user', 'That login is already linked to another employee'] }[k] || ['', 'Duplicate value'];
}

function sendErrors(res, errors, status = 400) {
  const list = errors.map(([field, message]) => ({ field, message }));
  return res.status(status).json({ success: false, message: list.length === 1 ? list[0].message : `Please fix the ${list.length} highlighted fields`, errors: list });
}

/** One employee as this viewer may see it. */
async function serialize(req, emp, level, { maskIds = false } = {}) {
  const lv = level || (await accessLevel(req, emp));
  const names = emp.reportingManager ? await managerNames([emp.reportingManager]) : new Map();
  let linkedUser;
  if (lv === 'hr' && emp.user) { const u = await User.findById(emp.user, 'email role isActive').lean(); linkedUser = u ? { email: u.email, role: u.role, isActive: u.isActive } : null; }
  return toClient(emp, lv, { managerName: names.get(String(emp.reportingManager)) || '—', linkedUser, maskIds });
}

/** Removes pay amounts from a history line for people without pay access (same rule as the page). */
const redactPay = s => String(s || '').replace(/[Mm]onthly gross[^;.(]*/g, 'pay revised').replace(/₹\s?[\d,]+/g, '₹ ···');

const isObjectId = v => mongoose.Types.ObjectId.isValid(v);
const localToday = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in the server's time zone

module.exports = {
  DEFAULT_MASTERS, getMasters, findEmployee, actorName, audit, addHistory, managerNames, resolveManager,
  duplicateErrors, duplicateKeyError, sendErrors, serialize, redactPay, isObjectId, localToday, isHR, EMP_ID_RX,
};
