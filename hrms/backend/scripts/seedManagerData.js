/**
 * Sample data for testing the Manager module (DEVELOPMENT / TESTING ONLY):
 *
 *   npm run seed:manager
 *
 * What it does (safe to run again: a collection that already has rows is skipped):
 *  - Creates a login for the second manager, Vikram Joshi (BV-1012), from SEED_MANAGER2_EMAIL / SEED_MANAGER2_PASSWORD in .env,
 *    and links it to his employee record. Vikram's team (Neha Gupta, Karthik S) is separate from Sanjay Rao's team,
 *    so you can prove one manager cannot reach the other's people.
 *  - Adds one demo employee, Ishaan Rao (BV-1090), reporting to Priya Sharma, so Sanjay Rao has an INDIRECT report.
 *  - Adds attendance (last 12 days), leave requests, attendance corrections, timesheet entries, tasks, goals and reviews.
 * Run `npm run seed:employees` and `npm run seed:users` first.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Counter = require('../models/Counter');
const Attendance = require('../models/Attendance');
const AttendanceCorrection = require('../models/AttendanceCorrection');
const LeaveRequest = require('../models/LeaveRequest');
const WorkLog = require('../models/WorkLog');
const Task = require('../models/Task');
const Goal = require('../models/Goal');
const PerformanceReview = require('../models/PerformanceReview');

const iso = d => d.toISOString().slice(0, 10);
const today = new Date(new Date().toLocaleDateString('en-CA') + 'T00:00:00Z');
const day = n => iso(new Date(today.getTime() + n * 86400000));
const next = (name, floor = 100) => Counter.next(name, floor);

async function run() {
  await connectDB();
  try {
    await Promise.all([Attendance, AttendanceCorrection, LeaveRequest, WorkLog, Task, Goal, PerformanceReview].map(m => m.syncIndexes()));
    const emp = {};
    for (const e of await Employee.find({}, 'employeeId name _id reportingManager')) emp[e.employeeId] = e;
    for (const need of ['BV-1008', 'BV-1012', 'BV-1021', 'BV-1034', 'BV-1039', 'BV-1052', 'BV-1027', 'BV-1045']) {
      if (!emp[need]) { console.error(`Employee ${need} is missing. Run "npm run seed:employees" first.`); process.exitCode = 1; return; }
    }

    // Second manager login
    const email = (process.env.SEED_MANAGER2_EMAIL || '').trim().toLowerCase(), password = process.env.SEED_MANAGER2_PASSWORD || '';
    if (email && password) {
      let u = await User.findOne({ email });
      if (!u) { u = await User.create({ name: 'Vikram Joshi', email, password, role: 'MANAGER', employeeId: 'BV-1012', isActive: true }); console.log(`created  MANAGER  ${email}  (Vikram Joshi, BV-1012)`); }
      const v = await Employee.findById(emp['BV-1012']._id);
      if (!v.user) { v.user = u._id; await v.save(); }
      if (u.employeeId !== 'BV-1012') { u.employeeId = 'BV-1012'; await u.save(); }
    } else console.log('SEED_MANAGER2_EMAIL / SEED_MANAGER2_PASSWORD not set: skipping the second manager login.');

    // An indirect report for Sanjay Rao (reports to Priya Sharma, who reports to Sanjay)
    if (!emp['BV-1090']) {
      emp['BV-1090'] = await Employee.create({ employeeId: 'BV-1090', name: 'Ishaan Rao', designation: 'Sales Trainee', department: 'Sales', office: 'Hyderabad', dateOfJoining: new Date(day(-120) + 'T00:00:00Z'), reportingManager: emp['BV-1021']._id, status: 'Active', employmentType: 'Intern' });
      console.log('created  employee BV-1090 Ishaan Rao (reports to Priya Sharma)');
    }
    const id = k => emp[k]._id;
    const sales = ['BV-1021', 'BV-1034', 'BV-1039', 'BV-1052', 'BV-1090'], eng = ['BV-1027', 'BV-1045'];

    if (!(await Attendance.countDocuments())) {
      const rows = [];
      for (const k of [...sales, ...eng, 'BV-1008', 'BV-1012']) for (let n = -12; n <= 0; n++) {
        const d = new Date(today.getTime() + n * 86400000), dow = d.getUTCDay();
        let status = 'Present', checkIn = '09:' + String(25 + ((n * 7 + k.length) % 10)).padStart(2, '0'), checkOut = '18:' + String(30 + ((n * 3) % 20)).padStart(2, '0');
        if (dow === 0) { rows.push({ employee: id(k), date: iso(d), status: 'Weekly off' }); continue; }
        if (n === 0 && k === 'BV-1052') continue;                       // not marked yet today
        if (n === -2 && k === 'BV-1034') status = 'Absent';
        if (n === -1 && k === 'BV-1021') status = 'Late', checkIn = '10:20';
        if (n === 0 && k === 'BV-1045') status = 'On leave';
        if (status === 'Absent' || status === 'On leave') { rows.push({ employee: id(k), date: iso(d), status }); continue; }
        if (n === 0) checkOut = undefined;
        const [ih, im] = checkIn.split(':').map(Number), [oh, om] = (checkOut || checkIn).split(':').map(Number);
        rows.push({ employee: id(k), date: iso(d), status, checkIn, checkOut, workedMinutes: checkOut ? oh * 60 + om - (ih * 60 + im) : 0, source: 'Biometric' });
      }
      await Attendance.insertMany(rows);
      console.log(`created  ${rows.length} attendance rows`);
    }

    if (!(await LeaveRequest.countDocuments())) {
      const L = [
        ['BV-1034', 'Earned leave', day(5), day(7), 3, 'Family function in Nellore', 'Pending'],
        ['BV-1021', 'Casual leave', day(10), day(10), 1, 'Personal work', 'Pending'],
        ['BV-1090', 'Sick leave', day(-3), day(-2), 2, 'Fever', 'Pending'],
        ['BV-1027', 'Earned leave', day(14), day(18), 5, 'Year-end trip', 'Pending'],
        ['BV-1045', 'Casual leave', day(0), day(1), 2, 'Wedding at home', 'Approved'],
        ['BV-1039', 'Casual leave', day(-9), day(-9), 1, 'Bank work', 'Approved'],
        ['BV-1052', 'Casual leave', day(-6), day(-6), 1, 'Not applied in time', 'Rejected'],
      ];
      for (const [k, type, from, to, days, reason, status] of L) {
        const mgr = status === 'Pending' ? {} : { managerDecision: { byName: 'Seed', at: new Date(), comment: status === 'Rejected' ? 'Please apply in advance' : 'Approved', outcome: status === 'Rejected' ? 'Rejected' : 'Approved' } };
        await LeaveRequest.create({ requestId: 'LV' + (await next('leave')), employee: id(k), type, from, to, days, reason, status, ...mgr, history: [{ by: 'Seed', action: 'Applied' }] });
      }
      // a request by Sanjay himself, to prove he cannot approve his own
      await LeaveRequest.create({ requestId: 'LV' + (await next('leave')), employee: id('BV-1008'), type: 'Casual leave', from: day(20), to: day(20), days: 1, reason: 'Personal', history: [{ by: 'Seed', action: 'Applied' }] });
      console.log(`created  ${L.length + 1} leave requests`);
    }

    if (!(await AttendanceCorrection.countDocuments())) {
      const C = [['BV-1039', day(-4), 'Missed check-out', '09:35', '18:20', 'Client visit; app had no network', 'Pending'], ['BV-1052', day(-5), 'Marked absent but present', '09:30', '18:10', 'Mobile check-in failed', 'Pending'], ['BV-1045', day(-3), 'Missed check-out', '09:28', '18:45', 'Left from the site', 'Pending']];
      for (const [k, date, type, checkIn, checkOut, reason, status] of C)
        await AttendanceCorrection.create({ requestId: 'AC' + (await next('attcorr')), employee: id(k), date, type, checkIn, checkOut, reason, status, history: [{ by: 'Seed', action: 'Requested' }] });
      console.log(`created  ${C.length} attendance corrections`);
    }

    if (!(await WorkLog.countDocuments())) {
      const rows = [];
      for (const k of [...sales, ...eng, 'BV-1008']) for (const n of [-3, -2, -1]) rows.push({ employee: id(k), date: day(n), task: k.startsWith('BV-102') || k === 'BV-1008' ? 'Dealer follow-ups' : 'Feature work', project: eng.includes(k) ? 'HRMS' : 'Sales pipeline', start: '10:00', end: '13:30', hours: 3.5 });
      await WorkLog.insertMany(rows);
      console.log(`created  ${rows.length} timesheet entries`);
    }

    if (!(await Task.countDocuments())) {
      const mk = async (by, to, title, priority, due, status, progress) => Task.create({ taskId: 'T' + (await next('task')), title, description: '', priority, due, assignedTo: id(to), assignedBy: id(by), status, progress, completedAt: status === 'Done' ? new Date() : undefined, history: [{ by: 'Seed', action: 'Assigned' }] });
      await mk('BV-1008', 'BV-1021', 'Prepare the Q4 dealer plan', 'High', day(6), 'In progress', 40);
      await mk('BV-1008', 'BV-1034', 'Update the pipeline report', 'Medium', day(-2), 'To do', 0);
      await mk('BV-1008', 'BV-1039', 'Send quotes to Kochi restaurants', 'Medium', day(3), 'Done', 100);
      await mk('BV-1012', 'BV-1027', 'Ship the attendance API', 'Urgent', day(4), 'In progress', 60);
      console.log('created  4 tasks');
    }

    if (!(await Goal.countDocuments())) {
      const G = [['BV-1021', 'Close ₹12 L of new business this quarter', 'Won value', '₹12,00,000', 70, 40], ['BV-1034', 'Reply to every new lead within 15 minutes', 'First-response SLA', '90%', 80, 40], ['BV-1027', 'Ship the HRMS attendance module', 'Milestones', '4', 80, 60], ['BV-1045', 'Reduce billing app crashes', 'Crash-free sessions', '99.5%', 60, 100]];
      for (const [k, title, kpi, target, progress, weight] of G) await Goal.create({ goalId: 'G' + (await next('goal')), employee: id(k), title, kpi, target, progress, weight, due: day(30), setBy: id(k === 'BV-1027' || k === 'BV-1045' ? 'BV-1012' : 'BV-1008'), history: [{ by: 'Seed', action: 'Goal created' }] });
      console.log(`created  ${G.length} goals`);
    }

    if (!(await PerformanceReview.countDocuments())) {
      await PerformanceReview.create({ reviewId: 'R' + (await next('review')), employee: id('BV-1021'), cycle: 'Q3 2026', status: 'Manager review', selfRating: 4, selfText: 'Beat the quarterly target by 8%.' });
      await PerformanceReview.create({ reviewId: 'R' + (await next('review')), employee: id('BV-1039'), cycle: 'Q3 2026', status: 'Completed', selfRating: 4, selfText: 'Built the Kochi segment.', managerRating: 4, managerText: 'Great ownership of Kerala.', reviewedBy: id('BV-1008'), reviewedAt: new Date() });
      console.log('created  2 reviews');
    }
    console.log('\nDone. Test accounts only: do not use this data in production.');
  } catch (err) {
    console.error('Seeding failed:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

run();
