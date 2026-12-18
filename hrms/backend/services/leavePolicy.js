/** The leave policy from MongoDB (created from config/leavePolicy.js the first time), and carry-forward from the last year-end close. */
const LeaveSettings = require('../models/LeaveSettings');
const LeaveYearEnd = require('../models/LeaveYearEnd');
const { POLICY } = require('../config/leavePolicy');

const DOC_AFTER = { 'Sick leave': 2 };
const CARRY = { 'Earned leave': 30 };
let cache = { at: 0, p: null };
async function getPolicy() {
  if (cache.p && Date.now() - cache.at < 5000) return cache.p;
  let s = await LeaveSettings.findById('leave').lean();
  if (!s) {
    try { await LeaveSettings.create({ _id: 'leave', policy: POLICY.map(p => ({ type: p.t, days: p.days, base: p.base, carry: CARRY[p.t] || 0, docAfter: DOC_AFTER[p.t] || 0 })) }); } catch (e) { if (e.code !== 11000) throw e; }
    s = await LeaveSettings.findById('leave').lean();
  }
  // HR-065: rows saved before credit / half day / in use existed read as their defaults, so every caller (and GET /leaves/policy) sees them
  const policy = s.policy.map(p => ({ base: 0, carry: 0, docAfter: 0, credit: 'Yearly', halfDay: true, custom: false, active: true, ...p }));
  cache = { at: Date.now(), p: policy };
  return policy;
}
const clearPolicyCache = () => { cache = { at: 0, p: null }; };
/** Earned leave carried into `year` by the previous year's close. */
async function carryInto(empId, year) {
  const ye = await LeaveYearEnd.findOne({ year: year - 1, 'rows.employee': empId }, { 'rows.$': 1 }).lean();
  return ye && ye.rows[0] ? ye.rows[0].carry || 0 : 0;
}
/** Days used before the system started: none. The sample numbers saved with older policies are ignored (decision of 12 Dec 2026). */
const baseFor = () => 0;

const r2 = n => Math.round(n * 100) / 100;
/** The day a year's credits are counted up to: today; the whole of a past year; the first credit of a year that has not started. */
function creditDay(year, asOf) {
  if (asOf) return asOf;
  const t = new Date().toLocaleDateString('en-CA'), y = +t.slice(0, 4);
  return +year < y ? `${year}-12-31` : +year > y ? `${year}-01-01` : t;
}
/**
 * HRM-005: the credits of one leave type in a year, up to a day. Yearly: the whole quota on 1 January (as before).
 * Monthly: one twelfth on the 1st of each month, from the month of joining. A custom quota replaces the policy's days.
 */
function creditsFor(p, emp, year, asOf) {
  if (p.type === 'Comp-off') return []; // earned by work, see services/compOff.js
  const ov = emp.leaveOverrides || {}, o = ov.get ? ov.get(p.type) : ov[p.type], quota = o != null ? o : p.days;
  if (p.credit !== 'Monthly') return quota ? [{ period: String(year), date: `${year}-01-01`, days: quota, text: `${year} quota` }] : [];
  const day = creditDay(year, asOf), doj = emp.dateOfJoining ? new Date(emp.dateOfJoining).toISOString().slice(0, 7) : '', out = [];
  let n = 0;
  for (let m = 1; m <= 12; m++) {
    const ym = `${year}-${String(m).padStart(2, '0')}`;
    if (ym < doj || ym + '-01' > day) continue;
    n++; const days = r2(r2(quota * n / 12) - r2(quota * (n - 1) / 12)); // the rounding never adds up to more or less than the quota
    if (days) out.push({ period: ym, date: ym + '-01', days, text: `Monthly credit (${quota} days a year)` });
  }
  return out;
}
/**
 * HR-065 (decided 15 Dec 2026): what happens to a type's balance at the year-end close, shown read-only. Fixed rules, not settings:
 * Earned leave carries forward up to its cap, up to 10 more days are encashed, the rest lapses; every other type lapses
 * (types HR adds included); comp-off is not part of the close, it expires a set number of days after the day worked.
 */
const yearEndText = p => p.type === 'Earned leave' ? `Carried forward up to ${p.carry || 0} days, up to 10 more encashed, the rest lapses`
  : p.type === 'Comp-off' ? `Not closed at year-end: expires ${p.expires || 90} days after the day worked` : 'Lapses';
module.exports = { creditDay, creditsFor, baseFor, getPolicy, clearPolicyCache, carryInto, yearEndText };
