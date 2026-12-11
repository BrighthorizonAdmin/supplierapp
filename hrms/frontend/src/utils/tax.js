// Income tax estimate for salaried employees (old and new regime), used by the Income tax screen.
// Slabs as of Budget 2025 (FY 2025-26 onwards). Surcharge (income above ₹50 L) is not included.
// The server's figure (once /api/tax exists) is the one used for TDS; this is the estimate people see while declaring.
import { TODAY } from '../data/constants.js';

export const FY = (() => { const y = +TODAY.slice(0, 4), m = +TODAY.slice(5, 7); const s = m >= 4 ? y : y - 1; return { start: s, label: `${s}-${String(s + 1).slice(2)}`, from: `${s}-04-01`, to: `${s + 1}-03-31` }; })();

// declaration sections and their yearly caps
export const SECTIONS = [
  { key: 's80c', label: '80C · PF, PPF, ELSS, life insurance, tuition fees', cap: 150000 },
  { key: 's80d', label: '80D · health insurance (self, family, parents)', cap: 75000 },
  { key: 'rent', label: 'Rent paid in the year (for HRA)', cap: null },
  { key: 'homeLoan', label: '24(b) · home loan interest', cap: 200000 },
  { key: 'nps', label: '80CCD(1B) · NPS, own contribution', cap: 50000 },
];

const STD = { old: 50000, new: 75000 };
const SLABS = {
  old: [[250000, 0], [500000, 0.05], [1000000, 0.2], [Infinity, 0.3]],
  new: [[400000, 0], [800000, 0.05], [1200000, 0.1], [1600000, 0.15], [2000000, 0.2], [2400000, 0.25], [Infinity, 0.3]],
};
const slabTax = (income, slabs) => { let tax = 0, low = 0; for (const [up, rate] of slabs) { if (income > low) tax += (Math.min(income, up) - low) * rate; low = up; } return tax; };
const cap = (v, c) => Math.max(0, Math.min(+v || 0, c ?? Infinity));

// HRA exemption: the least of HRA received, rent − 10% of basic, and 50% (metro) / 40% of basic
export const hraExempt = ({ hra, basic, rent, metro }) => Math.max(0, Math.min(hra, rent - basic * 0.1, basic * (metro ? 0.5 : 0.4)));

// gross, basic, hra: yearly ₹; pt: yearly professional tax; d: declarations by SECTIONS key
export function taxFor(regime, { gross, basic, hra, pt = 2400, metro = false }, d = {}) {
  let ded = STD[regime];
  if (regime === 'old') {
    ded += pt + cap(d.s80c, 150000) + cap(d.s80d, 75000) + cap(d.homeLoan, 200000) + cap(d.nps, 50000) + hraExempt({ hra, basic, rent: +d.rent || 0, metro });
  }
  const taxable = Math.max(0, Math.round(gross - ded));
  let tax = slabTax(taxable, SLABS[regime]);
  // rebate u/s 87A, with marginal relief just above the new-regime limit
  if (regime === 'new') { if (taxable <= 1200000) tax = 0; else tax = Math.min(tax, taxable - 1200000); }
  else if (taxable <= 500000) tax = 0;
  const total = Math.round(tax * 1.04); // + 4% health and education cess
  return { regime, deductions: Math.round(ded), taxable, tax: total, monthly: Math.round(total / 12) };
}

export const better = (a, b) => (a.tax <= b.tax ? a : b);
