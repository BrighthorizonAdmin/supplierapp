/**
 * Links a login (users) to an employee record (employees), so that person sees their own profile:
 *
 *   npm run employee:link -- <login email> <employee ID>
 *   npm run employee:link -- priya@buvvas.com BV-1021
 *
 * Use "none" as the employee ID to remove the link.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Employee = require('../models/Employee');
const User = require('../models/User');

async function run() {
  const [email, empId] = process.argv.slice(2);
  if (!email || !empId) { console.error('Usage: npm run employee:link -- <login email> <employee ID | none>'); process.exit(1); }
  await connectDB();
  try {
    const u = await User.findOne({ email: email.trim().toLowerCase() });
    if (!u) { console.error(`No login with email ${email}`); process.exitCode = 1; return; }
    await Employee.updateMany({ user: u._id }, { $unset: { user: 1 } });
    if (empId.toLowerCase() === 'none') { u.employeeId = undefined; await u.save(); console.log(`${u.email}: no longer linked`); return; }
    const emp = await Employee.findOne({ employeeId: empId.trim().toUpperCase() });
    if (!emp) { console.error(`No employee ${empId}`); process.exitCode = 1; return; }
    if (emp.user && !emp.user.equals(u._id)) { console.error(`${emp.employeeId} is already linked to another login`); process.exitCode = 1; return; }
    emp.user = u._id; await emp.save();
    u.employeeId = emp.employeeId; await u.save();
    console.log(`${u.email} → ${emp.employeeId} ${emp.name}`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

run();
