/** HRM-005: leave credits by year and by month (npm test). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { creditsFor } = require('../services/leavePolicy');
const sum = (p, e, y, d) => Math.round(creditsFor(p, e, y, d).reduce((a, c) => a + c.days, 0) * 100) / 100;

test('yearly: the whole quota from 1 January', () => assert.equal(sum({ type: 'A', days: 12 }, {}, 2027, '2027-01-01'), 12));
test('monthly: a twelfth on the 1st of each month, the exact quota by December', () => {
  const p = { type: 'A', days: 15, credit: 'Monthly' };
  assert.deepEqual(['2027-01-01', '2027-01-31', '2027-02-01', '2027-06-30', '2027-12-01'].map(d => sum(p, {}, 2027, d)), [1.25, 1.25, 2.5, 7.5, 15]);
  for (const days of [1, 7, 10, 11, 12.5]) assert.equal(sum({ ...p, days }, {}, 2027, '2027-12-31'), days);
});
test('monthly: from the joining month; nothing before it', () => {
  const p = { type: 'A', days: 12, credit: 'Monthly' }, e = { dateOfJoining: new Date('2027-09-15') };
  assert.equal(sum(p, e, 2027, '2027-12-31'), 4); assert.equal(sum(p, e, 2027, '2027-08-31'), 0); assert.equal(sum(p, e, 2026, '2026-12-31'), 0);
});
test('a custom quota replaces the policy, also when it is zero', () => {
  const p = { type: 'A', days: 12, credit: 'Monthly' }; assert.equal(sum(p, { leaveOverrides: { A: 24 } }, 2027, '2027-03-01'), 6); assert.equal(sum(p, { leaveOverrides: { A: 0 } }, 2027, '2027-12-31'), 0);
});
