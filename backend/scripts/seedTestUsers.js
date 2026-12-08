/**
 * Creates one test login per non-admin role, for DEVELOPMENT / TESTING:
 *
 *   npm run seed:users
 *
 * Emails, passwords and (optional) mobiles come from .env (SEED_HR_*, SEED_MANAGER_*, SEED_EMPLOYEE_*).
 * Names and employee IDs match the demo employees in the existing page, so the
 * role-based screens show the right person and team.
 * Safe to run more than once: existing users are left unchanged.
 *
 * IMPORTANT: test accounts only. Delete them or change their passwords before production.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');
const { normalizeMobile } = require('../utils/contact');

const USERS = [
  { key: 'HR', name: 'Lavanya Kumar', role: 'HR', employeeId: 'BV-1013' },
  { key: 'MANAGER', name: 'Sanjay Rao', role: 'MANAGER', employeeId: 'BV-1008' },
  { key: 'EMPLOYEE', name: 'Priya Sharma', role: 'EMPLOYEE', employeeId: 'BV-1021' },
];

async function seedTestUsers() {
  const list = USERS.map(u => ({
    ...u,
    email: (process.env[`SEED_${u.key}_EMAIL`] || '').trim().toLowerCase(),
    password: process.env[`SEED_${u.key}_PASSWORD`] || '',
    mobileRaw: (process.env[`SEED_${u.key}_MOBILE`] || '').trim(),
  }));
  const missing = list.filter(u => !u.email || !u.password).map(u => `SEED_${u.key}_EMAIL / SEED_${u.key}_PASSWORD`);
  if (missing.length) {
    console.error('Set these in backend/.env first:\n  ' + missing.join('\n  '));
    process.exit(1);
  }
  for (const u of list) {
    u.mobile = u.mobileRaw ? normalizeMobile(u.mobileRaw) : undefined;
    if (u.mobileRaw && !u.mobile) { console.error(`SEED_${u.key}_MOBILE is not a valid mobile number: ${u.mobileRaw}`); process.exit(1); }
  }

  await connectDB();
  try {
    await User.syncIndexes();
    for (const u of list) {
      if (await User.findOne({ email: u.email })) {
        console.log(`exists   ${u.role.padEnd(8)} ${u.email}  (unchanged)`);
        continue;
      }
      // password is hashed with bcrypt by the pre-save hook in models/User.js
      await User.create({ name: u.name, email: u.email, password: u.password, role: u.role, employeeId: u.employeeId, mobile: u.mobile, isActive: true });
      console.log(`created  ${u.role.padEnd(8)} ${u.email}  (${u.name}, ${u.employeeId}${u.mobile ? ', ' + u.mobile : ''})`);
    }
    console.log('\nWARNING: test accounts only. Delete them or change their passwords before production.');
  } catch (err) {
    console.error('Seeding failed:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seedTestUsers();
