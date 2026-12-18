/**
 * HR-060: keeps the leave ledger equal to the leave records. What the ledger should say is worked out from the same sources as
 * the balance (policy and custom quota, credit frequency, the year-end close, approved leave); any difference is posted as new lines.
 * Running it again posts nothing, so it can follow every approval, be run daily, and catch up when someone opens a ledger.
 */
const LeaveLedger = require('../models/LeaveLedger');
const LeaveRequest = require('../models/LeaveRequest');
const LeaveYearEnd = require('../models/LeaveYearEnd');
const Employee = require('../models/Employee');
const { getPolicy, baseFor, carryInto, creditsFor, creditDay } = require('./leavePolicy');

const r2 = n => Math.round(n * 100) / 100;

async function expected(emp, year, asOf) {
  const want = new Map(), add = (key, row) => want.set(key, { ...row, days: r2((want.get(key) || { days: 0 }).days + row.days) });
  for (const p of await getPolicy()) {
    if (p.active === false) continue;
    for (const c of creditsFor(p, emp, year, asOf)) add(`${p.type}|${year}|credit|${c.period}`, { type: p.type, kind: 'Credit', date: c.date, days: c.days, text: c.text });
    const base = baseFor(p, year); if (base) add(`${p.type}|${year}|opening`, { type: p.type, kind: 'Opening usage', date: `${year}-01-01`, days: -base, text: 'Used before this system started' });
  }
  const carry = await carryInto(emp._id, year); if (carry) add(`Earned leave|${year}|carry`, { type: 'Earned leave', kind: 'Carried forward', date: `${year}-01-01`, days: carry, text: `From the ${year - 1} year-end close` });
  const known = new Set((await getPolicy()).filter(p => p.active !== false && p.type !== 'Comp-off').map(p => p.type));
  for (const l of await LeaveRequest.find({ employee: emp._id, status: 'Approved', from: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } }, 'requestId type from to days').lean())
    if (known.has(l.type)) add(`${l.type}|${year}|leave|${l.requestId}`, { type: l.type, kind: 'Leave taken', date: l.from, days: -l.days, text: `${l.requestId}: ${l.from}${l.to !== l.from ? ` to ${l.to}` : ''}` });
  // comp-off: every credit earned by work, what came over from last year, leave taken (also booked for next year) and what expired
  const CO = require('./compOff'), co = (await CO.load([emp._id]))(emp._id), v = CO.yearView(co.credits, co.leaves, year, creditDay(year, asOf)), K = `Comp-off|${year}|`, C = { type: 'Comp-off' };
  for (const c of v.carried) add(`${K}carry|${c.id}`, { ...C, kind: 'Carried forward', date: `${year}-01-01`, days: c.days, text: `Earned on ${c.date}, use by ${c.expires}` });
  for (const c of v.earned) add(`${K}credit|${c.id}`, { ...C, kind: 'Credit', date: c.date, days: c.days, text: `${c.id}: worked on ${c.date}, use by ${c.expires}` });
  for (const x of v.taken) { add(`${K}leave|${x.leave.requestId}`, { ...C, kind: 'Leave taken', date: x.leave.from, days: -x.leave.days, text: `${x.leave.requestId}: ${x.leave.from}${x.leave.to !== x.leave.from ? ` to ${x.leave.to}` : ''}` }); if (x.short) add(`${K}allowance|${x.leave.requestId}`, { ...C, kind: 'Credit', date: x.leave.from, days: x.short, text: 'Yearly allowance used before comp-off was earned by work' }); }
  for (const x of v.booked) add(`${K}booked|${x.leave.requestId}`, { ...C, kind: 'Leave taken', date: `${year}-12-31`, days: -x.took.reduce((s, t) => s + t.days, 0), text: `${x.leave.requestId}: booked for ${x.leave.from}` });
  for (const c of v.expired) add(`${K}expired|${c.id}`, { ...C, kind: 'Expired', date: c.expires, days: -c.left, text: `Earned on ${c.date}, not used by ${c.expires}` });
  const ye = await LeaveYearEnd.findOne({ year, 'rows.employee': emp._id }, { 'rows.$': 1 }).lean(), y = ye && ye.rows[0];
  if (y) for (const [k, v, t] of [['carry', y.carry, `Carried into ${year + 1}`], ['encash', y.encash, `Encashed in January ${year + 1}`], ['lapse', y.lapse, 'Lapsed']]) if (v) add(`Earned leave|${year}|close|${k}`, { type: 'Earned leave', kind: 'Year-end', date: `${year}-12-31`, days: -v, text: t });
  return want;
}

/** Posts whatever is missing for one employee and year. Returns the number of new lines. */
async function sync(empId, year, asOf) {
  const emp = await Employee.findById(empId, 'employeeId leaveOverrides dateOfJoining'); if (!emp) return 0;
  const want = await expected(emp, year, asOf), have = new Map();
  for (const x of await LeaveLedger.find({ employee: emp._id, year }).sort({ seq: 1 }).lean()) { const h = have.get(x.key) || { sum: 0, seq: 0 }; have.set(x.key, { ...h, sum: r2(h.sum + x.days), seq: x.seq, last: x }); }
  const rows = [];
  for (const [key, w] of want) {
    const h = have.get(key), diff = r2(w.days - (h ? h.sum : 0)); if (!diff) continue;
    rows.push({ ...w, key, seq: h ? h.seq + 1 : 1, days: diff, text: h ? `Adjustment: ${w.text}` : w.text });
  }
  for (const [key, h] of have) if (!want.has(key) && h.sum) rows.push({ type: h.last.type, kind: h.last.kind, date: h.last.date, key, seq: h.seq + 1, days: r2(-h.sum), text: `Reversed: ${h.last.text.replace(/^(Adjustment|Reversed): /, '')}` });
  let n = 0;
  // another request may be posting the same difference right now: the unique index lets only one line through
  for (const r of rows) try { await LeaveLedger.create({ employee: emp._id, year, ...r }); n++; } catch (e) { if (e.code !== 11000) throw e; }
  return n;
}

/** After an approval or a cancellation. The ledger catches up later if this fails, so the decision itself never does. */
const follow = (empId, year) => sync(empId, +year).catch(e => { console.error('[leave ledger]', e.message); return 0; });

module.exports = { sync, follow };
