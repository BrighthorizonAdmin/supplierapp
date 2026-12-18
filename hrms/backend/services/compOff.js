/**
 * HRM-005: comp-off is earned, not given. Approved work on a weekly off or a holiday earns it and is never paid as overtime:
 * 4 hours or more = half a day, 8 or more = one day. Each credit can be used from the day after the work until it expires
 * (Settings › Leave policy, 90 days unless changed); the credit that expires first is used first.
 */
const Overtime = require('../models/Overtime');
const LeaveRequest = require('../models/LeaveRequest');
const SC = require('./schedule');
const { getPolicy } = require('./leavePolicy');

const TYPE = 'Comp-off', MIN_HOURS = 4, FULL_HOURS = 8, MAX_HOURS = 12, EXPIRY_DAYS = 90;
const daysFor = hours => (hours >= FULL_HOURS ? 1 : hours >= MIN_HOURS ? 0.5 : 0);
const isOffDay = async (emp, date) => !(await SC.workingDates(emp, date, date)).length;
const expiryDays = async () => { const p = (await getPolicy()).find(x => x.type === TYPE); return (p && p.expires) || EXPIRY_DAYS; };

/** Gives each leave its days from the credits valid for it, earliest expiry first. Returns { credits: [{…, left}], short: days no credit covers, byLeave } */
function allocate(credits, leaves) {
  const cs = credits.map(c => ({ ...c, left: c.days })).sort((a, b) => a.expires.localeCompare(b.expires) || a.date.localeCompare(b.date)), byLeave = [];
  let short = 0;
  for (const l of [...leaves].sort((a, b) => a.from.localeCompare(b.from))) {
    let need = l.days; const took = [];
    for (const c of cs) { if (!need) break; if (!c.left || c.date >= l.from || c.expires < l.to) continue; const n = Math.min(c.left, need); c.left -= n; need -= n; took.push({ date: c.date, days: n }); }
    short += need; byLeave.push({ leave: l, took, short: need });
  }
  return { credits: cs, short, byLeave };
}

/**
 * One calendar year of comp-off up to `asOf`: carried in, earned, taken, expired, and what is left to use.
 * A booking for next year already uses today's credits, so it is counted here too.
 */
function yearView(credits, leaves, year, asOf) {
  const start = `${year}-01-01`, end = `${year}-12-31`, day = asOf < end ? asOf : end, known = credits.filter(c => c.date <= day), a = allocate(known, leaves);
  const before = c => a.byLeave.filter(x => x.leave.from < start).flatMap(x => x.took).filter(t => t.date === c.date).reduce((s, t) => s + t.days, 0);
  const carried = known.filter(c => c.date < start && c.expires >= start).map(c => ({ ...c, days: c.days - before(c) })).filter(c => c.days > 0);
  const earned = known.filter(c => c.date >= start), taken = a.byLeave.filter(x => x.leave.from >= start && x.leave.from <= end), booked = a.byLeave.filter(x => x.leave.from > end && x.took.length);
  const expired = a.credits.filter(c => c.left > 0 && c.expires >= start && c.expires < day), open = a.credits.filter(c => c.left > 0 && c.expires >= day);
  return { carried, earned, taken, booked, expired, open, remaining: open.reduce((s, c) => s + c.left, 0), used: taken.reduce((s, x) => s + x.leave.days, 0) };
}

/** Credits and leave of some employees. `statuses`: which requests count. */
async function load(ids, statuses = ['Approved'], exceptId) {
  const [ots, leaves] = await Promise.all([Overtime.find({ employee: { $in: ids }, status: 'Approved', compDays: { $gt: 0 } }, 'employee date compDays compExpires otId').lean(),
    LeaveRequest.find({ employee: { $in: ids }, type: TYPE, status: { $in: statuses }, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }, 'employee requestId from to days').lean()]);
  const of = (rows, id) => rows.filter(r => String(r.employee) === String(id));
  return id => ({ credits: of(ots, id).map(o => ({ id: o.otId, date: o.date, days: o.compDays, expires: o.compExpires })), leaves: of(leaves, id) });
}

/** Comp-off in the shape of the other balances. */
async function balance(empId, year, asOf) {
  const { credits, leaves } = (await load([empId]))(empId), v = yearView(credits, leaves, year, asOf);
  return { type: TYPE, total: v.used + v.remaining, used: v.used, remaining: v.remaining, quota: null, credit: 'Earned', expiring: v.open.map(c => ({ days: c.left, by: c.expires })) };
}

/** Days still free for a request on these dates, counting requests that are waiting and bookings already made. */
async function freeFor(empId, from, to, exceptId) {
  const { credits, leaves } = (await load([empId], ['Pending', 'Manager approved', 'Approved'], exceptId))(empId), now = allocate(credits, leaves).short;
  let free = 0;
  for (let d = 0.5; d <= 31; d += 0.5) { if (allocate(credits, [...leaves, { from, to, days: d }]).short > now) break; free = d; }
  return free;
}

module.exports = { TYPE, MIN_HOURS, FULL_HOURS, MAX_HOURS, EXPIRY_DAYS, daysFor, isOffDay, expiryDays, allocate, yearView, load, balance, freeFor };
