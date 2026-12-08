/**
 * One-time migration of role values to ADMIN / HR / MANAGER / EMPLOYEE.
 *
 *   npm run migrate:roles            (shows what would change, changes nothing)
 *   npm run migrate:roles -- --apply (makes the changes)
 *
 * Old values are mapped: Super Admin → ADMIN, HR Manager → HR, Manager → MANAGER, Employee → EMPLOYEE.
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
    if (LEGACY_ROLES[u.role]) {
      mapped++;
      console.log(`${apply ? 'updated ' : 'would update'}  ${u.email}: "${u.role}" → ${LEGACY_ROLES[u.role]}`);
      if (apply) await users.updateOne({ _id: u._id }, { $set: { role: LEGACY_ROLES[u.role] } });
    } else {
      flagged++;
      console.log(`${apply ? 'DEACTIVATED' : 'would deactivate'}  ${u.email}: role "${u.role ?? '(none)'}" is not recognised → EMPLOYEE, inactive until an admin assigns a role`);
      if (apply) await users.updateOne({ _id: u._id }, { $set: { role: 'EMPLOYEE', isActive: false } });
    }
  }
  console.log(`\n${ok} already correct, ${mapped} ${apply ? 'mapped' : 'to map'}, ${flagged} ${apply ? 'deactivated for review' : 'to deactivate for review'}.`);
  if (!apply && (mapped || flagged)) console.log('Run again with --apply to make these changes:  npm run migrate:roles -- --apply');
  await mongoose.disconnect();
}

migrate();
