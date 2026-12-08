/** Expense claim categories and the most one claim may be for (₹). The Reimbursements screen reads these from GET /api/claims/policy. */
module.exports = {
  LIMITS: { Travel: 5000, Fuel: 3000, Food: 1000, 'Mobile / internet': 1000, 'Client meals': 5000, Learning: 10000, Medical: 15000 },
  // how far back an expense may be claimed
  MAX_AGE_DAYS: 90,
};
