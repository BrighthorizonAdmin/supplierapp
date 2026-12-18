/** HRM-005: comp-off earned by work, with expiry (npm test). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { daysFor, allocate, yearView } = require('../services/compOff');
const c = (date, days, expires) => ({ id: 'OT' + date, date, days, expires }), l = (from, days, to = from) => ({ requestId: 'LV' + from, from, to, days });

test('hours to days: 4 hours half a day, 8 hours a full day', () => assert.deepEqual([0.5, 3.5, 4, 7.5, 8, 12].map(daysFor), [0, 0, 0.5, 0.5, 1, 1]));
test('a credit works from the day after the work until its last day', () => {
  const k = [c('2027-03-07', 1, '2027-06-05')], s = d => allocate(k, [l(d, 1)]).short;
  assert.deepEqual(['2027-03-06', '2027-03-07', '2027-03-08', '2027-06-05', '2027-06-06'].map(s), [1, 1, 0, 0, 1]);
});
test('the credit that expires first is used first, and leave days do not take each other\'s credit', () => {
  const k = [c('2027-01-03', 1, '2027-04-03'), c('2027-02-07', 1, '2027-05-08')];
  assert.equal(allocate(k, [l('2027-03-01', 1)]).credits.find(x => x.left).date, '2027-02-07');
  assert.equal(allocate(k, [l('2027-05-01', 1), l('2027-03-01', 1)]).short, 0);
  assert.equal(allocate(k, [l('2027-05-01', 1), l('2027-05-03', 1)]).short, 1); // only the second credit is still valid in May
});
test('unused credit expires; half used, only the rest expires', () => {
  const k = [c('2027-01-03', 1, '2027-04-03')];
  assert.equal(yearView(k, [], 2027, '2027-04-03').remaining, 1); assert.equal(yearView(k, [], 2027, '2027-04-04').remaining, 0);
  const v = yearView(k, [l('2027-02-01', 0.5)], 2027, '2027-12-31'); assert.equal(v.used, 0.5); assert.equal(v.expired[0].left, 0.5); assert.equal(v.remaining, 0);
});
test('credit earned in December can be used in January, and is counted once', () => {
  const k = [c('2026-12-06', 1, '2027-03-06')], j = [l('2027-01-11', 1)];
  assert.equal(yearView(k, [], 2026, '2026-12-31').remaining, 1); assert.equal(yearView(k, [], 2027, '2027-01-01').remaining, 1);
  assert.equal(yearView(k, j, 2026, '2026-12-12').remaining, 0); // already booked for January
  const v = yearView(k, j, 2027, '2027-01-31'); assert.equal(v.carried[0].days, 1); assert.equal(v.used, 1); assert.equal(v.remaining, 0);
});
test('every year view adds up: carried + earned − taken − booked − expired = remaining', () => {
  const k = [c('2026-11-01', 1, '2027-01-30'), c('2026-12-06', 0.5, '2027-03-06'), c('2027-02-07', 1, '2027-05-08'), c('2027-11-07', 1, '2028-02-05')], lv = [l('2026-11-16', 0.5), l('2027-01-11', 1), l('2028-01-10', 0.5)], sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  for (const [y, d] of [[2026, '2026-12-31'], [2027, '2027-01-01'], [2027, '2027-06-01'], [2027, '2027-12-31'], [2028, '2028-01-31'], [2028, '2028-12-31']]) {
    const v = yearView(k, lv, y, d); assert.equal(sum(v.carried, x => x.days) + sum(v.earned, x => x.days) - sum(v.taken, x => x.leave.days - x.short) - sum(v.booked, x => sum(x.took, t => t.days)) - sum(v.expired, x => x.left), v.remaining, `${y} at ${d}`);
  }
});
