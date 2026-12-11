const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const ROLES = ['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'];
// Role names used before the ADMIN/HR/MANAGER/EMPLOYEE change (see scripts/migrateRoles.js)
const LEGACY_ROLES = { 'Super Admin': 'ADMIN', 'HR Manager': 'HR', Manager: 'MANAGER', Employee: 'EMPLOYEE' };
const BCRYPT_ROUNDS = 12;

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [100, 'Name must be at most 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true, // creates a unique index: duplicate emails are rejected by MongoDB
      lowercase: true,
      trim: true,
      maxlength: [254, 'Email is too long'],
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Email is not valid'],
    },
    // Registered mobile in E.164 format (+919876543210). Used for mobile OTP sign-in, SMS codes and password reset.
    mobile: {
      type: String,
      trim: true,
      match: [/^\+[1-9]\d{7,14}$/, 'Mobile must be in international format, e.g. +919876543210'],
      index: { unique: true, partialFilterExpression: { mobile: { $type: 'string' } } },
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [8, 'Password must be at least 8 characters'],
      select: false, // never loaded unless a query asks for it with .select('+password')
    },
    // Assigned only by an admin or a provisioning script, never by login or registration requests
    role: {
      type: String,
      enum: { values: ROLES, message: 'Role must be one of: ' + ROLES.join(', ') },
      default: 'EMPLOYEE',
      required: true,
    },
    employeeId: {
      type: String,
      trim: true,
      uppercase: true,
      // optional, but when present it must be unique
      index: { unique: true, partialFilterExpression: { employeeId: { $type: 'string' } } },
    },
    // Extra roles this account may switch to (e.g. the tester account). Empty for normal users,
    // who always have exactly one role. Set only by an admin or a provisioning script.
    allowedRoles: {
      type: [{ type: String, enum: { values: ROLES, message: 'Role must be one of: ' + ROLES.join(', ') } }],
      default: undefined,
    },
    // TEST ACCOUNTS ONLY: which employee record this account acts as in each role (e.g. { MANAGER: 'BV-1008' }).
    // Normal users are linked to their own record through employees.user instead.
    personas: { type: Map, of: String, default: undefined },
    isActive: {
      type: Boolean,
      default: true,
    },
    passwordChangedAt: Date,
    lastLoginAt: Date,
    // Limits for this one person on top of their role (Users & access › Access for one person). Never used for Admin.
    restrictions: {
      screensOff: { type: [String], default: [] }, // screen ids from config/screens.js
      loginHours: { type: { _id: false, days: [String], from: String, to: String }, default: null }, // null = any time
      devices: {
        trustedOnly: { type: Boolean, default: false }, // only devices marked allowed may sign in
        known: [{ _id: false, id: String, label: String, firstSeen: Date, lastSeen: Date, allowed: Boolean, allowedBy: String }],
      },
      updatedByName: String, updatedAt: Date,
    },
    invitedAt: Date,
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  {
    timestamps: true, // adds createdAt and updatedAt
    collection: 'users',
    toJSON: {
      transform(_doc, ret) {
        delete ret.password;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Hash the password whenever it is set or changed. Plain-text passwords are never stored.
userSchema.pre('save', async function hashPassword(next) {
  if (!this.isModified('password')) return next();
  try {
    this.password = await bcrypt.hash(this.password, BCRYPT_ROUNDS);
    if (!this.isNew) this.passwordChangedAt = new Date();
    next();
  } catch (err) {
    next(err);
  }
});

// False when the stored role is missing or unreadable, e.g. another application sharing this database saved it as a
// list (["HR"]). Such an account gets no access at all until the record is repaired: npm run migrate:roles
userSchema.methods.hasValidRole = function hasValidRole() {
  return ROLES.includes(this.role);
};

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

// Every role this account may use: its main role plus any allowedRoles, in a fixed order.
userSchema.methods.availableRoles = function availableRoles() {
  const set = new Set([this.role, ...(this.allowedRoles || [])]);
  return ROLES.filter(r => set.has(r));
};

// Only the fields that are safe to send to the browser. `activeRole` is the role in use for this session.
userSchema.methods.toSafeObject = function toSafeObject(activeRole) {
  const roles = this.availableRoles();
  return {
    id: this._id.toString(),
    name: this.name,
    email: this.email,
    role: roles.includes(activeRole) ? activeRole : this.role,
    roles,
    employeeId: this.employeeId || null,
  };
};

const User = mongoose.model('User', userSchema);

module.exports = User;
module.exports.ROLES = ROLES;
module.exports.LEGACY_ROLES = LEGACY_ROLES;
