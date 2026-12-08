/**
 * Creates the initial Super Admin account for DEVELOPMENT / TESTING.
 *
 *   npm run seed:admin
 *
 * Reads SEED_ADMIN_NAME, SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD from .env.
 * Safe to run more than once: if a user with that email already exists, nothing is changed.
 *
 * IMPORTANT: change this account's password before any production use.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');

async function seedAdmin() {
  const name = process.env.SEED_ADMIN_NAME || 'Admin';
  const email = (process.env.SEED_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD || '';

  if (!email || !password) {
    console.error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in backend/.env before running the seed script.');
    process.exit(1);
  }

  await connectDB();

  try {
    await User.syncIndexes(); // make sure the unique email index exists

    const existing = await User.findOne({ email });
    if (existing) {
      console.log(`Admin user already exists (${email}). Nothing was changed.`);
      return;
    }

    // The password is hashed with bcrypt by the pre-save hook in models/User.js
    const admin = await User.create({ name, email, password, role: 'ADMIN', isActive: true });
    console.log('Initial admin user created:');
    console.log(`  id:    ${admin._id}`);
    console.log(`  name:  ${admin.name}`);
    console.log(`  email: ${admin.email}`);
    console.log(`  role:  ${admin.role}`);
    console.log('');
    console.log('WARNING: this is a development/testing account. Change its password before production use.');
  } catch (err) {
    if (err.code === 11000) console.log(`Admin user already exists (${email}). Nothing was changed.`);
    else {
      console.error('Seeding failed:', err.message);
      process.exitCode = 1;
    }
  } finally {
    await mongoose.disconnect();
  }
}

seedAdmin();
