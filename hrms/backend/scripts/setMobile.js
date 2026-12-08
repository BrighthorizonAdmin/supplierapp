/**
 * Sets a user's registered mobile number (used to reset the password by SMS).
 * For admins/provisioning only; there is no public way to change these.
 *
 *   npm run user:mobile -- <email> <mobile>
 *   npm run user:mobile -- hr@buvvas.com "+91 98765 43210"
 *
 * Use "none" as the mobile to remove it.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');
const { normalizeMobile } = require('../utils/contact');

async function run() {
  const [email, mobileRaw] = process.argv.slice(2);
  if (!email || !mobileRaw) {
    console.error('Usage: npm run user:mobile -- <email> <mobile|none>');
    process.exit(1);
  }
  const mobile = mobileRaw === 'none' ? null : normalizeMobile(mobileRaw);
  if (mobileRaw !== 'none' && !mobile) { console.error(`Not a valid mobile number: ${mobileRaw}`); process.exit(1); }

  await connectDB();
  try {
    await User.syncIndexes();
    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user) { console.error(`No user with email ${email}`); process.exitCode = 1; return; }
    user.mobile = mobile || undefined;
    await user.save();
    console.log(`${user.email}: mobile = ${user.mobile || '(none)'}`);
  } catch (err) {
    console.error(err.code === 11000 ? 'That mobile number is already registered to another user.' : err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

run();
