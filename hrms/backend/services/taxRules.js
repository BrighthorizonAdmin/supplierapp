/**
 * HR-084: income-tax rules as data, their validation, and the calculation.
 *
 * The DRAFT rule sets below were compiled on 16 Dec 2026 from public sources (Finance Act 2025 / Income Tax Department help
 * pages for FY 2025-26; Budget 2026 reports, the Income-tax Act 2025 and Income-tax Rules 2026 reports for FY 2026-27).
 * They are NOT company-approved: a year's rules are used for a tax figure only after Admin records that the company's
 * CA / payroll consultant confirmed them (status "Verified"). Payroll does not use them at all (TDS stays HR-entered; HR-085).
 */
const slab = (pairs) => pairs.map(([upTo, ratePct]) => ({ upTo, ratePct })); // upTo null = no upper limit
const SURCHARGE_OLD = [{ above: 5000000, ratePct: 10 }, { above: 10000000, ratePct: 15 }, { above: 20000000, ratePct: 25 }, { above: 50000000, ratePct: 37 }];
const SURCHARGE_NEW = [{ above: 5000000, ratePct: 10 }, { above: 10000000, ratePct: 15 }, { above: 20000000, ratePct: 25 }];
// declaration sections (keys match the existing Income tax screen); regimes: where the deduction is allowed
const SECTIONS = [
  { key: 's80c', label: '80C · PF, PPF, ELSS, life insurance, tuition fees, home-loan principal', cap: 150000, regimes: ['old'], proof: true },
  { key: 's80d', label: '80D self · health insurance for self, spouse, children', cap: 25000, capSenior: 50000, regimes: ['old'], proof: true },
  { key: 's80dParents', label: '80D parents · health insurance for parents', cap: 25000, capSenior: 50000, seniorFlag: 'parentsSenior', regimes: ['old'], proof: true },
  { key: 'rent', label: 'Rent paid in the year (HRA exemption)', cap: null, regimes: ['old'], proof: true },
  { key: 'homeLoan', label: '24(b) · interest on a self-occupied home loan', cap: 200000, regimes: ['old'], proof: true },
  { key: 'nps', label: '80CCD(1B) · own NPS contribution', cap: 50000, regimes: ['old'], proof: true },
  // company decision 16 Dec 2026 (provisional): employer NPS only if the company provides it (rules.employerNps); HR enters the amount
  { key: 's80ccd2', label: '80CCD(2) · employer contribution to NPS (entered by HR)', capPctOfBasic: { old: 10, new: 14 }, regimes: ['old', 'new'], proof: false, hrEntered: true, needs: 'employerNps' },
];
const RULES_SCHEMA = 2; // 2: employer NPS, previous employer, rented-home city for HRA, landlord PAN, proof-verified final figure
const base = (fy, act, metroCities, notes) => ({
  fy, act, cessPct: 4, roundIncomeTo10: true, roundTaxTo10: true, professionalTaxDeductible: { old: true, new: false },
  new: { standardDeduction: 75000, slabs: slab([[400000, 0], [800000, 5], [1200000, 10], [1600000, 15], [2000000, 20], [2400000, 25], [null, 30]]), rebate: { incomeUpTo: 1200000, max: 60000, marginalRelief: true }, surcharge: SURCHARGE_NEW },
  old: { standardDeduction: 50000, slabs: { below60: slab([[250000, 0], [500000, 5], [1000000, 20], [null, 30]]), from60: slab([[300000, 0], [500000, 5], [1000000, 20], [null, 30]]), from80: slab([[500000, 0], [1000000, 20], [null, 30]]) }, rebate: { incomeUpTo: 500000, max: 12500, marginalRelief: false }, surcharge: SURCHARGE_OLD },
  hra: { metroCities, metroPct: 50, otherPct: 40, rentLessPctOfBasic: 10, landlordPanAbove: 100000 },
  sections: SECTIONS, defaultRegime: 'new', notes, schema: RULES_SCHEMA,
  employerNps: false, // set true only if the company contributes to NPS for employees
  previousEmployer: { enabled: true, proof: true }, // mid-year joiners declare salary / TDS / PT from the earlier employer (Form 12B)
});
const DRAFTS = {
  '2025-26': base('2025-26', '1961', ['Delhi', 'New Delhi', 'Mumbai', 'Kolkata', 'Chennai'], 'Income-tax Act 1961: new regime s.115BAC (Finance Act 2025), rebate s.87A, HRA s.10(13A) / rule 2A, declarations on Form 12BB, salary certificate Form 16.'),
  '2026-27': base('2026-27', '2025', ['Delhi', 'New Delhi', 'Mumbai', 'Kolkata', 'Chennai', 'Hyderabad', 'Bengaluru', 'Pune', 'Ahmedabad'], 'Income-tax Act 2025 (in force 1 April 2026; section numbers changed). Rates reported unchanged by Budget 2026. Reported: HRA 50% cities extended to Hyderabad, Bengaluru, Pune, Ahmedabad (Income-tax Rules 2026); declarations on Form 124 (replaces 12BB, asks landlord details); salary certificate Form 130 (replaces Form 16).'),
};
const DRAFT_SOURCE = 'Compiled on 16 Dec 2026 from public sources (Income Tax Department help pages and CBDT press release; Finance Act 2025; Budget 2026 and Income-tax Rules 2026 reports). Not company-approved; a CA must confirm every figure.';

/* ───────── validation of an edited rule set ───────── */
const isNum = (v, min = 0, max = 1e10) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
function checkSlabs(list, where, errs) {
  if (!Array.isArray(list) || !list.length || list.length > 12) return errs.push([where, 'Slabs: 1 to 12 rows']);
  let prev = -1;
  list.forEach((s, i) => {
    const last = i === list.length - 1;
    if (!s || !isNum(s.ratePct, 0, 100)) errs.push([where, `Row ${i + 1}: rate must be 0 to 100%`]);
    if (last) { if (s.upTo !== null) errs.push([where, 'The last row must have no upper limit']); }
    else if (!isNum(s.upTo, 1) || s.upTo <= prev) errs.push([where, `Row ${i + 1}: limits must go up`]);
    else prev = s.upTo;
  });
}
function checkRules(r) {
  const errs = [];
  if (!r || typeof r !== 'object') return [['rules', 'Send the rules']];
  if (!isNum(r.cessPct, 0, 20)) errs.push(['cessPct', 'Cess: 0 to 20%']);
  for (const k of ['new', 'old']) {
    const g = r[k] || {};
    if (!isNum(g.standardDeduction, 0, 1e6)) errs.push([`${k}.standardDeduction`, 'Standard deduction in rupees']);
    if (k === 'new') checkSlabs(g.slabs, 'new.slabs', errs);
    else for (const band of ['below60', 'from60', 'from80']) checkSlabs((g.slabs || {})[band], `old.slabs.${band}`, errs);
    const rb = g.rebate || {};
    if (!isNum(rb.incomeUpTo, 0, 1e8) || !isNum(rb.max, 0, 1e7) || typeof rb.marginalRelief !== 'boolean') errs.push([`${k}.rebate`, 'Rebate: income limit, maximum and marginal relief (true/false)']);
    if (!Array.isArray(g.surcharge) || g.surcharge.some((s, i, a) => !isNum(s.above, 1) || !isNum(s.ratePct, 0, 100) || (i && s.above <= a[i - 1].above))) errs.push([`${k}.surcharge`, 'Surcharge rows: rising income limits with a rate each']);
  }
  const h = r.hra || {};
  if (!Array.isArray(h.metroCities) || h.metroCities.some(c => typeof c !== 'string' || !c.trim())) errs.push(['hra.metroCities', 'List the cities as text']);
  if (!isNum(h.metroPct, 0, 100) || !isNum(h.otherPct, 0, 100) || !isNum(h.rentLessPctOfBasic, 0, 100)) errs.push(['hra', 'HRA percentages: 0 to 100']);
  if (!Array.isArray(r.sections) || !r.sections.length) errs.push(['sections', 'At least one declaration section']);
  else r.sections.forEach((s, i) => {
    if (!s || !/^[A-Za-z][A-Za-z0-9]{1,30}$/.test(s.key || '')) errs.push(['sections', `Section ${i + 1}: key of letters and digits`]);
    if (s && s.cap !== null && s.cap !== undefined && !isNum(s.cap, 0, 1e8)) errs.push(['sections', `${s.key}: limit in rupees or empty`]);
    if (s && (!Array.isArray(s.regimes) || !s.regimes.length || s.regimes.some(g => !['old', 'new'].includes(g)))) errs.push(['sections', `${s.key}: regimes must be old and/or new`]);
  });
  if (!['old', 'new'].includes(r.defaultRegime)) errs.push(['defaultRegime', 'old or new']);
  if (r.employerNps !== undefined && typeof r.employerNps !== 'boolean') errs.push(['employerNps', 'true or false']);
  if (h.landlordPanAbove !== undefined && h.landlordPanAbove !== null && !isNum(h.landlordPanAbove, 0, 1e8)) errs.push(['hra.landlordPanAbove', 'Rent above which the landlord PAN is required, in rupees']);
  (r.sections || []).forEach(s => { if (s && s.capPctOfBasic && !['old', 'new'].every(g => s.capPctOfBasic[g] === undefined || isNum(s.capPctOfBasic[g], 0, 100))) errs.push(['sections', `${s.key}: limit as % of basic must be 0 to 100`]); });
  return errs;
}

/* ───────── calculation ───────── */
const round10 = n => Math.round(n / 10) * 10;
function slabTax(income, slabs) { let tax = 0, low = 0; for (const s of slabs) { const up = s.upTo === null ? Infinity : s.upTo; if (income > low) tax += (Math.min(income, up) - low) * s.ratePct / 100; low = up; } return tax; }
const ageOn = (dob, date) => { if (!dob) return null; const a = new Date(dob + 'T00:00:00Z'), b = new Date(date + 'T00:00:00Z'); let y = b.getUTCFullYear() - a.getUTCFullYear(); if (b.getUTCMonth() < a.getUTCMonth() || (b.getUTCMonth() === a.getUTCMonth() && b.getUTCDate() < a.getUTCDate())) y--; return y; };
const capOf = (sec, decl, age) => { const senior = sec.seniorFlag ? !!decl[sec.seniorFlag] : age !== null && age >= 60; return sec.capSenior && senior ? sec.capSenior : sec.cap; };

/**
 * Tax for one regime. pay: yearly { gross, basic, hra, pt, city }, person: { dob }, decl: declarations.
 * Returns the breakdown so HR and the CA can check every step.
 */
const isMetro = (rules, city) => rules.hra.metroCities.some(c => c.toLowerCase() === String(city || '').trim().toLowerCase());
const sectionOn = (rules, s) => !s.needs || !!rules[s.needs];
function taxFor(rules, regime, pay, person = {}, decl = {}) {
  const g = rules[regime], fyEnd = `${+rules.fy.slice(0, 4) + 1}-03-31`, age = ageOn(person.dob, fyEnd), lines = [];
  // previous employer in the same year (mid-year joiner): their salary is income; their professional tax counts in the old regime
  const prev = rules.previousEmployer && rules.previousEmployer.enabled ? { salary: Math.max(0, +decl.prevSalary || 0), tds: Math.max(0, +decl.prevTds || 0), pt: Math.max(0, +decl.prevPt || 0) } : { salary: 0, tds: 0, pt: 0 };
  const grossAll = (pay.gross || 0) + prev.salary;
  if (prev.salary) lines.push(['Salary from the previous employer (income)', prev.salary]);
  let ded = g.standardDeduction; lines.push(['Standard deduction', g.standardDeduction]);
  const ptAll = (pay.pt || 0) + prev.pt;
  if (rules.professionalTaxDeductible && rules.professionalTaxDeductible[regime] && ptAll) { ded += ptAll; lines.push(['Professional tax', ptAll]); }
  let hraExempt = 0;
  for (const s of rules.sections) {
    if (!s.regimes.includes(regime) || !sectionOn(rules, s)) continue;
    const v = Math.max(0, +decl[s.key] || 0); if (!v) continue;
    if (s.capPctOfBasic) { const c = Math.round((pay.basic || 0) * (s.capPctOfBasic[regime] || 0) / 100), used = Math.min(v, c); ded += used; lines.push([s.label.split(' · ')[0] + (used < v ? ` (limit ${s.capPctOfBasic[regime]}% of basic)` : ''), used]); continue; }
    if (s.key === 'rent') {
      // company decision 16 Dec 2026 (provisional): metro is decided by where the employee rents (the city they declare)
      const metro = decl.rentCity ? isMetro(rules, decl.rentCity) : decl.metro !== undefined ? !!decl.metro : false;
      hraExempt = Math.max(0, Math.min(pay.hra || 0, v - (pay.basic || 0) * rules.hra.rentLessPctOfBasic / 100, (pay.basic || 0) * (metro ? rules.hra.metroPct : rules.hra.otherPct) / 100));
      if (hraExempt) { ded += hraExempt; lines.push([`HRA exemption (${metro ? 'metro' : 'non-metro'})`, Math.round(hraExempt)]); }
      continue;
    }
    const c = capOf(s, decl, age), used = c === null || c === undefined ? v : Math.min(v, c);
    ded += used; lines.push([s.label.split(' · ')[0] + (used < v ? ` (limit ₹${c.toLocaleString('en-IN')})` : ''), used]);
  }
  let taxable = Math.max(0, grossAll - ded); if (rules.roundIncomeTo10) taxable = round10(taxable);
  const slabs = regime === 'new' ? g.slabs : age !== null && age >= 80 ? g.slabs.from80 : age !== null && age >= 60 ? g.slabs.from60 : g.slabs.below60;
  let tax = slabTax(taxable, slabs);
  if (taxable <= g.rebate.incomeUpTo) tax = Math.max(0, tax - Math.min(tax, g.rebate.max));
  else if (g.rebate.marginalRelief) tax = Math.min(tax, taxable - g.rebate.incomeUpTo);
  // surcharge with marginal relief: the extra tax above a threshold is at most the income above it
  let sur = 0; const band = [...g.surcharge].reverse().find(b => taxable > b.above);
  if (band) {
    sur = tax * band.ratePct / 100;
    const prev = [...g.surcharge].reverse().find(b => b.above < band.above), atT = slabTax(band.above, slabs), atTSur = prev ? atT * prev.ratePct / 100 : 0;
    const maxTotal = atT + atTSur + (taxable - band.above); if (tax + sur > maxTotal) sur = Math.max(0, maxTotal - tax);
  }
  let total = (tax + sur) * (1 + rules.cessPct / 100); total = rules.roundTaxTo10 ? round10(total) : Math.round(total);
  return { regime, age, deductions: Math.round(ded), taxable, slabTax: Math.round(tax), surcharge: Math.round(sur), cess: Math.round((tax + sur) * rules.cessPct / 100), tax: total, monthly: Math.round(total / 12),
    previousEmployerTds: prev.tds, taxAfterPreviousTds: Math.max(0, total - prev.tds), lines };
}

/**
 * Company decision 16 Dec 2026 (provisional): the FINAL figure counts a proof-backed amount only once HR has verified its proof
 * (unverified or rejected proofs drop out). Sections without a proof (e.g. employer NPS, entered by HR) count as they are.
 * The previous employer's salary always counts as income; their TDS counts only with a verified proof.
 */
function provenOnly(rules, decl = {}, proofs = {}) {
  const ok = k => proofs[k] && proofs[k].status === 'Verified', out = { ...decl };
  for (const s of rules.sections) if (s.proof !== false && +out[s.key] > 0 && !ok(s.key)) delete out[s.key];
  if (rules.previousEmployer && rules.previousEmployer.proof && !ok('prevEmployer')) delete out.prevTds;
  return out;
}

module.exports = { DRAFTS, DRAFT_SOURCE, checkRules, taxFor, ageOn, SECTIONS, RULES_SCHEMA, provenOnly, isMetro, sectionOn };
