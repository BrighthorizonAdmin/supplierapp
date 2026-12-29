/**
 * HR-084 income tax: regime choice, investment declarations, proofs, HR review, declaration window and the tax rules per year.
 *
 *   everyone    own regime / declarations / proofs (GET, PUT /mine; proofs while the window allows)
 *   HR, Admin   everyone's declarations and proofs, verify / reject proofs (never their own), open / lock the window
 *   Admin       edit a year's tax rules (kept as versions) and record that the company's CA confirmed them
 *
 * A tax figure is worked out only with a year's rules once they are "Verified". Draft rules can be previewed by HR / Admin
 * (clearly labelled) so the CA can check them. Payroll is not touched: TDS stays what HR enters (monthly TDS is HR-085).
 */
const TaxYear = require('../models/TaxYear');
const TaxDeclaration = require('../models/TaxDeclaration');
const Employee = require('../models/Employee');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const R = require('../services/taxRules');
const P = require('../services/payrollCalc');
const { isHR, selfEmployee } = require('../services/employeeAccess');
const { saveUpload, sendStored } = require('../services/fileStore');
const PayrollRun = require('../models/PayrollRun');
const PayrollEntry = require('../models/PayrollEntry');
const TP = require('../services/tdsProjection');
const { form16Pdf } = require('../services/form16Pdf');
const { decrypt } = require('../utils/fieldCrypto');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const FY_RX = /^\d{4}-\d{2}$/;
const fyOf = d => { const y = +d.slice(0, 4), s = +d.slice(5, 7) >= 4 ? y : y - 1; return `${s}-${String(s + 1).slice(2)}`; };
const currentFy = () => fyOf(T.today());
const fyBounds = fy => ({ from: `${fy.slice(0, 4)}-04-01`, to: `${+fy.slice(0, 4) + 1}-03-31` });
const PAN_RX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/** The year's record; the draft rule sets are created on first use (as Draft, never verified here). */
async function yearOf(fy) {
  let y = await TaxYear.findOne({ fy });
  if (!y && R.DRAFTS[fy]) {
    try { y = await TaxYear.create({ fy, act: R.DRAFTS[fy].act, rules: R.DRAFTS[fy], status: 'Draft', source: R.DRAFT_SOURCE, history: [{ version: 1, rules: R.DRAFTS[fy], status: 'Draft', note: 'Draft from public sources', by: 'System', at: new Date() }] }); }
    catch (e) { if (e.code !== 11000) throw e; y = await TaxYear.findOne({ fy }); }
  }
  // a draft nobody has edited yet (only the System version) moves to the current draft shape; edited or confirmed rules never change here
  if (y && R.DRAFTS[fy] && y.status === 'Draft' && (y.rules.schema || 1) < R.RULES_SCHEMA && (y.history || []).every(h => h.by === 'System')) {
    const version = y.version + 1;
    await TaxYear.updateOne({ _id: y._id, version: y.version }, { $set: { rules: R.DRAFTS[fy], version, source: R.DRAFT_SOURCE }, $push: { history: { version, rules: R.DRAFTS[fy], status: 'Draft', note: 'Draft updated with the provisional company decisions of 16 Dec 2026 (not CA approval)', by: 'System', at: new Date() } } });
    y = await TaxYear.findById(y._id);
  }
  return y;
}
// company decision 16 Dec 2026 (provisional): declarations e.g. April–May and proofs e.g. January–February, both set by HR
const winOut = y => { const w = (y && y.window) || {}; return { open: declOpen(y), switchedOn: !!w.open, opensOn: w.opensOn || '', closesOn: w.closesOn || '', proofOpensOn: w.proofOpensOn || '', proofClosesOn: w.proofClosesOn || '', proofsOpen: proofsOpen(y) }; };
const within = (from, to) => (!from || from <= T.today()) && (!to || to >= T.today());
function declOpen(y) { const w = y && y.window; return !!(w && w.open && within(w.opensOn, w.closesOn)); }
/** Proofs: during the proof window when HR set one, otherwise while declarations are open. */
function proofsOpen(y) { const w = y && y.window; if (!w) return false; if (w.proofOpensOn || w.proofClosesOn) return !!(w.proofOpensOn && w.proofClosesOn) && within(w.proofOpensOn, w.proofClosesOn); return declOpen(y); }
const rulesOut = y => ({ fy: y.fy, act: y.act, status: y.status, version: y.version, verified: y.status === 'Verified' ? { confirmedBy: y.verified.confirmedBy, by: y.verified.by, at: y.verified.at, note: y.verified.note } : null,
  sections: (y.rules.sections || []).filter(s => R.sectionOn(y.rules, s)).map(s => ({ key: s.key, label: s.label, cap: s.cap ?? null, capSenior: s.capSenior || null, capPctOfBasic: s.capPctOfBasic || null, regimes: s.regimes, proof: s.proof !== false, hrEntered: !!s.hrEntered })),
  defaultRegime: y.rules.defaultRegime, employerNps: !!y.rules.employerNps, previousEmployer: !!(y.rules.previousEmployer && y.rules.previousEmployer.enabled), landlordPanAbove: (y.rules.hra || {}).landlordPanAbove ?? null, metroCities: (y.rules.hra || {}).metroCities || [], notes: y.rules.notes || '', source: y.source || '',
  payrollTds: { enabled: !!(y.payrollTds && y.payrollTds.enabled), active: !!(y.status === 'Verified' && y.payrollTds && y.payrollTds.enabled), by: (y.payrollTds && y.payrollTds.by) || '', at: (y.payrollTds && y.payrollTds.at) || null, note: (y.payrollTds && y.payrollTds.note) || '' } });
const joinedIn = (emp, fy) => { const d = emp && emp.dateOfJoining ? new Date(emp.dateOfJoining).toISOString().slice(0, 10) : ''; const b = fyBounds(fy); return !!d && d > b.from && d <= b.to; };
const proofsOutOf = d => Object.fromEntries([...((d && d.proofs) || new Map())].map(([k, p]) => [k, { status: p.status, file: p.file ? p.file.originalName : '', uploadedAt: p.uploadedAt, note: p.review && p.review.note || '', reviewedBy: p.review && p.review.by || '' }]));

/** Yearly pay used for the calculation: this month's gross × 12 and its structure (the monthly projection is HR-085). */
async function payOf(emp) {
  const month = T.today().slice(0, 7), g = await P.monthlyGross(emp, month); if (!g) return null;
  const s = await P.getSettings(), own = !!(emp.salaryStructure && emp.salaryStructure.basicPct), st = own ? emp.salaryStructure : s.structure;
  const G = g.amount, basic = Math.round(G * st.basicPct / 100), hra = Math.round((own ? basic : G) * (st.hraPct || 0) / 100);
  const state = require('../services/schedule').stateOf(await require('../services/schedule').officeStates(), emp.office), slabs = state && s.pt.slabs && s.pt.slabs.get(state);
  const pt = slabs ? ((slabs.find(x => x.upTo === null || G <= x.upTo) || {}).amount || 0) * 12 : 0;
  return { gross: G * 12, basic: basic * 12, hra: hra * 12, pt, city: emp.office || '' };
}
/** Figures for both regimes, only when the year's rules are verified. */
async function figures(y, emp, decl, { allowDraft = false, proofs = {} } = {}) {
  if (!y || (y.status !== 'Verified' && !allowDraft)) return null;
  const pay = await payOf(emp); if (!pay) return { noSalary: true };
  const person = { dob: emp.personal && emp.personal.dob }, proven = R.provenOnly(y.rules, decl, proofs);
  return { draft: y.status !== 'Verified', pay, old: R.taxFor(y.rules, 'old', pay, person, decl), new: R.taxFor(y.rules, 'new', pay, person, decl),
    final: { old: R.taxFor(y.rules, 'old', pay, person, proven), new: R.taxFor(y.rules, 'new', pay, person, proven) } };
}
const proofMap = d => Object.fromEntries(Object.entries((d && d.proofs) || {}).map(([k, p]) => [k, { status: p.status }]));
const rulesNote = y => (y.status === 'Verified' ? '' : `The ${y.fy} tax rules are not yet confirmed by the company's CA, so no tax figure is worked out here. The screen's own numbers are an estimate only and payroll does not use them.`);

/** Checks declared amounts against the year's sections; returns { clean, errs }. */
function readDeclarations(y, d, emp, stored = {}) {
  const errs = [], clean = {};
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { errs: [['declarations', 'Send the declarations as { section: amount }']] };
  const on = y.rules.sections.filter(s => R.sectionOn(y.rules, s)), keys = new Set(on.filter(s => !s.hrEntered).map(s => s.key)), hrKeys = new Set(on.filter(s => s.hrEntered).map(s => s.key));
  const PREV = ['prevSalary', 'prevTds', 'prevPt'], prevOn = !!(y.rules.previousEmployer && y.rules.previousEmployer.enabled);
  for (const k of hrKeys) if (stored[k] !== undefined) clean[k] = stored[k]; // entered by HR: kept as HR set it
  for (const [k, v] of Object.entries(d)) {
    if (hrKeys.has(k)) { if (v !== '' && v !== null && v !== undefined && Number(v) !== Number(stored[k] || 0)) errs.push([k, `${k} is entered by HR`]); continue; }
    if (PREV.includes(k) || k === 'prevEmployerName') {
      if (v === '' || v === null || v === undefined || v === 0) continue;
      if (!prevOn) { errs.push([k, 'Previous-employer details are not collected for this year']); continue; }
      if (!joinedIn(emp, y.fy)) { errs.push([k, `Previous-employer details are only for people who joined during ${y.fy}`]); continue; }
      if (k === 'prevEmployerName') clean[k] = T.clean(v, 120); else { const n = Number(v); if (!(Number.isFinite(n) && n >= 0 && n <= 1e8)) errs.push([k, `${k}: an amount from ₹0`]); else if (n) clean[k] = Math.round(n); }
      continue;
    }
    if (k === 'rentCity') { const c = T.clean(v, 60); if (c) clean[k] = c; continue; }
    if (keys.has(k)) { if (v === '' || v === null || v === undefined) continue; const n = Number(v); if (!(Number.isFinite(n) && n >= 0 && n <= 1e8)) errs.push([k, `${k}: an amount from ₹0 to ₹10,00,00,000`]); else if (n) clean[k] = Math.round(n); }
    else if (['metro', 'parentsSenior'].includes(k)) { if (typeof v !== 'boolean') errs.push([k, `${k}: true or false`]); else clean[k] = v; }
    else if (k === 'landlordName') clean[k] = T.clean(v, 100);
    else if (k === 'landlordPan') { const p = String(v || '').trim().toUpperCase(); if (p && !PAN_RX.test(p)) errs.push([k, 'Landlord PAN must look like ABCDE1234F']); else if (p) clean[k] = p; }
    else errs.push([k, `“${k}” is not a declaration section for ${y.fy}`]);
  }
  if (clean.rent > 0 && !clean.rentCity) errs.push(['rentCity', 'Say in which city you rent: it decides the HRA rate (metro or not)']);
  const panAbove = (y.rules.hra || {}).landlordPanAbove;
  if (clean.rent > 0 && panAbove !== null && panAbove !== undefined && clean.rent > panAbove) { if (!clean.landlordName) errs.push(['landlordName', `Rent above ₹${panAbove.toLocaleString('en-IN')} a year: give the landlord's name`]); if (!clean.landlordPan) errs.push(['landlordPan', `Rent above ₹${panAbove.toLocaleString('en-IN')} a year: give the landlord's PAN`]); }
  if ((clean.prevTds || clean.prevPt) && !clean.prevSalary) errs.push(['prevSalary', 'Give the salary from the previous employer as well']);
  if (clean.prevSalary && !clean.prevEmployerName) errs.push(['prevEmployerName', "Give the previous employer's name"]);
  return { clean, errs };
}

/* ───────── employee ───────── */

/** GET /api/tax/mine?fy= */
exports.mine = async (req, res) => {
  const fy = FY_RX.test(req.query.fy || '') ? req.query.fy : currentFy(), y = await yearOf(fy);
  if (!y) return T.fail(res, 404, `No tax rules for ${fy}`);
  const me = await selfEmployee(req), d = me ? await TaxDeclaration.findOne({ employee: me._id, fy }).lean() : null;
  const meE = me ? await Employee.findById(me._id) : null, f = me ? await figures(y, meE, (d && d.declarations) || {}, { proofs: proofMap(d) }) : null;
  const reg = (d && d.regime) || y.rules.defaultRegime, pick = f && !f.noSalary ? f[reg] : null, fin = f && !f.noSalary ? f.final[reg] : null;
  // HR-085: issued Form 16s, and this month's TDS projection once the rules are confirmed
  const f16 = me ? (await TaxDeclaration.find({ employee: me._id, 'form16.issuedAt': { $exists: true } }).sort({ fy: -1 }).lean()).map(f16Out).filter(Boolean) : [];
  let proj = null; if (meE && y.status === 'Verified' && fy === currentFy()) { const p = await TP.project(y, meE, d, T.today().slice(0, 7), T.today()); if (!p.noSalary) proj = { month: p.month, basis: p.basis, tax: p.tax, tdsSoFar: p.tdsSoFar, previousEmployerTds: p.previousEmployerTds, monthsLeft: p.monthsLeft, suggested: p.suggested, notes: p.notes }; }
  ok(res, { fy, regime: d ? d.regime || null : null, defaultRegime: y.rules.defaultRegime, declarations: (d && d.declarations) || {}, proofs: proofsOutOf(d && { proofs: new Map(Object.entries(d.proofs || {})) }),
    window: winOut(y), rules: rulesOut(y), rulesNote: rulesNote(y), tax: pick ? pick.tax : null, monthly: pick ? pick.monthly : null, taxable: pick ? pick.taxable : null, regimes: f && !f.noSalary ? { old: f.old, new: f.new } : null,
    finalTax: fin ? fin.tax : null, final: f && !f.noSalary ? f.final : null, joinedThisYear: joinedIn(meE, fy), submittedAt: d ? d.submittedAt || null : null,
    form16: f16.map(x => x.fy), form16Detail: f16, projection: proj, payrollTds: tdsActive(y) });
};

/** PUT /api/tax/mine { regime, declarations } – while the declaration window is open */
exports.saveMine = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  const fy = currentFy(), y = await yearOf(fy), b = req.body || {};
  if (!declOpen(y)) return T.fail(res, 409, `Declarations for ${fy} are not open${y && y.window && y.window.closesOn && y.window.closesOn < T.today() ? ` (closed on ${y.window.closesOn})` : ''}. Ask HR if something needs to change.`);
  if (!['old', 'new'].includes(b.regime)) return T.bad(res, [['regime', 'Choose the old or the new regime']]);
  const cur = await TaxDeclaration.findOne({ employee: me._id, fy });
  const { clean, errs } = readDeclarations(y, b.declarations || {}, await Employee.findById(me._id), (cur && cur.declarations) || {}); if (errs.length) return T.bad(res, errs);
  const by = await S.actorName(req);
  if (cur && cur.regime === b.regime && JSON.stringify(cur.declarations || {}) === JSON.stringify(clean)) return ok(res, { message: 'Nothing changed' });
  await TaxDeclaration.updateOne({ employee: me._id, fy }, {
    $set: { regime: b.regime, declarations: clean, submittedAt: new Date() },
    ...(cur ? { $push: { history: { regime: cur.regime, declarations: cur.declarations, by, at: cur.submittedAt || cur.updatedAt } } } : {}),
  }, { upsert: true });
  await S.audit(req, 'Tax', `${fy}: saved tax declaration (${b.regime} regime${Object.keys(clean).length ? '; ' + Object.entries(clean).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k} ₹${v.toLocaleString('en-IN')}`).join(', ') : ''})`, me.employeeId);
  ok(res, { message: `Declaration saved for ${fy} (${b.regime === 'new' ? 'new' : 'old'} regime)` });
};

/** POST /api/tax/mine/proofs/:section (multipart "file") – while proofs are accepted */
exports.uploadProof = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  const fy = currentFy(), y = await yearOf(fy), key = String(req.params.section || ''), prevKey = key === 'prevEmployer' && y && y.rules.previousEmployer && y.rules.previousEmployer.proof, sec = y && (prevKey ? { key, proof: true } : y.rules.sections.find(s => s.key === key && R.sectionOn(y.rules, s)));
  if (!sec || sec.proof === false) return T.bad(res, [['section', 'Choose a declaration section that needs a proof']]);
  if (!proofsOpen(y)) return T.fail(res, 409, `Proofs for ${fy} are not being accepted now. Ask HR.`);
  if (!req.file) return T.bad(res, [['file', 'Attach the proof (PDF, JPG or PNG)']]);
  const d = await TaxDeclaration.findOne({ employee: me._id, fy });
  if (!d || !(+((d.declarations || {})[prevKey ? 'prevSalary' : key]) > 0)) return T.fail(res, 409, prevKey ? "Enter the previous employer's salary first, then upload its Form 12B / Form 16." : 'Declare an amount for this section first, then upload its proof.');
  const p = d.proofs.get(key);
  if (p && p.status === 'Verified') return T.fail(res, 409, 'This proof is already verified. Ask HR if it needs to change.');
  const file = saveUpload(req.file), by = await S.actorName(req);
  d.proofs.set(key, { status: 'Submitted', file, uploadedAt: new Date(), previous: p ? [...(p.previous || []), { status: p.status, file: p.file, uploadedAt: p.uploadedAt, review: p.review }].slice(-10) : [] });
  await d.save();
  await S.audit(req, 'Tax', `${fy}: uploaded the ${key} proof (${file.originalName})`, me.employeeId);
  await inbox.toRoles(['HR', 'ADMIN'], { icon: 'receipt-indian-rupee', text: `${me.name} uploaded a ${key} tax proof for ${fy}`, link: 'hr-tax' }, { except: req.user._id });
  ok(res, { message: 'Proof uploaded. HR checks it.', proof: { status: 'Submitted', file: file.originalName } });
};

/** GET /api/tax/mine/proofs/:section/file – your own proof */
exports.myProofFile = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  const fy = FY_RX.test(req.query.fy || '') ? req.query.fy : currentFy(), d = await TaxDeclaration.findOne({ employee: me._id, fy }), p = d && d.proofs.get(String(req.params.section || ''));
  if (!p || !p.file) return T.fail(res, 404, 'No proof uploaded for that section');
  return sendStored(res, p.file);
};

/* ───────── HR-085: Form 16 (Part B / Form 130 statement made here; Part A from TRACES uploaded by HR) ───────── */

const f16Title = act => (act === '2025' ? 'Form 130 statement' : 'Form 16 Part B');
const f16Out = d => (d && d.form16 && d.form16.issuedAt ? { fy: d.fy, partB: true, partA: !!(d.form16.partA && d.form16.partA.storageName), issuedAt: d.form16.issuedAt, revised: (d.form16.previous || []).length } : null);
async function sendForm16(res, emp, d, part, fy) {
  if (!d || !d.form16 || !d.form16.issuedAt) return T.fail(res, 404, `Form 16 for ${fy} has not been issued yet. HR issues it after the year ends.`);
  if (part === 'A') { if (!d.form16.partA || !d.form16.partA.storageName) return T.fail(res, 404, `Part A (from TRACES) for ${fy} is not uploaded yet.`); return sendStored(res, d.form16.partA); }
  const st = d.form16.statement, pan = emp.personal && emp.personal.pan ? decrypt(emp.personal.pan) || '' : '';
  const pdf = await form16Pdf({ ...st, employee: { ...st.employee, pan } });
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${(st.act === '2025' ? 'Form130' : 'Form16-PartB')}-${fy}-${emp.employeeId}.pdf"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
  return res.send(pdf);
}

/** GET /api/tax/mine/form16/:fy?part=B|A – your own Form 16 once HR has issued it */
exports.form16 = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  const fy = String(req.params.fy || ''); if (!FY_RX.test(fy)) return T.bad(res, [['fy', 'Year like 2025-26']]);
  const emp = await Employee.findById(me._id), d = await TaxDeclaration.findOne({ employee: me._id, fy }).lean();
  return sendForm16(res, emp, d, String(req.query.part || 'B').toUpperCase() === 'A' ? 'A' : 'B', fy);
};

/** Who can get Form 16 for the year: everyone with a frozen payslip in it. Also says what still blocks issuing. */
async function form16State(fy) {
  const y = await yearOf(fy), b = fyBounds(fy), months = TP.monthsOf(fy), blocks = [];
  if (!y) return { blocks: [`No tax rules for ${fy}`], y: null, ids: [] };
  if (T.today() <= b.to) blocks.push(`The year ${fy} ends on ${b.to}; Form 16 is issued after that.`);
  if (y.status !== 'Verified') blocks.push(`The ${fy} tax rules are not confirmed by the CA yet (HR-084).`);
  const co = (await P.getSettings()).company || {};
  const missing = [['name', 'company name'], ['tan', 'TAN'], ['pan', 'PAN'], ['signatoryName', 'signatory name'], ['signatoryDesignation', 'signatory designation']].filter(([k]) => !co[k]).map(([, l]) => l);
  if (missing.length) blocks.push(`Payroll settings › Company: add the ${missing.join(', ')}.`);
  const runs = await PayrollRun.find({ month: { $in: months } }, 'month step').lean(), open = runs.filter(r => r.step < 5).map(r => r.month);
  if (open.length) blocks.push(`Payroll for ${open.join(', ')} is not marked paid yet.`);
  const ids = await PayrollEntry.distinct('employee', { run: { $in: runs.filter(r => r.step >= 3).map(r => r._id) } });
  return { y, blocks, ids, company: co };
}

/** GET /api/tax/form16/:fy (HR, Admin) – who is due, issued, with Part A */
exports.form16List = async (req, res) => {
  const fy = String(req.params.fy || ''); if (!FY_RX.test(fy)) return T.bad(res, [['fy', 'Year like 2025-26']]);
  const { y, blocks, ids } = await form16State(fy);
  const emps = await Employee.find({ _id: { $in: ids } }, 'name employeeId department status').sort({ name: 1 }).lean(), ds = new Map((await TaxDeclaration.find({ fy, employee: { $in: ids } }).lean()).map(d => [String(d.employee), d]));
  ok(res, { fy, title: y ? f16Title(y.act) : '', canIssue: !blocks.length, blocks, items: emps.map(e => { const d = ds.get(String(e._id)), f = f16Out(d); return { employeeId: e.employeeId, name: e.name, department: e.department, exited: e.status === 'Exited', issued: !!f, issuedAt: f ? f.issuedAt : null, partA: f ? f.partA : !!(d && d.form16 && d.form16.partA && d.form16.partA.storageName), revised: f ? f.revised : 0, tax: d && d.form16 && d.form16.statement ? d.form16.statement.tax.tax : null, tds: d && d.form16 && d.form16.statement ? d.form16.statement.tdsByEmployer : null }; }) });
};

/** POST /api/tax/form16/:fy/issue (HR, Admin) { employeeIds?, note } – makes Part B / Form 130 from the frozen payslips; re-issuing keeps the old one */
exports.issueForm16 = async (req, res) => {
  const fy = String(req.params.fy || ''); if (!FY_RX.test(fy)) return T.bad(res, [['fy', 'Year like 2025-26']]);
  const { y, blocks, ids, company } = await form16State(fy); if (blocks.length) return T.fail(res, 409, blocks.join(' '));
  const want = Array.isArray((req.body || {}).employeeIds) && req.body.employeeIds.length ? new Set(req.body.employeeIds.map(String)) : null;
  const emps = (await Employee.find({ _id: { $in: ids } })).filter(e => !want || want.has(e.employeeId)); if (!emps.length) return T.fail(res, 404, 'Nobody to issue Form 16 to');
  const me = await selfEmployee(req), by = await S.actorName(req), done = [], skipped = [];
  for (const e of emps) {
    if (me && me._id.equals(e._id)) { skipped.push({ employeeId: e.employeeId, reason: 'Your own Form 16 is issued by someone else in HR' }); continue; }
    const d = await TaxDeclaration.findOne({ employee: e._id, fy }).lean(), st = await TP.statement(y, e, d);
    const statement = { ...st, company: { name: company.name, address: company.address, city: company.city, tan: company.tan, pan: company.pan }, signatory: { name: company.signatoryName, designation: company.signatoryDesignation, place: company.signatoryPlace }, employee: { name: e.name, employeeId: e.employeeId, designation: e.designation || '' } };
    const prev = d && d.form16 && d.form16.issuedAt ? { issuedAt: d.form16.issuedAt, issuedBy: d.form16.issuedBy, rulesVersion: d.form16.rulesVersion, statement: d.form16.statement, partA: d.form16.partA, replacedAt: new Date() } : null;
    await TaxDeclaration.updateOne({ employee: e._id, fy }, { $set: { 'form16.issuedAt': new Date(), 'form16.issuedBy': by, 'form16.rulesVersion': y.version, 'form16.statement': statement }, ...(prev ? { $push: { 'form16.previous': prev } } : {}) }, { upsert: true });
    done.push(e);
  }
  if (done.length) {
    await S.audit(req, 'Tax', `${fy}: issued ${f16Title(y.act)} to ${done.length} employee(s) (rules version ${y.version})`, 'TAX-' + fy);
    await inbox.toEmployees(done.map(e => e._id), { email: 'form16_ready', icon: 'receipt-indian-rupee', text: `Your ${f16Title(y.act)} for ${fy} is ready to download.`, link: 'hr-tax' });
  }
  ok(res, { message: `${f16Title(y.act)} issued to ${done.length} employee(s)${skipped.length ? `; ${skipped.length} skipped` : ''}`, issued: done.map(e => e.employeeId), skipped });
};

/** POST /api/tax/employees/:employeeId/form16/:fy/part-a (HR, Admin; multipart "file") – Part A from TRACES */
exports.uploadPartA = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.employeeId); if (!emp) return;
  const fy = String(req.params.fy || ''); if (!FY_RX.test(fy)) return T.bad(res, [['fy', 'Year like 2025-26']]);
  if (T.today() <= fyBounds(fy).to) return T.fail(res, 409, `Part A for ${fy} comes from TRACES after the year ends.`);
  const me = await selfEmployee(req); if (me && me._id.equals(emp._id)) return T.fail(res, 403, 'Someone else in HR has to upload your own Form 16.');
  if (!req.file) return T.bad(res, [['file', 'Attach Part A (PDF from TRACES)']]);
  if (req.file.mimetype !== 'application/pdf') return T.bad(res, [['file', 'Part A must be the PDF downloaded from TRACES']]);
  const file = saveUpload(req.file), by = await S.actorName(req);
  await TaxDeclaration.updateOne({ employee: emp._id, fy }, { $set: { 'form16.partA': file, 'form16.partAAt': new Date(), 'form16.partABy': by } }, { upsert: true });
  await S.audit(req, 'Tax', `${fy}: uploaded Form 16 Part A for ${emp.name} (${file.originalName})`, emp.employeeId);
  ok(res, { message: `Part A uploaded for ${emp.name}` });
};

/** GET /api/tax/employees/:employeeId/form16/:fy?part=B|A (HR, Admin) – logged */
exports.employeeForm16 = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.employeeId); if (!emp) return;
  const fy = String(req.params.fy || ''); if (!FY_RX.test(fy)) return T.bad(res, [['fy', 'Year like 2025-26']]);
  const part = String(req.query.part || 'B').toUpperCase() === 'A' ? 'A' : 'B', d = await TaxDeclaration.findOne({ employee: emp._id, fy }).lean();
  if (d && d.form16 && d.form16.issuedAt) await S.audit(req, 'Tax', `${fy}: opened Form 16 Part ${part} of ${emp.name}`, emp.employeeId);
  return sendForm16(res, await Employee.findById(emp._id), d, part, fy);
};

/* ───────── HR-085: monthly TDS projection ───────── */

const tdsActive = y => !!(y && y.status === 'Verified' && y.payrollTds && y.payrollTds.enabled);

/** PUT /api/tax/payroll-tds/:fy (Admin) { enabled, note } – lets payroll suggest TDS from the projection; needs CA-confirmed rules */
exports.setPayrollTds = async (req, res) => {
  const fy = String(req.params.fy || ''), y = FY_RX.test(fy) ? await yearOf(fy) : null; if (!y) return T.fail(res, 404, 'Unknown tax year');
  const b = req.body || {}, note = T.clean(b.note, 300);
  if (typeof b.enabled !== 'boolean') return T.bad(res, [['enabled', 'true or false']]);
  if (note.length < 5) return T.bad(res, [['note', 'Say why (e.g. approved by Finance on …)']]);
  if (b.enabled && y.status !== 'Verified') return T.fail(res, 409, `The ${fy} tax rules are not confirmed by the CA yet, so payroll cannot use them.`);
  if (!!(y.payrollTds && y.payrollTds.enabled) === b.enabled) return ok(res, { message: 'Nothing changed' });
  const by = await S.actorName(req), at = new Date();
  await TaxYear.updateOne({ _id: y._id }, { $set: { payrollTds: { enabled: b.enabled, by, at, note } }, $push: { payrollTdsHistory: { enabled: b.enabled, by, at, note } } });
  await S.audit(req, 'Tax', `${fy}: ${b.enabled ? 'switched on' : 'switched off'} TDS suggestions in payroll: ${note}`, 'TAX-' + fy);
  ok(res, { message: b.enabled ? `Payroll now suggests TDS for ${fy}. HR still accepts each month's figures.` : `Payroll no longer suggests TDS for ${fy}.` });
};

/** The projection for one employee and month (used by payroll and the screens). null when the year is not active. */
async function projectionFor(y, emp, month) {
  const d = await TaxDeclaration.findOne({ employee: emp._id, fy: y.fy }).lean();
  return TP.project(y, emp, d, month, T.today());
}
exports.projectionFor = projectionFor;
exports.yearOf = yearOf;
exports.fyOf = fyOf;
exports.tdsActive = tdsActive;

/** GET /api/tax/projection?employeeId=&month= (HR, Admin) – the working, for checking */
exports.projection = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.query.employeeId); if (!emp) return;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month || '') ? req.query.month : T.today().slice(0, 7), y = await yearOf(fyOf(month + '-01'));
  if (!y || y.status !== 'Verified') return T.fail(res, 409, `The ${fyOf(month + '-01')} tax rules are not confirmed by the CA yet, so there is no projection.`);
  const p = await projectionFor(y, emp, month); if (p.noSalary) return T.fail(res, 409, `${emp.name} has no salary information.`);
  ok(res, { fy: y.fy, employeeId: emp.employeeId, payrollUsesIt: tdsActive(y), ...p });
};

/* ───────── HR / Admin ───────── */

/** GET /api/tax/employees?fy= (HR, Admin) */
exports.employees = async (req, res) => {
  const fy = FY_RX.test(req.query.fy || '') ? req.query.fy : currentFy(), y = await yearOf(fy);
  if (!y) return T.fail(res, 404, `No tax rules for ${fy}`);
  const emps = await Employee.find({ isActive: true, status: { $ne: 'Exited' } }).sort({ name: 1 }), decls = new Map((await TaxDeclaration.find({ fy, employee: { $in: emps.map(e => e._id) } }).lean()).map(d => [String(d.employee), d]));
  const items = [];
  for (const e of emps) {
    const d = decls.get(String(e._id)), f = await figures(y, e, (d && d.declarations) || {}, { proofs: proofMap(d) }), r = (d && d.regime) || y.rules.defaultRegime, pick = f && !f.noSalary ? f[r] : null, fin = f && !f.noSalary ? f.final[r] : null;
    items.push({ employeeId: e.employeeId, name: e.name, department: e.department, regime: d ? d.regime || null : null, declarations: (d && d.declarations) || {}, proofs: proofsOutOf(d && { proofs: new Map(Object.entries(d.proofs || {})) }), submittedAt: d ? d.submittedAt || null : null, taxable: pick ? pick.taxable : null, tax: pick ? pick.tax : null, monthly: pick ? pick.monthly : null, finalTax: fin ? fin.tax : null, joinedThisYear: joinedIn(e, fy) });
  }
  ok(res, { fy, window: winOut(y), rules: rulesOut(y), rulesNote: rulesNote(y), items });
};

/** GET /api/tax/employees/:employeeId/proofs/:section/file (HR, Admin) – logged */
exports.proofFile = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.employeeId); if (!emp) return;
  const fy = FY_RX.test(req.query.fy || '') ? req.query.fy : currentFy(), key = String(req.params.section || ''), d = await TaxDeclaration.findOne({ employee: emp._id, fy }), p = d && d.proofs.get(key);
  if (!p || !p.file) return T.fail(res, 404, 'No proof uploaded for that section');
  await S.audit(req, 'Tax', `${fy}: opened the ${key} tax proof of ${emp.name}`, emp.employeeId);
  return sendStored(res, p.file);
};

/** POST /api/tax/employees/:employeeId/proofs/:section (HR, Admin) { status: Verified | Rejected, note } – never your own */
exports.reviewProof = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.employeeId); if (!emp) return;
  const me = await selfEmployee(req); if (me && me._id.equals(emp._id)) return T.fail(res, 403, 'Someone else in HR has to check your own tax proofs.');
  const b = req.body || {}, note = T.clean(b.note, 300), key = String(req.params.section || ''), fy = FY_RX.test(b.fy || '') ? b.fy : currentFy();
  if (!['Verified', 'Rejected'].includes(b.status)) return T.bad(res, [['status', 'Verified or Rejected']]);
  if (b.status === 'Rejected' && note.length < 5) return T.bad(res, [['note', 'Say why the proof is rejected']]);
  const d = await TaxDeclaration.findOne({ employee: emp._id, fy }), p = d && d.proofs.get(key);
  if (!p || !p.file) return T.fail(res, 404, 'No proof uploaded for that section');
  if (p.status !== 'Submitted') return T.fail(res, 409, `This proof is already ${p.status.toLowerCase()}.`);
  const by = await S.actorName(req);
  p.status = b.status; p.review = { by, byId: req.user._id, at: new Date(), note }; d.proofs.set(key, p); await d.save();
  await S.audit(req, 'Tax', `${fy}: ${b.status.toLowerCase()} the ${key} tax proof of ${emp.name}${note ? ': ' + note : ''}`, emp.employeeId);
  await inbox.toEmployees([emp._id], { email: 'taxproof_decided', icon: 'receipt-indian-rupee', text: `Your ${key} tax proof for ${fy} was ${b.status.toLowerCase()}${note ? ': ' + note : ''}`, link: 'hr-tax' });
  ok(res, { message: `Proof ${b.status.toLowerCase()}` });
};

/** PUT /api/tax/employees/:employeeId/employer-nps (HR, Admin) { amount } – 80CCD(2), only if the company provides NPS; never your own */
exports.setEmployerNps = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.employeeId); if (!emp) return;
  const me = await selfEmployee(req); if (me && me._id.equals(emp._id)) return T.fail(res, 403, 'Someone else in HR has to enter your own employer NPS contribution.');
  const fy = FY_RX.test((req.body || {}).fy || '') ? req.body.fy : currentFy(), y = await yearOf(fy), n = Number((req.body || {}).amount);
  if (!y || !y.rules.employerNps) return T.fail(res, 409, `The company does not contribute to NPS in the ${fy} rules. Admin switches it on in the tax rules if it does.`);
  if (!(Number.isFinite(n) && n >= 0 && n <= 1e8)) return T.bad(res, [['amount', 'The employer NPS contribution for the year, in rupees']]);
  const by = await S.actorName(req), cur = await TaxDeclaration.findOne({ employee: emp._id, fy });
  const decl = { ...((cur && cur.declarations) || {}) }; if (n) decl.s80ccd2 = Math.round(n); else delete decl.s80ccd2;
  await TaxDeclaration.updateOne({ employee: emp._id, fy }, { $set: { declarations: decl }, ...(cur ? { $push: { history: { regime: cur.regime, declarations: cur.declarations, by, at: new Date() } } } : {}) }, { upsert: true });
  await S.audit(req, 'Tax', `${fy}: employer NPS contribution for ${emp.name} set to ₹${Math.round(n).toLocaleString('en-IN')}`, emp.employeeId);
  ok(res, { message: `Employer NPS for ${emp.name} saved` });
};

/** PUT /api/tax/window (HR, Admin) { open, closesOn?, proofClosesOn?, fy? } – the dates are the company's choice */
exports.setWindow = async (req, res) => {
  const b = req.body || {}, fy = FY_RX.test(b.fy || '') ? b.fy : currentFy(), y = await yearOf(fy), errs = [];
  if (!y) return T.fail(res, 404, `No tax rules for ${fy}`);
  if (typeof b.open !== 'boolean') errs.push(['open', 'true or false']);
  const { to } = fyBounds(fy);
  const { from } = fyBounds(fy);
  for (const k of ['opensOn', 'closesOn', 'proofOpensOn', 'proofClosesOn']) if (b[k] !== undefined && b[k] !== '' && (!T.isoOk(b[k]) || b[k] > to || b[k] < from)) errs.push([k, `A date within the year (${from} to ${to})`]);
  if (b.open && b.closesOn && b.closesOn < T.today()) errs.push(['closesOn', 'A closing date in the past would open nothing']);
  if (b.opensOn && b.closesOn && b.closesOn < b.opensOn) errs.push(['closesOn', 'Declarations cannot close before they open']);
  if ((b.proofOpensOn || b.proofClosesOn) && !(b.proofOpensOn && b.proofClosesOn)) errs.push(['proofOpensOn', 'Give both the first and the last day for proofs (or neither: proofs then follow the declaration window)']);
  if (b.proofOpensOn && b.proofClosesOn && b.proofClosesOn < b.proofOpensOn) errs.push(['proofClosesOn', 'Proofs cannot close before they open']);
  if (errs.length) return T.bad(res, errs);
  const by = await S.actorName(req), w = { open: b.open, opensOn: b.opensOn || '', closesOn: b.closesOn || '', proofOpensOn: b.proofOpensOn || '', proofClosesOn: b.proofClosesOn || '', by, at: new Date() };
  await TaxYear.updateOne({ _id: y._id }, { $set: { window: w }, $push: { windowHistory: w } });
  await S.audit(req, 'Tax', `${fy}: ${b.open ? `opened tax declarations${w.opensOn ? ' from ' + w.opensOn : ''}${w.closesOn ? ' until ' + w.closesOn : ''}` : 'locked tax declarations'}${w.proofClosesOn ? `; proofs ${w.proofOpensOn ? 'from ' + w.proofOpensOn + ' ' : ''}until ${w.proofClosesOn}` : ''}`, 'TAX-' + fy);
  if (b.open && !(y.window && y.window.open)) await inbox.toEmployees((await Employee.find({ isActive: true, status: { $ne: 'Exited' } }, '_id').lean()).map(e => e._id), { email: 'tax_window', icon: 'receipt-indian-rupee', text: `Tax declarations for ${fy} are open${w.closesOn ? ' until ' + w.closesOn : ''}. Choose your regime and declare investments.`, link: 'hr-tax' });
  ok(res, { message: b.open ? `Declarations open${w.closesOn ? ' until ' + w.closesOn : ''}` : 'Declarations locked', window: winOut(await TaxYear.findById(y._id)) });
};

/* ───────── tax rules (versions; Admin confirms) ───────── */

/** GET /api/tax/rules (HR, Admin) */
exports.listRules = async (req, res) => {
  for (const fy of Object.keys(R.DRAFTS)) await yearOf(fy);
  const ys = await TaxYear.find({}).sort({ fy: -1 }).lean();
  ok(res, { current: currentFy(), items: ys.map(y => ({ ...rulesOut(y), rules: y.rules, history: (y.history || []).map(h => ({ version: h.version, status: h.status, note: h.note, by: h.by, at: h.at })) })) });
};

/** PUT /api/tax/rules/:fy (Admin) { rules, note } – a new version; it goes back to Draft until confirmed again */
exports.saveRules = async (req, res) => {
  const fy = String(req.params.fy || ''), y = FY_RX.test(fy) ? await yearOf(fy) : null; if (!y) return T.fail(res, 404, 'Unknown tax year');
  const b = req.body || {}, note = T.clean(b.note, 300), rules = b.rules;
  const errs = R.checkRules(rules); if (note.length < 5) errs.push(['note', 'Say what changed and why']); if (errs.length) return T.bad(res, errs);
  const by = await S.actorName(req), version = y.version + 1, next = { ...rules, fy, act: y.act };
  // HR-085: a new (unconfirmed) version also switches payroll TDS suggestions off; Admin switches them on again after the next confirmation
  const offTds = y.payrollTds && y.payrollTds.enabled ? { payrollTds: { enabled: false, by, at: new Date(), note: `Rules changed to version ${version}` } } : {};
  await TaxYear.updateOne({ _id: y._id, version: y.version }, { $set: { rules: next, version, status: 'Draft', ...offTds }, $unset: { verified: 1 }, $push: { history: { version, rules: next, status: 'Draft', note, by, at: new Date() }, ...(offTds.payrollTds ? { payrollTdsHistory: offTds.payrollTds } : {}) } });
  await S.audit(req, 'Tax', `${fy}: changed the tax rules (version ${version}, back to Draft): ${note}`, 'TAX-' + fy);
  ok(res, { message: `Tax rules for ${fy} saved as version ${version}. They are a draft until the CA's confirmation is recorded.` });
};

/** POST /api/tax/rules/:fy/verify (Admin) { confirmedBy, note } – records the CA / consultant's confirmation of this version */
exports.verifyRules = async (req, res) => {
  const fy = String(req.params.fy || ''), y = FY_RX.test(fy) ? await yearOf(fy) : null; if (!y) return T.fail(res, 404, 'Unknown tax year');
  const b = req.body || {}, confirmedBy = T.clean(b.confirmedBy, 120), note = T.clean(b.note, 300), errs = [];
  if (confirmedBy.length < 3) errs.push(['confirmedBy', 'Who confirmed the rules (name and firm of the CA / consultant)?']);
  if (note.length < 10) errs.push(['note', 'How and when they confirmed it (e.g. email of 2 Jan 2027, reference)']);
  if (errs.length) return T.bad(res, errs);
  if (y.status === 'Verified') return T.fail(res, 409, `The ${fy} rules (version ${y.version}) are already confirmed.`);
  const by = await S.actorName(req);
  await TaxYear.updateOne({ _id: y._id, version: y.version }, { $set: { status: 'Verified', verified: { by, confirmedBy, at: new Date(), note, version: y.version } }, $push: { history: { version: y.version, rules: y.rules, status: 'Verified', note: `Confirmed by ${confirmedBy}: ${note}`, by, at: new Date() } } });
  await S.audit(req, 'Tax', `${fy}: recorded that ${confirmedBy} confirmed the tax rules (version ${y.version}): ${note}`, 'TAX-' + fy);
  ok(res, { message: `${fy} tax rules recorded as confirmed by ${confirmedBy}. Tax figures now use them (payroll TDS is unchanged).` });
};

/** POST /api/tax/rules/:fy/withdraw (Admin) { note } – back to Draft */
exports.withdrawRules = async (req, res) => {
  const fy = String(req.params.fy || ''), y = FY_RX.test(fy) ? await yearOf(fy) : null; if (!y) return T.fail(res, 404, 'Unknown tax year');
  const note = T.clean((req.body || {}).note, 300); if (note.length < 5) return T.bad(res, [['note', 'Say why']]);
  if (y.status !== 'Verified') return T.fail(res, 409, 'These rules are not confirmed.');
  const by = await S.actorName(req);
  const offTds = y.payrollTds && y.payrollTds.enabled ? { payrollTds: { enabled: false, by, at: new Date(), note: 'Rules confirmation withdrawn' } } : {};
  await TaxYear.updateOne({ _id: y._id }, { $set: { status: 'Draft', ...offTds }, $unset: { verified: 1 }, $push: { history: { version: y.version, rules: y.rules, status: 'Draft', note: `Confirmation withdrawn: ${note}`, by, at: new Date() }, ...(offTds.payrollTds ? { payrollTdsHistory: offTds.payrollTds } : {}) } });
  await S.audit(req, 'Tax', `${fy}: withdrew the confirmation of the tax rules: ${note}`, 'TAX-' + fy);
  ok(res, { message: `${fy} tax rules are a draft again` });
};

/** GET /api/tax/rules/:fy/preview?employeeId= (HR, Admin) – the calculation with these rules, even as a draft, for checking */
exports.preview = async (req, res) => {
  const fy = String(req.params.fy || ''), y = FY_RX.test(fy) ? await yearOf(fy) : null; if (!y) return T.fail(res, 404, 'Unknown tax year');
  const emp = await S.findEmployee(req, res, req.query.employeeId); if (!emp) return;
  const d = await TaxDeclaration.findOne({ employee: emp._id, fy }).lean(), f = await figures(y, emp, (d && d.declarations) || {}, { allowDraft: true, proofs: proofMap(d) });
  if (!f || f.noSalary) return T.fail(res, 409, `${emp.name} has no salary information.`);
  ok(res, { fy, status: y.status, label: y.status === 'Verified' ? '' : 'DRAFT RULES – for checking only; not used for anyone\'s tax or payroll', employeeId: emp.employeeId, pay: f.pay, old: f.old, new: f.new, final: f.final });
};
