/**
 * Loads the page's demo employees into MongoDB ONCE and links the test logins to their records:
 *
 *   npm run seed:employees
 *
 * - Employees that already exist (same employee ID) are left untouched, so it is safe to run again.
 * - Links: SEED_ADMIN_EMAIL → BV-1001 Meera Iyer, SEED_HR_EMAIL → BV-1013 Lavanya Kumar,
 *          SEED_MANAGER_EMAIL → BV-1008 Sanjay Rao, SEED_EMPLOYEE_EMAIL → BV-1021 Priya Sharma
 *   (the same people the page shows for each role).
 * - The multi-role tester acts as those same four people in each role (User.personas).
 * After this, MongoDB is the only place employee records are kept; the browser no longer stores them.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Employee = require('../models/Employee');
const EmploymentHistory = require('../models/EmploymentHistory');
const EmployeeExit = require('../models/EmployeeExit');
const SalaryRevision = require('../models/SalaryRevision');
const HrMaster = require('../models/HrMaster');
const Counter = require('../models/Counter');
const User = require('../models/User');
const { validateEmployee } = require('../services/employeeFields');

const LINKS = [
  [process.env.SEED_ADMIN_EMAIL, 'BV-1001', 'ADMIN'],
  [process.env.SEED_HR_EMAIL, 'BV-1013', 'HR'],
  [process.env.SEED_MANAGER_EMAIL, 'BV-1008', 'MANAGER'],
  [process.env.SEED_EMPLOYEE_EMAIL, 'BV-1021', 'EMPLOYEE'],
];

async function run() {
  const data = require('../seed/employees.demo.json');
  await connectDB();
  try {
    await Promise.all([Employee, EmploymentHistory, EmployeeExit, SalaryRevision].map(m => m.syncIndexes()));

    // lists the form chooses from
    const used = [...new Set(data.employees.map(e => e.loc))];
    await HrMaster.updateOne({ _id: 'employees' }, {
      $setOnInsert: { departments: data.masters.departments, shifts: data.masters.shifts },
      $addToSet: { designations: { $each: data.masters.designations }, offices: { $each: [...data.masters.offices, ...used] } },
    }, { upsert: true });
    const m = await HrMaster.findById('employees').lean();
    const masters = { departments: m.departments, designations: m.designations, offices: m.offices, shifts: m.shifts };

    // 1) employees, without managers first
    const added = new Map();
    for (const e of data.employees) {
      if (await Employee.exists({ employeeId: e.id })) continue;
      const v = validateEmployee({ ...e, mgr: undefined, st: e.st === 'Exited' ? undefined : e.st }, { masters, isCreate: true });
      if (v.errors.length) { console.warn(`  ${e.id} ${e.name}: skipped (${v.errors.map(x => x[1]).join('; ')})`); continue; }
      const emp = new Employee({ employeeId: e.id, status: e.st, ctc: e.ctc || 0 });
      emp.set(v.set);
      if (e.st === 'Exited') emp.status = 'Exited';
      if (e.probEnd) emp.probationEnd = e.probEnd;
      if (e.leaveOv && Object.keys(e.leaveOv).length) emp.leaveOverrides = e.leaveOv;
      if (e.sal) emp.salaryStructure = e.sal;
      if (e.rehire) emp.rehireEligible = e.rehire;
      emp.hrNotes = (e.notes || []).map(n => ({ text: n.text, byName: n.by, date: new Date(n.date + 'T09:00:00Z') }));
      await emp.save();
      added.set(e.id, emp);
    }
    // 2) reporting managers (by name, as in the page)
    for (const e of data.employees) {
      const emp = added.get(e.id);
      if (!emp || !e.mgr || e.mgr === '—') continue;
      const mgr = await Employee.findOne({ name: e.mgr }, '_id');
      if (mgr) { emp.reportingManager = mgr._id; await emp.save(); }
    }
    // 3) history, exits and salary revisions of the employees added now
    for (const h of data.history) {
      const emp = added.get(h.emp);
      if (emp) await EmploymentHistory.create({ employee: emp._id, type: h.type, detail: h.detail, effectiveDate: h.date, byName: h.by, payRelated: /gross|₹/.test(h.detail) });
    }
    for (const e of data.employees) {
      const emp = added.get(e.id);
      if (emp && !data.history.some(h => h.emp === e.id && h.type === 'Joined')) await EmploymentHistory.create({ employee: emp._id, type: 'Joined', detail: `${emp.designation} · ${emp.department} · ${emp.office}`, effectiveDate: e.doj, byName: 'Data import' });
    }
    let n = 1;
    for (const x of data.exits) {
      const emp = [...added.values()].find(z => z.name === x.name);
      if (!emp) continue;
      n = Math.max(n, Number(x.id.slice(2)) || 0);
      await EmployeeExit.create({ exitId: x.id, employee: emp._id, type: x.type, resignationDate: x.applied, lastWorkingDay: x.lwd, reason: x.reason, rehire: x.rehire || 'Yes', status: x.status, checklist: x.checklist, fnf: x.fnf, hist: x.hist });
    }
    await Counter.updateOne({ _id: 'exit' }, { $max: { seq: n } }, { upsert: true });
    for (const r of data.salaryRevisions) {
      const emp = [...added.values()].find(z => z.name === r.emp);
      if (emp) await SalaryRevision.create({ revisionId: r.id, employee: emp._id, effectiveMonth: r.from, monthlyGross: r.gross, note: r.note });
    }
    const max = (await Employee.find({}, 'employeeId').lean()).reduce((a, e) => Math.max(a, Number(e.employeeId.slice(3)) || 0), 1000);
    await Counter.updateOne({ _id: 'employeeId' }, { $max: { seq: max } }, { upsert: true });
    console.log(`Employees added: ${added.size} (already there: ${data.employees.length - added.size})`);

    // 4) link the test logins to their employee records
    for (const [email, empId] of LINKS) {
      if (!email) continue;
      const u = await User.findOne({ email: email.toLowerCase() });
      const emp = await Employee.findOne({ employeeId: empId });
      if (!u || !emp) { console.log(`  link ${email} → ${empId}: ${!u ? 'login not found (run seed:admin / seed:users first)' : 'employee not found'}`); continue; }
      if (emp.user && !emp.user.equals(u._id)) { console.log(`  link ${email} → ${empId}: that record is already linked to another login, left as it is`); continue; }
      await Employee.updateMany({ user: u._id, _id: { $ne: emp._id } }, { $unset: { user: 1 } });
      emp.user = u._id; await emp.save();
      u.employeeId = empId; await u.save();
      console.log(`  linked ${u.email} → ${empId} ${emp.name}`);
    }
    // 5) the multi-role tester acts as the same four people
    const tester = process.env.SEED_TESTER_EMAIL && (await User.findOne({ email: process.env.SEED_TESTER_EMAIL.toLowerCase() }));
    if (tester) {
      tester.personas = Object.fromEntries(LINKS.map(([, empId, role]) => [role, empId]));
      await tester.save();
      console.log(`  tester ${tester.email} acts as: ${LINKS.map(([, id, r]) => `${r} → ${id}`).join(', ')}`);
    }
  } catch (err) {
    console.error('Seeding failed:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

run();
