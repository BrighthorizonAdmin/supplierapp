/**
 * The employee fields the page uses, how each is checked, where it is stored in MongoDB,
 * and which fields each viewer may receive. The API speaks the page's field names
 * (des, dep, mgr, loc, st…) so the existing screens work unchanged.
 */
const { encrypt, decrypt, blindIndex } = require('../utils/fieldCrypto');
const { STATUSES, EMPLOYMENT_TYPES, GRADES } = require('../models/Employee');

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const RX = {
  email: /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/, pan: /^[A-Z]{5}\d{4}[A-Z]$/, ifsc: /^[A-Z]{4}0[A-Z0-9]{6}$/,
  acct: /^\d{9,18}$/, uan: /^\d{12}$/, date: /^\d{4}-\d{2}-\d{2}$/, month: /^\d{4}-\d{2}$/, monYear: /^[A-Z][a-z]{2} \d{4}$/,
};
const GENDERS = ['', 'Female', 'Male', 'Other', 'Prefer not to say'];
const BLOOD = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const MARITAL = ['', 'Single', 'Married', 'Divorced', 'Widowed'];

const digits = v => String(v ?? '').replace(/\D/g, '');
const squash = v => String(v ?? '').replace(/[\s-]/g, '').toUpperCase();
/** Removes control characters and angle brackets; keeps line breaks only where asked. */
const clean = (v, max = 200, multiline = false) => String(v ?? '')
  .replace(multiline ? /[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F<>]/g : /[\u0000-\u001F\u007F<>]/g, '')
  .trim().slice(0, max);
const mobileOk = v => /^(91)?[6-9]\d{9}$/.test(digits(v));
const validDate = s => RX.date.test(s) && !Number.isNaN(new Date(s + 'T00:00:00Z').getTime()) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const isoDate = d => (d ? new Date(d).toISOString().slice(0, 10) : '');
const monYear = iso => { if (!iso) return ''; const [y, m] = iso.split('-').map(Number); return `${MON[m - 1]} ${y}`; };
const todayISO = () => new Date().toISOString().slice(0, 10);

// Sensitive values: stored encrypted
const ENC = { aadhaar: 'personal.aadhaar', pan: 'personal.pan', bank: 'bank.accountNumber', pfNo: 'bank.pfNumber', uan: 'bank.uan', esi: 'bank.esiNumber', ins: 'bank.healthInsuranceNumber' };
// Plain fields: client key → MongoDB path
const PLAIN = {
  name: 'name', des: 'designation', dep: 'department', loc: 'office', email: 'workEmail', phone: 'phone', st: 'status',
  type: 'employmentType', grade: 'grade', shift: 'shift', probMonths: 'probationMonths', probEnd: 'probationEnd', notice: 'noticeDays', ctc: 'ctc', endDate: 'contractEnd',
  dob: 'personal.dob', gender: 'personal.gender', blood: 'personal.bloodGroup', marital: 'personal.maritalStatus',
  pemail: 'personal.personalEmail', alt: 'personal.altMobile', addr: 'personal.currentAddress', paddr: 'personal.permanentAddress',
  bankName: 'bank.bankName', accHolder: 'bank.accountHolder', ifsc: 'bank.ifsc',
};
const ROWS = {
  family: { path: 'family', max: 10, map: { name: 'name', rel: 'relation', dob: 'dob', phone: 'phone' } },
  emerg: { path: 'emergencyContacts', max: 5, map: { name: 'name', rel: 'relation', phone: 'phone' } },
  edu: { path: 'education', max: 10, map: { deg: 'degree', inst: 'institution', year: 'year', score: 'score' } },
  exp: { path: 'experience', max: 15, map: { co: 'company', role: 'role', from: 'from', to: 'to' } },
};
// Fields that make an entry in the employment history when they change
const JOB_FIELDS = { des: 'Designation', dep: 'Department', mgr: 'Reports to', loc: 'Location', type: 'Employment type', grade: 'Grade', st: 'Status', shift: 'Shift' };
const LABEL = {
  name: 'Name', des: 'Designation', dep: 'Department', mgr: 'Reports to', loc: 'Office', doj: 'Date of joining', st: 'Status', email: 'Work email', phone: 'Mobile',
  type: 'Employment type', grade: 'Grade', shift: 'Shift', probMonths: 'Probation period', probEnd: 'Probation end', notice: 'Notice period', ctc: 'Annual CTC', endDate: 'Internship / contract end',
  dob: 'Date of birth', gender: 'Gender', blood: 'Blood group', marital: 'Marital status', aadhaar: 'Aadhaar', pan: 'PAN', pemail: 'Personal email', alt: 'Alternate mobile',
  addr: 'Current address', paddr: 'Permanent address', bankName: 'Bank name', accHolder: 'Account holder', bank: 'Account number', ifsc: 'IFSC', pfNo: 'PF number',
  uan: 'UAN', esi: 'ESI number', ins: 'Health insurance number', family: 'Family members', emerg: 'Emergency contacts', edu: 'Education', exp: 'Previous employment',
};

// What each viewer may receive (see services/employeeAccess.js for the levels)
const PUBLIC = ['id', 'name', 'des', 'dep', 'mgr', 'loc', 'st', 'j', 'doj', 'email', 'shift', 'type', 'photo'];
const TEAM = [...PUBLIC, 'phone', 'grade', 'probMonths', 'probEnd', 'notice', 'emerg', 'ec', 'ecPhone', 'edu', 'exp', 'leaveOv'];
const SELF = [...TEAM, 'dob', 'gender', 'blood', 'marital', 'aadhaar', 'pan', 'pemail', 'alt', 'addr', 'paddr', 'bankName', 'accHolder', 'bank', 'ifsc', 'pfNo', 'uan', 'esi', 'ins', 'family', 'ctc', 'sal', 'rehire'];
const HR = [...SELF, 'notes', 'isActive', 'deactivationReason', 'linkedUser'];
const VISIBLE = { public: PUBLIC, team: TEAM, self: SELF, hr: HR };

const get = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);

/** Keeps the last four characters of an identifier: ••••1234. Masked values sent back on save are ignored (see stripMasked). */
const MASK = '••••';
const maskId = v => (v ? MASK + String(v).replace(/\s/g, '').slice(-4) : '');
/** Removes identifier fields that still hold a masked value, so saving a form never writes the mask over the real value. */
function stripMasked(body) {
  for (const k of Object.keys(ENC)) if (typeof body[k] === 'string' && body[k].includes(MASK)) delete body[k];
  return body;
}

/**
 * MongoDB employee → the page's shape, limited to what this viewer may see.
 * maskIds: Aadhaar, PAN, bank account, PF, UAN, ESI and insurance numbers show only their last four characters
 * (bulk responses; the full value comes from GET /api/employees/:id, which is audit-logged).
 */
function toClient(emp, level, { managerName = '—', linkedUser, maskIds = false } = {}) {
  const e = emp.toObject ? emp.toObject({ flattenMaps: true }) : emp;
  const out = { id: e.employeeId, doj: isoDate(e.dateOfJoining), j: monYear(isoDate(e.dateOfJoining)), mgr: managerName || '—' };
  for (const [k, p] of Object.entries(PLAIN)) out[k] = get(e, p) ?? '';
  for (const [k, p] of Object.entries(ENC)) out[k] = maskIds ? maskId(decrypt(get(e, p))) : decrypt(get(e, p));
  for (const [k, def] of Object.entries(ROWS)) {
    out[k] = (e[def.path] || []).map(r => Object.fromEntries(Object.entries(def.map).map(([ck, mk]) => [ck, r[mk] || ''])));
  }
  const em0 = out.emerg[0];
  out.ec = em0 ? em0.name + (em0.rel ? ` (${em0.rel.toLowerCase()})` : '') : '';
  out.ecPhone = em0 ? em0.phone || '' : '';
  // HR-021: removed notes are kept in the record but not shown; earlier texts of an edited note come along as versions
  out.notes = (e.hrNotes || []).filter(n => !n.deletedAt).map(n => ({ nid: String(n._id), date: isoDate(n.date), by: n.byName || '', text: n.text, editedBy: n.editedByName || '', editedAt: n.editedAt ? new Date(n.editedAt).toISOString() : '', versions: (n.versions || []).map(v => ({ text: v.text, by: v.byName || '', at: v.at ? new Date(v.at).toISOString() : '' })) }));
  out.leaveOv = e.leaveOverrides || {};
  out.sal = e.salaryStructure || undefined;
  out.rehire = e.rehireEligible || '';
  out.photo = e.photo || '';
  out.probMonths = e.probationMonths ?? 6;
  out.notice = e.noticeDays ?? 30;
  out.ctc = e.ctc || 0;
  out.isActive = e.isActive !== false;
  out.deactivationReason = e.deactivationReason || '';
  if (linkedUser !== undefined) out.linkedUser = linkedUser;
  if (!out.probEnd) delete out.probEnd;
  const allowed = new Set(VISIBLE[level] || PUBLIC);
  return Object.fromEntries(Object.entries(out).filter(([k, v]) => allowed.has(k) && v !== undefined));
}

/**
 * Checks the fields sent by the page and turns them into MongoDB updates.
 * `body` uses the page's field names. Only known fields are read; anything else is ignored.
 * Returns { errors: [[field, message]], set: { path: value }, values: { clientKey: cleanValue } }.
 * Uniqueness (email, mobile, PAN, Aadhaar) and the manager are checked by the controller.
 */
function validateEmployee(body, { current = null, masters, isCreate = false }) {
  const errors = [], set = {}, values = {};
  const has = k => Object.prototype.hasOwnProperty.call(body, k) && body[k] !== undefined && body[k] !== null;
  const err = (k, m) => errors.push([k, m]);
  const cur = current ? toClient(current, 'hr') : {};

  // required on create
  if (isCreate) for (const k of ['name', 'des', 'dep', 'loc', 'doj']) if (!has(k) || !clean(body[k])) err(k, `${LABEL[k]} is required`);

  const take = (k, max = 200, multiline = false) => { if (!has(k)) return undefined; const v = clean(body[k], max, multiline); values[k] = v; return v; };

  let v;
  if ((v = take('name', 100)) !== undefined) { if (v.length < 2) err('name', 'Enter the full name'); else set.name = v; }
  if ((v = take('des', 80)) !== undefined && v) { if (!masters.designations.includes(v) && v !== cur.des) err('des', `Unknown designation “${v}”`); else set.designation = v; }
  if ((v = take('dep', 60)) !== undefined && v) { if (!masters.departments.includes(v) && v !== cur.dep) err('dep', `Unknown department “${v}”`); else set.department = v; }
  if ((v = take('loc', 80)) !== undefined && v) { if (!masters.offices.includes(v) && v !== cur.loc) err('loc', `Unknown office “${v}”`); else set.office = v; }
  if ((v = take('doj', 10)) !== undefined && v) { if (!validDate(v)) err('doj', 'Date of joining must be a date (YYYY-MM-DD)'); else set.dateOfJoining = new Date(v + 'T00:00:00Z'); }
  if ((v = take('st', 20)) !== undefined && v) {
    if (!STATUSES.includes(v)) err('st', 'Unknown status');
    else if (v === 'Exited' && cur.st !== 'Exited') err('st', 'Use the Exit form to mark someone as exited');
    else if (v !== 'Exited' && cur.st === 'Exited') err('st', 'This person has exited. Their status cannot be changed here.');
    else set.status = v;
  }
  if ((v = take('email', 254)) !== undefined) { if (v && !RX.email.test(v)) err('email', 'That email doesn’t look right, e.g. name@yourcompany.in'); else set.workEmail = v ? v.toLowerCase() : undefined; }
  if ((v = take('phone', 20)) !== undefined) { if (v && !mobileOk(v)) err('phone', 'Enter a 10-digit Indian mobile number'); else set.phone = v; }
  if ((v = take('type', 20)) !== undefined && v) { if (!EMPLOYMENT_TYPES.includes(v)) err('type', `Unknown employment type “${v}”`); else set.employmentType = v; }
  if ((v = take('grade', 3)) !== undefined && v) { if (!GRADES.includes(v)) err('grade', `Unknown grade “${v}”`); else set.grade = v; }
  if ((v = take('shift', 10)) !== undefined && v) { if (!masters.shifts.some(s => s.id === v) && v !== cur.shift) err('shift', 'Unknown shift'); else set.shift = v; }
  for (const [k, path, max] of [['probMonths', 'probationMonths', 24], ['notice', 'noticeDays', 180]]) {
    if (has(k) && body[k] !== '') { const n = Number(body[k]); if (!Number.isInteger(n) || n < 0 || n > max) err(k, `${LABEL[k]} must be a whole number from 0 to ${max}`); else { set[path] = n; values[k] = n; } }
  }     
  if ((v = take('endDate', 10)) !== undefined) { if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) err('endDate', 'End date must look like 2027-06-30'); else set.contractEnd = v || undefined; }
  if ((v = take('probEnd', 8)) !== undefined) { if (v && !RX.monYear.test(v)) err('probEnd', 'Probation end must look like “Mar 2027”'); else set.probationEnd = v || undefined; }
  if (has('ctc') && body.ctc !== '') { const n = Number(body.ctc); if (!(n >= 0) || n > 1e9) err('ctc', 'Annual CTC must be a positive amount'); else { set.ctc = n; values.ctc = n; } }

  // personal
  if ((v = take('dob', 10)) !== undefined) {
    if (v && !validDate(v)) err('dob', 'Date of birth must be a date');
    else if (v && +v.slice(0, 4) > new Date().getFullYear() - 18) err('dob', 'The employee must be at least 18');
    else set['personal.dob'] = v;
  }
  if ((v = take('gender', 20)) !== undefined) { if (!GENDERS.includes(v)) err('gender', 'Unknown gender'); else set['personal.gender'] = v; }
  if ((v = take('blood', 3)) !== undefined) { if (!BLOOD.includes(v)) err('blood', 'Unknown blood group'); else set['personal.bloodGroup'] = v; }
  if ((v = take('marital', 20)) !== undefined) { if (!MARITAL.includes(v)) err('marital', 'Unknown marital status'); else set['personal.maritalStatus'] = v; }
  if ((v = take('aadhaar', 20)) !== undefined) {
    const d = digits(v), masked = /^X{4}\s?X{4}\s?\d{4}$/i.test(v);
    if (v && !(d.length === 12 || masked)) err('aadhaar', 'Aadhaar is 12 digits');
    else { set['personal.aadhaar'] = encrypt(masked ? v.toUpperCase() : d ? d.replace(/(\d{4})(\d{4})(\d{4})/, '$1 $2 $3') : ''); set.aadhaarHash = d.length === 12 ? blindIndex('aadhaar:' + d) : undefined; values.aadhaarDigits = d.length === 12 ? d : ''; }
  }
  if ((v = take('pan', 10)) !== undefined) { const p = squash(v); if (p && !RX.pan.test(p)) err('pan', 'PAN is 10 characters, like ABCDE1234F'); else { set['personal.pan'] = encrypt(p); set.panHash = p ? blindIndex('pan:' + p) : undefined; values.pan = p; } }
  if ((v = take('pemail', 254)) !== undefined) { if (v && !RX.email.test(v)) err('pemail', 'That email doesn’t look right'); else set['personal.personalEmail'] = v.toLowerCase(); }
  if ((v = take('alt', 20)) !== undefined) { if (v && !mobileOk(v)) err('alt', 'Enter a 10-digit Indian mobile number'); else set['personal.altMobile'] = v; }
  if ((v = take('addr', 500, true)) !== undefined) set['personal.currentAddress'] = v;
  if ((v = take('paddr', 500, true)) !== undefined) set['personal.permanentAddress'] = v;

  // bank & statutory
  if ((v = take('bankName', 80)) !== undefined) set['bank.bankName'] = v;
  if ((v = take('accHolder', 100)) !== undefined) set['bank.accountHolder'] = v;
  if ((v = take('bank', 30)) !== undefined) {
    const a = squash(v);
    if (a && !RX.acct.test(a)) err('bank', 'Account number should be 9 to 18 digits');
    else if (a && has('bank2') && squash(body.bank2) !== a) err('bank2', 'The two account numbers don’t match');
    else if (a && !clean(has('accHolder') ? body.accHolder : cur.accHolder)) err('accHolder', 'Add the account holder’s name');
    else { set['bank.accountNumber'] = encrypt(a); values.bank = a; }
  }
  if ((v = take('ifsc', 11)) !== undefined) { const f = squash(v); if (f && !RX.ifsc.test(f)) err('ifsc', 'IFSC is 11 characters, like HDFC0001234'); else set['bank.ifsc'] = f; }
  if ((v = take('uan', 20)) !== undefined) { const u = squash(v); if (u && !RX.uan.test(u)) err('uan', 'UAN is 12 digits'); else set['bank.uan'] = encrypt(u); }
  if ((v = take('pfNo', 30)) !== undefined) set['bank.pfNumber'] = encrypt(v);
  if ((v = take('esi', 20)) !== undefined) set['bank.esiNumber'] = encrypt(v);
  if ((v = take('ins', 40)) !== undefined) set['bank.healthInsuranceNumber'] = encrypt(v);

  // rows (family, emergency, education, experience)
  if (!has('emerg') && (has('ec') || has('ecPhone'))) {
    const t = clean(body.ec, 140), m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(t);
    body = { ...body, emerg: t || clean(body.ecPhone) ? [{ name: m ? m[1] : t, rel: m ? m[2].replace(/^./, c => c.toUpperCase()) : '', phone: body.ecPhone }] : [] };
    const rest = (current && current.emergencyContacts ? current.emergencyContacts.slice(1) : []).map(r => ({ name: r.name, rel: r.relation, phone: r.phone }));
    body.emerg = [...body.emerg, ...rest];
  }
  for (const [k, def] of Object.entries(ROWS)) {
    if (!has(k)) continue;
    if (!Array.isArray(body[k])) { err(k, `${LABEL[k]} must be a list`); continue; }
    if (body[k].length > def.max) { err(k, `At most ${def.max} rows in ${LABEL[k]}`); continue; }
    const rows = [];
    body[k].forEach((r, i) => {
      if (!r || typeof r !== 'object') return;
      const row = Object.fromEntries(Object.entries(def.map).map(([ck, mk]) => [mk, clean(r[ck], mk === 'institution' || mk === 'company' ? 160 : 120)]));
      if (!Object.values(row).some(Boolean)) return;
      if (row.dob && !validDate(row.dob)) err(k, `Row ${i + 1}: date of birth must be a date`);
      if (row.phone && !/^[+\d\s()-]{6,20}$/.test(row.phone)) err(k, `Row ${i + 1}: phone number looks wrong`);
      if (row.year && !/^\d{4}$/.test(row.year)) err(k, `Row ${i + 1}: year must be 4 digits`);
      if ((row.from && !RX.month.test(row.from)) || (row.to && !RX.month.test(row.to))) err(k, `Row ${i + 1}: use YYYY-MM for From and To`);
      if (row.from && row.to && row.to < row.from) err(k, `Row ${i + 1}: “To” is before “From”`);
      if (!row.name && (k === 'family' || k === 'emerg')) err(k, `Row ${i + 1}: name is required`);
      rows.push(row);
    });
    set[def.path] = rows;
    values[k] = rows;
  }
  return { errors, set, values };
}

module.exports = {
  maskId, stripMasked,
  RX, MON, digits, squash, clean, mobileOk, validDate, isoDate, monYear, todayISO,
  PLAIN, ENC, ROWS, JOB_FIELDS, LABEL, VISIBLE, toClient, validateEmployee,
};
