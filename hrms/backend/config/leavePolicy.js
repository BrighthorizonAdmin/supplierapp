/** Leave entitlement per policy year (Jan–Dec), the same values the page shows. Nobody starts with leave already used: only leave recorded here counts (decision of 12 Dec 2026). */
module.exports = {
  START_YEAR: 2026,
  POLICY: [
    { t: 'Casual leave', days: 12, base: 0 },
    { t: 'Sick leave', days: 7, base: 0 },
    { t: 'Earned leave', days: 15, base: 0 },
    { t: 'Comp-off', days: 0, base: 0 }, // earned by approved work on a weekly off or holiday (services/compOff.js)
    // one of the optional holidays in the employee's state list, a single day each (checked in applyLeave)
    { t: 'Optional holiday', days: 2, base: 0 },
  ],
  // Types that have no balance limit
  UNLIMITED: ['Loss of pay', 'Maternity leave', 'Paternity leave'],
};
