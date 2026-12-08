/** Leave entitlement per policy year (Jan–Dec), the same values the page shows. `base` is leave already used before the system started, so it counts in START_YEAR only. */
module.exports = {
  START_YEAR: 2026,
  POLICY: [
    { t: 'Casual leave', days: 12, base: 5 },
    { t: 'Sick leave', days: 7, base: 3 },
    { t: 'Earned leave', days: 15, base: 5.5 },
    { t: 'Comp-off', days: 1, base: 0 },
    // one of the optional holidays in the employee's state list, a single day each (checked in applyLeave)
    { t: 'Optional holiday', days: 2, base: 0 },
  ],
  // Types that have no balance limit
  UNLIMITED: ['Loss of pay', 'Maternity leave', 'Paternity leave'],
};
