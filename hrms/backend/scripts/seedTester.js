/**
 * Creates the TEST account that can use every role, for DEVELOPMENT / TESTING:
 *
 *   npm run seed:tester
 *
 * Email and password come from .env (SEED_TESTER_EMAIL, SEED_TESTER_PASSWORD).
 * Main role ADMIN, plus allowedRoles = ADMIN, HR, MANAGER, EMPLOYEE, so after signing in the
 * "View as" switch lets it move between the four role views. The server checks every switch
 * against these roles in MongoDB.
 * Safe to run more than once: an existing tester is updated to have all four roles, nothing else changes.
 *
 * IMPORTANT: remove this account (or its extra roles) before production.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');

async function seedTester() {
  const email = (process.env.SEED_TESTER_EMAIL || '').trim().toLowerCase();
  const password = process.env.SEED_TESTER_PASSWORD || '';
  const name = process.env.SEED_TESTER_NAME || 'Test User';
  if (!email || !password) {
    console.error('Set SEED_TESTER_EMAIL and SEED_TESTER_PASSWORD in backend/.env first.');
    process.exit(1);
  }

  await connectDB();
  try {
    await User.syncIndexes();
    const existing = await User.findOne({ email });
    if (existing) {
      const before = existing.availableRoles().join(', ');
      existing.allowedRoles = [...User.ROLES];
      await existing.save();
      console.log(`Tester already exists (${email}). Roles: ${before} → ${existing.availableRoles().join(', ')}. Password unchanged.`);
      return;
    }
    const u = await User.create({ name, email, password, role: 'ADMIN', allowedRoles: [...User.ROLES], isActive: true });
    console.log('Tester account created:');
    console.log(`  email: ${u.email}`);
    console.log(`  roles: ${u.availableRoles().join(', ')}`);
    console.log('\nWARNING: test account with every role. Remove it before production.');
  } catch (err) {
    console.error('Seeding failed:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seedTester();
