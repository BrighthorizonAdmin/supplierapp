const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('./model/User.model');
const Role = require('../roles/role.model');
const { JWT_SECRET, JWT_EXPIRES_IN, FRONTEND_URL } = require('../../config/env');
const { AppError } = require('../../middlewares/error.middleware');
const auditService = require('../audit/audit.service');
const { sendMail } = require('../crm/crm.mail');

const { MASTER_ROLE, SUPER_ROLE, isMasterAdmin } = require('../../utils/permissions');

/**
 * Who may give out roles. A Master Admin is made, changed or given a new password by a
 * Master Admin; while there is none yet, a Super Admin may appoint the first. Nobody
 * else can change their own roles. `target` is the user being changed, if any.
 */
const assertMayManage = async (actor, { target, roles } = {}) => {
  if (isMasterAdmin(actor)) return;
  if (target && isMasterAdmin(target)) throw new AppError('This user can be changed by a Master Admin', 403);
  if (!roles) return;
  const current = [].concat(target?.role || []);
  if (roles.includes(MASTER_ROLE)) {
    const first = [].concat(actor?.role || []).includes(SUPER_ROLE) && !(await User.exists({ role: MASTER_ROLE }));
    if (!first) throw new AppError('The Master Admin role can be given by a Master Admin', 403);
    return;
  }
  const changed = roles.length !== current.length || roles.some((r) => !current.includes(r));
  if (target && changed && String(target._id) === String(actor?.id)) throw new AppError('You cannot change your own roles', 403);
};

/**
 * Fetch merged permissions for one role (string) or multiple roles (array).
 * Master Admin always gets ['*'] regardless of DB state.
 */
const getPermissionsForRole = async (roleInput) => {
  const roles = Array.isArray(roleInput) ? roleInput : [roleInput];

  if (roles.includes(MASTER_ROLE)) return ['*'];

  const roleDocs = await Role.find({ name: { $in: roles }, isActive: true }).lean();

  // Merge and deduplicate permissions across all matched roles
  const merged = [...new Set(roleDocs.flatMap((r) => r.permissions))];
  return merged;
};

/**
 * Sign a JWT token embedding the user's permissions.
 * Permissions come from the role document in DB at login/register time.
 */
const signToken = (user, permissions = []) => {
  return jwt.sign(
    {
      id: user._id,
      role: user.role,
      name: user.name,
      email: user.email,
      permissions,
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
};

const register = async (data, actor) => {
  // No actor only for the very first user (see bootstrapOrAuth)
  if (actor) await assertMayManage(actor, { roles: [].concat(data.role || []).map((r) => String(r).toLowerCase().trim()) });
  const existing = await User.findOne({ email: data.email });
  if (existing) throw new AppError('Email is already registered', 409);

  // Validate that the role exists (skip check on very first user — bootstrap)
  if (data.role && data.role !== 'super-admin') {
    const roleDoc = await Role.findOne({ name: data.role.toLowerCase() });
    if (!roleDoc) throw new AppError(`Role "${data.role}" does not exist`, 400);
  }

  const user = await User.create(data);
  await auditService.log('user', user._id, 'create', user._id, { after: { name: user.name, role: user.role } });

  const permissions = await getPermissionsForRole(user.role);
  const token = signToken(user, permissions);
  return { user, token, permissions };
};

const login = async (email, password, meta = {}) => {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
  if (!user) throw new AppError('Invalid email or password', 401);
  if (!user.isActive) throw new AppError('Your account has been deactivated. Contact admin.', 403);

  const isMatch = await user.comparePassword(password);
  if (!isMatch) throw new AppError('Invalid email or password', 401);

  const isFirstLogin = user.isFirstLogin;

  user.lastLogin = new Date();
  await user.save({ validateBeforeSave: false });

  await auditService.log('user', user._id, 'login', user._id, {}, meta);

  const permissions = await getPermissionsForRole(user.role);
  const token = signToken(user, permissions);

  // Low-stock check on every login — non-blocking
  let lowStockCount = 0;
  let outOfStockCount = 0;
  try {
    const Product = require('../products/model/Product.model');
    const { STOCK_FILTERS } = require('../../utils/stockLevels');
    // Shared rule: 1–15 pieces = low stock, 0 = out of stock.
    [lowStockCount, outOfStockCount] = await Promise.all([
      Product.countDocuments({ isActive: true, ...STOCK_FILTERS['low-stock'] }),
      Product.countDocuments({ isActive: true, ...STOCK_FILTERS['out-of-stock'] }),
    ]);

    const total = lowStockCount + outOfStockCount;
    if (total > 0) {
      const notificationService = require('../notifications/notification.service');
      const Notification = require('../notifications/model/Notification.model');
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      // Create at most one low-stock alert per user per day
      const alreadyAlerted = await Notification.exists({
        recipientId: user._id,
        type: 'warning',
        isRead: false,
        createdAt: { $gte: todayStart },
        title: 'Low Stock Alert',
      });

      if (!alreadyAlerted) {
        const parts = [];
        if (lowStockCount > 0) parts.push(`${lowStockCount} low-stock`);
        if (outOfStockCount > 0) parts.push(`${outOfStockCount} out-of-stock`);
        await notificationService.create({
          recipientId: user._id,
          title: 'Low Stock Alert',
          message: `${parts.join(' and ')} product${total !== 1 ? 's' : ''} need attention. Review your inventory.`,
          type: 'warning',
          relatedEntity: { entityType: 'Inventory', entityId: user._id },
        });
      }
    }
  } catch (err) {
    console.error('[Auth] Low-stock check failed:', err.message);
  }

  return { user, token, permissions, isFirstLogin, lowStockCount, outOfStockCount };
};

const getMe = async (userId) => {
  const user = await User.findById(userId).lean();
  if (!user) throw new AppError('User not found', 404);

  const permissions = await getPermissionsForRole(user.role);
  return { ...user, permissions };
};

const getUsers = async (query = {}) => {
  const { getPagination, buildMeta } = require('../../utils/pagination');
  const { page, limit, skip } = getPagination(query);
  const match = {};
  if (query.role) match.role = query.role;
  if (query.isActive !== undefined) match.isActive = query.isActive === 'true';

  const [data, total] = await Promise.all([
    User.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(match),
  ]);
  return { data, pagination: buildMeta(total, page, limit) };
};

const createUser = async (data, performedBy, actor) => {
  const existing = await User.findOne({ email: data.email });
  if (existing) throw new AppError('Email is already registered', 409);

  // ensure roles is array
  const roles = Array.isArray(data.role) && data.role.length > 0
    ? data.role.map(r => r.toLowerCase())
    : ['read-only'];

  // validate roles
  const roleDocs = await Role.find({ name: { $in: roles } });

  if (roleDocs.length !== roles.length) {
    throw new AppError(`One or more roles do not exist`, 400);
  }
  await assertMayManage(actor, { roles });

  const user = await User.create({ ...data, role: roles,isFirstLogin: true, });
  await auditService.log('user', user._id, 'create', performedBy, {
    after: { name: user.name, email: user.email, role: user.role,isFirstLogin:user.isFirstLogin, },
  });

  return user;
};

const updateUser = async (userId, updates, performedBy, actor) => {
  const target = await User.findById(userId).select('role isActive').lean();
  if (!target) throw new AppError('User not found', 404);

  if (updates.role) {
    const roles = Array.isArray(updates.role)
      ? updates.role.map((r) => r.toLowerCase())
      : [updates.role.toLowerCase()];

    const roleDocs = await Role.find({ name: { $in: roles } });
    if (roleDocs.length !== roles.length)
      throw new AppError('One or more roles do not exist', 400);

    updates.role = roles;
  }
  await assertMayManage(actor, { target, roles: updates.role });
  if (isMasterAdmin(target) && (updates.isActive === false || (updates.role && !updates.role.includes(MASTER_ROLE)))
    && !(await User.exists({ _id: { $ne: userId }, role: MASTER_ROLE, isActive: { $ne: false } }))) {
    throw new AppError('This is the last Master Admin — make someone else Master Admin first', 400);
  }

  const allowedFields = ['name', 'role', 'isActive'];
  const filtered = {};
  allowedFields.forEach((f) => { if (updates[f] !== undefined) filtered[f] = updates[f]; });

  const user = await User.findByIdAndUpdate(userId, filtered, { new: true, runValidators: true });
  if (!user) throw new AppError('User not found', 404);

  await auditService.log('user', userId, 'update', performedBy, { after: filtered });
  return user;
};
/**
 * Change own password — requires current password verification.
 */
const changePassword = async (userId, currentPassword, newPassword) => {
  const user = await User.findById(userId).select('+password');
  if (!user) throw new AppError('User not found', 404);

  const isMatch = await user.comparePassword(currentPassword);
  if (!isMatch) throw new AppError('Current password is incorrect', 401);

  user.password = newPassword;
  user.passwordChangedAt = new Date();
  user.isFirstLogin = false;
  await user.save();

  await auditService.log('user', userId, 'password_change', userId, {});
  // The change ends every existing session; this token keeps the current one signed in.
  const token = signToken(user, await getPermissionsForRole(user.role));
  return { message: 'Password changed successfully', token };
};

/**
 * Admin resets another user's password — no current password required.
 */
const resetPassword = async (userId, newPassword, performedBy, actor) => {
  const user = await User.findById(userId).select('+password');
  if (!user) throw new AppError('User not found', 404);
  await assertMayManage(actor, { target: user });

  user.password = newPassword;
  user.passwordChangedAt = new Date();
  await user.save();

  await auditService.log('user', userId, 'password_reset', performedBy, {});
  return { message: 'Password reset successfully' };
};

/**
 * Forgot password — generate a reset token and email it to the user.
 * Always responds the same way (even if email not found) to prevent user enumeration.
 */
const forgotPassword = async (email) => {
  const user = await User.findOne({ email: String(email).toLowerCase().trim() });
  if (!user || !user.isActive) return;

  const plainToken = crypto.randomBytes(32).toString('hex');
  const hashedToken = crypto.createHash('sha256').update(plainToken).digest('hex');

  user.resetToken = hashedToken;
  user.resetTokenExpiry = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes
  await user.save({ validateBeforeSave: false });

  // The token goes only to the account's own inbox, never into the API response:
  // whoever holds it can set a new password. Not awaited, so response time does
  // not reveal whether the account exists.
  sendMail({
    to: user.email,
    cc: [],
    subject: 'Reset your supplier app password',
    text: `Hello ${user.name},\n\nUse this link to set a new password. It works once and expires in 15 minutes:\n\n${FRONTEND_URL.replace(/\/+$/, '')}/reset-password/${plainToken}\n\nIf you did not ask for this, ignore this email. Your password has not changed.`,
  }).then(({ sent, reason }) => {
    if (!sent) console.error('[Auth] Password reset email not sent:', reason);
  });
};

/**
 * Reset password using the token from the email link.
 */
const resetPasswordByToken = async (plainToken, newPassword) => {
  const hashedToken = crypto.createHash('sha256').update(plainToken).digest('hex');

  const user = await User.findOne({
    resetToken: hashedToken,
    resetTokenExpiry: { $gt: new Date() },
  }).select('+password');

  if (!user) throw new AppError('Reset link is invalid or has expired', 400);

  user.password = newPassword;
  user.passwordChangedAt = new Date();
  user.isFirstLogin = false;
  user.resetToken = undefined;
  user.resetTokenExpiry = undefined;
  await user.save();

  await auditService.log('user', user._id, 'password_reset', user._id, {});
  return { message: 'Password reset successfully. Please log in.' };
};

module.exports = {
  register,
  login,
  getMe,
  getUsers,
  createUser,
  updateUser,
  changePassword,
  resetPassword,
  forgotPassword,
  resetPasswordByToken,
  signToken,
};
