/**
 * One-time migration of role values to ADMIN / HR / MANAGER / EMPLOYEE.
 *
 *   npm run migrate:roles            (shows what would change, changes nothing)
 *   npm run migrate:roles -- --apply (makes the changes)
 *
 * Old values are mapped: Super Admin → ADMIN, HR Manager → HR, Manager → MANAGER, Employee → EMPLOYEE.
 * A role stored as a list with one value (["HR"], written by another application that used the same database) becomes that value.
 * A user with a missing or unknown role is NOT given any access: they are set to EMPLOYEE and
 * DEACTIVATED, and listed so an admin can assign the right role. Nobody is ever promoted to ADMIN.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const { ROLES, LEGACY_ROLES } = require('../models/User');

async function migrate() {
  const apply = process.argv.includes('--apply');
  await connectDB();
  const users = mongoose.connection.collection('users');
  let mapped = 0, flagged = 0, ok = 0;
  for (const u of await users.find({}, { projection: { email: 1, role: 1, isActive: 1 } }).toArray()) {
    if (ROLES.includes(u.role)) { ok++; continue; }
    const value = Array.isArray(u.role) && u.role.length === 1 ? u.role[0] : u.role;
    const target = typeof value !== 'string' ? null : ROLES.includes(value) ? value : LEGACY_ROLES[value];
    if (target) {
      mapped++;
      console.log(`${apply ? 'updated ' : 'would update'}  ${u.email}: ${JSON.stringify(u.role)} → ${target}`);
      if (apply) await users.updateOne({ _id: u._id }, { $set: { role: target } });
    } else {
      flagged++;
      console.log(`${apply ? 'DEACTIVATED' : 'would deactivate'}  ${u.email}: role ${JSON.stringify(u.role) ?? '(none)'} is not recognised → EMPLOYEE, inactive until an admin assigns a role`);
      if (apply) await users.updateOne({ _id: u._id }, { $set: { role: 'EMPLOYEE', isActive: false } });
    }
  }
  console.log(`\n${ok} already correct, ${mapped} ${apply ? 'mapped' : 'to map'}, ${flagged} ${apply ? 'deactivated for review' : 'to deactivate for review'}.`);
  if (!apply && (mapped || flagged)) console.log('Run again with --apply to make these changes:  npm run migrate:roles -- --apply');
  await mongoose.disconnect();
}

migrate();
