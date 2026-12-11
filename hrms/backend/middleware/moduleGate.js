/**
 * Refuses a module's routes (403) for a role whose access Admin switched off under Users & access.
 * Only narrows: it can never give a role more than the routes already allow. Admin is never switched off.
 * `except` lists path prefixes that stay open (e.g. own payslips when Payroll is off for a role).
 */
const SecuritySettings = require('../models/SecuritySettings');

let cache = { at: 0, off: [] };
async function offList() {
  if (Date.now() - cache.at < 5000) return cache.off;
  const s = await SecuritySettings.findById('security', 'moduleOff').lean();
  cache = { at: Date.now(), off: (s && s.moduleOff) || [] };
  return cache.off;
}
const clearCache = () => { cache = { at: 0, off: [] }; };

const moduleGate = (key, label, { except = [] } = {}) => async (req, res, next) => {
  try {
    if (!req.role) return res.status(403).json({ success: false, message: 'You do not have permission to access this resource.' });
    if (req.role === 'ADMIN' || except.some(p => req.path.startsWith(p))) return next();
    if ((await offList()).includes(`${key}:${req.role}`)) return res.status(403).json({ success: false, message: `${label} is switched off for your role. Ask your Admin.` });
    return next();
  } catch (e) { return next(e); }
};

module.exports = { moduleGate, offList, clearCache };
