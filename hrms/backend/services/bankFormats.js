/**
 * HR-077: bank upload formats for salary payments, described as data so a new bank needs a template, not code.
 *
 * Where each format comes from (read 12 Dec 2026):
 *   icici-pab-sal  ICICI Bank "File Format for Bulk upload in CIB" (PDF, v3.3) and the bank's own Converter_pab_sal.xlsx
 *   pnb-neft       PNB "User Guide for Corporate Internet Banking Users", section 10 C
 *   union-txt/csv  Union Bank of India "NEFT/RTGS File Upload in TEXT Format" and "BULK NEFT/RTGS UPLOAD IN CSV FORMAT"
 * A published format is still NOT VALIDATED until the bank has accepted a test upload and Admin records it: banks change formats
 * and set up customers differently. Banks without a public layout are listed in NEEDS_SPEC and cannot produce a file. Never guess
 * a layout here: Admin enters it from the document the bank supplies (a custom template).
 *
 * A template: { layout: 'delimited' | 'fixed', delimiter, lineEnd, newline, ext, header: [[cell]], own: [cell], other: [cell], titles }
 *   own / other: the line for an account in the same bank / any other bank. A cell is { text } (fixed) or { field, max, required }.
 */
const ACCOUNT_RX = /^\d{9,18}$/, IFSC_RX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

/** What a column may contain. `who`: 'file' (same on every line), 'person'. */
const FIELDS = {
  mode: ['person', 'Payment type code (NEFT / own bank)'], employeeId: ['person', 'Employee ID'], name: ['person', 'Account holder name'], account: ['person', 'Account number'], ifsc: ['person', 'IFSC'],
  bankName: ['person', 'Bank name'], amount: ['person', 'Amount (1234)'], amount2: ['person', 'Amount with paise (1234.00)'], reference: ['person', 'Transaction reference'], remark: ['person', 'Remark (SALARY + reference)'], serial: ['person', 'Line number'],
  debitAccount: ['file', 'Company account number'], debitIfsc: ['file', 'Company account IFSC'], corporateId: ['file', 'Corporate / client ID'], contactEmail: ['file', 'Company contact email'], contactMobile: ['file', 'Company contact mobile'],
  fileRef: ['file', 'File reference'], fileSeq: ['file', 'File sequence number'], fileRemark: ['file', 'File remark (SALARY + month)'], count: ['file', 'Number of payments'], countPlus1: ['file', 'Number of payments + 1'], total: ['file', 'Total amount'], total2: ['file', 'Total with paise'],
  dateMDY: ['file', 'Payment date MM/DD/YYYY'], dateDMY: ['file', 'Payment date DD/MM/YYYY'], dateYMD: ['file', 'Payment date YYYY-MM-DD'], dateCompact: ['file', 'Payment date DDMMYYYY'],
};
const f = (field, max, required = true) => ({ field, ...(max ? { max } : {}), required }), t = text => ({ text });

const unionPay = [f('mode', 4), f('debitIfsc', 11), f('debitAccount', 24), f('ifsc', 11), f('account', 24), t('INR'), f('amount', 14), f('remark', 140), f('name', 40), f('contactEmail', 80), f('contactMobile', 20)];
const unionHead = [[t('FILEHDR'), f('corporateId', 32), f('fileSeq', 6), t('N'), f('fileRemark', 500)]];
const unionSetup = { debitAccount: { rx: /^\d{9,24}$/, hint: 'Union Bank account number, up to 24 digits' }, debitIfsc: { rx: /^UBIN0[A-Z0-9]{6}$/, hint: 'Starts with UBIN0' }, corporateId: { rx: /^[A-Za-z0-9_-]{1,32}$/, hint: 'Corporate ID used to sign in' }, contactEmail: { rx: /^[^@\s,|]+@[^@\s,|]+\.[^@\s,|]{2,}$/, hint: 'Goes on every line (the bank asks for a user email)' }, contactMobile: { rx: /^\d{10,12}$/, hint: 'Goes on every line' } };

const BUILT_IN = [
  {
    key: 'icici-pab-sal', bank: 'ICICI Bank', name: 'Salary to ICICI and other banks (PAB-SAL)', ifscPrefix: 'ICIC', layout: 'delimited', delimiter: '|', lineEnd: '^', ext: 'txt', codes: { own: 'WIB', other: 'NFT' },
    source: { title: 'ICICI Bank: File Format for Bulk upload in CIB v3.3, and Converter_pab_sal.xlsx', url: 'https://www.icici.bank.in/managed-assets/docs/form-center/File_Format_Bulk_%20Transfers_3.3.pdf', dated: '2018' },
    header: [[t('FHR'), f('countPlus1'), f('dateMDY'), f('fileRef', 30), f('total', 15), t('INR'), f('debitAccount', 12), t('0011')], [t('MDR'), f('debitAccount', 12), t('0011'), f('corporateId'), f('total', 15), t('INR'), f('fileRemark', 30), t('ICIC0000011'), t('WIB')]],
    own: [t('MCW'), f('account', 12), t('0011'), f('name', 32), f('amount', 15), t('INR'), f('remark', 30), t('ICIC0000011'), f('mode', 3)],
    other: [t('MCO'), f('account', 34), t('0011'), f('name', 32), f('amount', 15), t('INR'), f('remark', 30), f('mode', 3), f('ifsc', 11)],
    ownAccount: { rx: /^\d{12}$/, text: 'ICICI account numbers are 12 digits' }, plainText: true, maxRows: 4997,
    setup: { debitAccount: { rx: /^\d{12}$/, hint: '12 digits' }, corporateId: { rx: /^[A-Za-z0-9_.-]{1,40}$/, hint: 'Corporate ID for Corporate Internet Banking' } },
    notes: ['Use the payment date shown; the bank refuses a past date.'],
  },
  {
    key: 'pnb-neft', bank: 'Punjab National Bank', name: 'Bulk NEFT / RTGS / PNB transfer', ifscPrefix: 'PUNB', layout: 'delimited', delimiter: ',', lineEnd: '', ext: 'txt', codes: { own: 'PMT', other: 'NFT' },
    source: { title: 'PNB: User Guide for Corporate Internet Banking Users, section 10 C', url: 'https://pnb.bank.in/downloadprocess.aspx?fid=KG85ufBOuSiBP5F4cmJ2vw%3D%3D', dated: 'Jan 2023' },
    header: [], own: null, other: [f('mode'), f('debitAccount'), f('amount'), t('INR'), f('account'), f('ifsc'), f('remark')], plainText: true,
    setup: { debitAccount: { rx: /^\d{9,18}$/, hint: 'PNB account number' } },
    notes: ['Every employee must first be added as a beneficiary in PNB Corporate Internet Banking.', 'The guide does not state field lengths or a limit on lines: ask the bank.'],
  },
  {
    key: 'union-txt', bank: 'Union Bank of India', name: 'Bulk NEFT (text file)', ifscPrefix: 'UBIN', layout: 'delimited', delimiter: '|', lineEnd: '', ext: 'txt', codes: { own: 'NEFT', other: 'NEFT' },
    source: { title: 'Union Bank of India: NEFT/RTGS File Upload in TEXT Format', url: 'https://www.unionbankonline.bank.in/InternetBankingProductDemos/Sample%20NEFT%20Format_txt%20File.pdf', dated: 'Jun 2018' },
    header: unionHead, own: null, other: unionPay, plainText: true, maxBytes: 2097152, setup: unionSetup,
    notes: ['Accounts in Union Bank itself are also sent as NEFT: the document covers only NEFT and RTGS. Confirm this with the bank.'],
  },
  {
    key: 'union-csv', bank: 'Union Bank of India', name: 'Bulk NEFT (CSV file)', ifscPrefix: 'UBIN', layout: 'delimited', delimiter: ',', lineEnd: '', ext: 'csv', codes: { own: 'NEFT', other: 'NEFT' },
    source: { title: 'Union Bank of India: BULK NEFT/RTGS UPLOAD IN CSV FORMAT', url: 'https://www.unionbankonline.bank.in/InternetBankingProductDemos/BULK_NEFT_RTGS_DEMO/NEFTRTGS_format_CSV.pdf', dated: 'Feb 2014' },
    header: unionHead, own: null, other: unionPay, plainText: true, maxBytes: 2097152, setup: unionSetup,
    notes: ['This document is from 2014; the text format is newer. Confirm this with the bank.', 'Do not open and save the file in Excel: long account numbers are damaged.'],
  },
  {
    key: 'generic', bank: 'Any bank', name: 'Plain list (not a bank upload format)', generic: true, layout: 'delimited', delimiter: ',', lineEnd: '', ext: 'csv', bom: true, quote: true, codes: { own: 'NEFT', other: 'NEFT' },
    source: { title: 'Made by this app for manual entry or checking', url: '', dated: '' }, header: [], titles: true, own: null,
    other: [f('employeeId'), f('name'), f('account'), f('ifsc'), f('bankName', 0, false), f('amount'), f('reference')], setup: {}, notes: ['Will not upload to a bank portal as it is.'],
  },
];

/** Commonly used banks whose upload layout is not published. They are offered, but cannot make a file until Admin enters the bank's layout. */
const NEEDS_SPEC = [
  ['HDFC Bank', 'HDFC', 'Layout is given to ENet / CBX customers. The bank also creates a salary client code first.'], ['State Bank of India', 'SBIN', 'File mode is confirmed by SBI; the columns are set in File Configuration in Corporate Internet Banking.'],
  ['Axis Bank', 'UTIB', 'Axis uses a format agreed with each customer.'], ['Kotak Mahindra Bank', 'KKBK', 'Kotak offers customised upload formats.'], ['Bank of Baroda', 'BARB', 'No layout published.'], ['Canara Bank', 'CNRB', 'No layout published.'],
  ['Yes Bank', 'YESB', 'Text or Excel, dates DD/MM/YYYY; the template is inside Corporate Net Banking.'], ['IndusInd Bank', 'INDB', 'A "Bulk NEFT/RTGS Upload Format" is on the bank\'s corporate form centre; it could not be opened to check.'], ['IDFC FIRST Bank', 'IDFB', 'No layout published.'],
].map(([bank, ifscPrefix, note]) => ({ bank, ifscPrefix, note }));

const pad2 = n => String(n).padStart(2, '0');
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** Letters, digits and spaces only: accents are dropped, anything else becomes a space. Bank files are plain text. */
const plain = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Problems with one person's payment for this template. `errors` stop the payment; `warnings` are shown. */
function checkPerson(tpl, p) {
  const errors = [], warnings = [], own = isOwn(tpl, p);
  if (!p.account) errors.push('No account number'); else if (!ACCOUNT_RX.test(p.account)) errors.push('Account number must be 9 to 18 digits'); else if (/^(\d)\1+$/.test(p.account)) errors.push('Account number is one digit repeated');
  else if (own && tpl.ownAccount && !tpl.ownAccount.rx.test(p.account)) errors.push(tpl.ownAccount.text);
  if (!p.ifsc) errors.push('No IFSC'); else if (!IFSC_RX.test(p.ifsc)) errors.push('IFSC must be 11 characters, like HDFC0001234');
  if (!Number.isInteger(p.amount) || p.amount <= 0) errors.push('Nothing to pay');
  if (!p.name) errors.push('No account holder name');
  const line = own && tpl.own ? tpl.own : tpl.other, usesBank = line.some(c => c.field === 'bankName' && c.required);
  if (!p.bankName) (usesBank ? errors : warnings).push('No bank name');
  if (!p.holderGiven) warnings.push('No account holder name: the employee name is used');
  const nm = line.find(c => c.field === 'name');
  if (nm && p.name) {
    const clean = tpl.plainText ? plain(p.name) : p.name;
    if (!clean) errors.push('The account holder name has no English letters'); else if (clean !== p.name) warnings.push(`Name is sent as "${clean}"`);
    if (nm.max && clean.length > nm.max) warnings.push(`Name is cut to ${nm.max} characters`);
  }
  for (const c of line) if (c.max && ['account', 'amount', 'amount2'].includes(c.field)) { const v = c.field === 'account' ? p.account : amountText(p.amount, c.field === 'amount2'); if (v && v.length > c.max) errors.push(`${FIELDS[c.field][1]} is longer than the ${c.max} characters the bank allows`); }
  return { errors, warnings };
}
const isOwn = (tpl, p) => !!tpl.ifscPrefix && String(p.ifsc || '').startsWith(tpl.ifscPrefix);
const amountText = (n, paise) => (paise ? Number(n).toFixed(2) : String(n));

/** Missing or wrong company details for this template: [[field, message]]. */
function checkSetup(tpl, s = {}) {
  return Object.entries(tpl.setup || {}).filter(([k, r]) => !s[k] || (r.rx && !r.rx.test(s[k]))).map(([k, r]) => [k, `${FIELDS[k][1]}: ${s[k] ? 'not valid. ' : ''}${r.hint || 'required'}`]);
}

function value(tpl, cell, file, p) {
  if (cell.text !== undefined) return String(cell.text);
  const d = file.date || '', [y, m, day] = d.split('-'), k = cell.field;
  const v = {
    count: String(file.count), countPlus1: String(file.count + 1), total: amountText(file.total), total2: amountText(file.total, true), fileRef: file.ref, fileSeq: String(file.seq || ''), fileRemark: `SALARY ${MON[+file.month.slice(5, 7) - 1]} ${file.month.slice(0, 4)}`,
    dateMDY: `${m}/${day}/${y}`, dateDMY: `${day}/${m}/${y}`, dateYMD: d, dateCompact: `${day}${m}${y}`, ...file.setup,
    ...(p ? { mode: isOwn(tpl, p) ? tpl.codes.own : tpl.codes.other, employeeId: p.employeeId, name: p.name, account: p.account, ifsc: p.ifsc, bankName: p.bankName, amount: amountText(p.amount), amount2: amountText(p.amount, true), reference: p.reference, remark: `SALARY ${p.reference}`, serial: String(p.serial) } : {}),
  }[k];
  let s = String(v ?? '');
  if (tpl.plainText && ['name', 'bankName', 'fileRemark', 'remark'].includes(k)) s = plain(s);
  s = s.replace(/[\r\n\t]/g, ' ');
  if (tpl.layout === 'delimited' && !tpl.quote) s = s.split(tpl.delimiter).join(' ');
  if (tpl.lineEnd) s = s.split(tpl.lineEnd).join(' ');
  if (cell.max && s.length > cell.max) {
    // only words may be cut; a cut number or code would pay the wrong amount or the wrong person
    if (!['name', 'bankName', 'remark', 'fileRemark'].includes(k)) throw new Error(`${FIELDS[k][1]} is longer than ${cell.max} characters`);
    if (k === 'remark' && s.slice(0, cell.max).indexOf(p.reference) < 0 && p.reference.length <= cell.max) s = p.reference;
    s = s.slice(0, cell.max).trim();
  }
  if (cell.required && !s) throw new Error(`${FIELDS[k][1]} is empty`);
  return s;
}

/** Builds the file text. Throws rather than writing a line the bank could misread. `people` have passed checkPerson. */
function render(tpl, file, people) {
  const q = s => (/^[=+\-@]/.test(s) ? "'" + s : s), line = (cells, p) => {
    const v = cells.map(c => { const s = value(tpl, c, file, p); if (tpl.layout !== 'fixed') return tpl.quote ? (/[",\n]/.test(q(s)) ? `"${q(s).replace(/"/g, '""')}"` : q(s)) : s; const w = c.max; return c.align === 'right' ? s.padStart(w, c.pad || ' ') : s.padEnd(w, c.pad || ' '); });
    return v.join(tpl.layout === 'fixed' ? '' : tpl.delimiter) + (tpl.lineEnd || '');
  };
  const out = [...(tpl.header || []).map(h => line(h)), ...(tpl.titles ? [tpl.other.map(c => c.title || (FIELDS[c.field] || [0, c.text])[1]).join(tpl.delimiter)] : []), ...people.map((p, i) => line(isOwn(tpl, p) && tpl.own ? tpl.own : tpl.other, { ...p, serial: i + 1 }))];
  const text = (tpl.bom ? '\ufeff' : '') + out.join('\r\n') + '\r\n';
  if (tpl.maxBytes && Buffer.byteLength(text) > tpl.maxBytes) throw new Error(`The file is larger than the ${Math.round(tpl.maxBytes / 1048576)} MB the bank accepts`);
  return text;
}

/** A custom template from Admin's form: only known fields and plain settings, nothing is executed. Returns { value, errors }. */
function readCustom(b) {
  const errs = [], str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : ''), v = { layout: b.layout === 'fixed' ? 'fixed' : 'delimited' };
  v.bank = str(b.bank, 60); if (v.bank.length < 3) errs.push(['bank', 'Bank name']);
  v.name = str(b.name, 80); if (v.name.length < 3) errs.push(['name', 'Name of this format']);
  v.ifscPrefix = str(b.ifscPrefix, 4).toUpperCase(); if (!/^[A-Z]{4}$/.test(v.ifscPrefix)) errs.push(['ifscPrefix', 'First four letters of the bank\'s IFSC']);
  v.specTitle = str(b.specTitle, 200); if (v.specTitle.length < 5) errs.push(['specTitle', 'Name and date of the document the bank gave you']);
  const D = { comma: ',', pipe: '|', semicolon: ';', tab: '\t', caret: '^', tilde: '~', hash: '#' }; if (v.layout === 'delimited') { v.delimiter = D[b.delimiter]; if (!v.delimiter) errs.push(['delimiter', 'Choose what separates the columns']); }
  v.ext = ['txt', 'csv'].includes(b.ext) ? b.ext : ''; if (!v.ext) errs.push(['ext', 'File type: txt or csv']);
  v.titles = b.titles === true; v.codes = { own: str(b.ownCode, 10), other: str(b.otherCode, 10) };
  const cells = (list, where) => (Array.isArray(list) ? list : []).slice(0, 40).map((c, i) => {
    const o = {}, max = c && c.max !== undefined && c.max !== '' ? Number(c.max) : 0;
    if (c && c.field) { if (!Object.hasOwn(FIELDS, c.field)) { errs.push([where, `Column ${i + 1}: unknown field`]); return o; } o.field = c.field; o.required = c.required !== false; if (where === 'header' && FIELDS[c.field][0] === 'person') errs.push([where, `Column ${i + 1}: ${FIELDS[c.field][1]} differs per employee, so it cannot be in the first line`]); } else o.text = str(c && c.text, 60);
    if (max) { if (!(Number.isInteger(max) && max >= 1 && max <= 500)) errs.push([where, `Column ${i + 1}: length 1 to 500`]); else o.max = max; }
    if (v.layout === 'fixed') { if (!o.max) errs.push([where, `Column ${i + 1}: a fixed-width file needs the length`]); o.align = c.align === 'right' ? 'right' : 'left'; o.pad = c.pad === '0' ? '0' : ' '; if (o.text && o.max && o.text.length > o.max) errs.push([where, `Column ${i + 1}: the fixed text is longer than the column`]); }
    else if (o.text && v.delimiter && o.text.includes(v.delimiter)) errs.push([where, `Column ${i + 1}: the text contains the separator`]);
    const title = str(c && c.title, 60); if (title) o.title = v.delimiter ? title.split(v.delimiter).join(' ') : title;
    return o;
  });
  v.other = cells(b.columns, 'columns'); const head = cells(b.header, 'header'); v.header = head.length ? [head] : [];
  const has = k => v.other.some(c => c.field === k);
  if (!has('account')) errs.push(['columns', 'Include the account number']); if (!has('amount') && !has('amount2')) errs.push(['columns', 'Include the amount']);
  if (!has('ifsc')) errs.push(['columns', 'Include the IFSC']); if (has('mode') && !v.codes.other) errs.push(['otherCode', 'The code the bank uses for NEFT']); if (has('mode') && !v.codes.own) errs.push(['ownCode', 'The code for an account in the same bank']);
  return { value: v, errors: errs };
}
/** Company details a custom template needs, from the fields it uses. */
const SETUP_RULES = { debitAccount: { rx: /^\d{9,24}$/, hint: 'Digits only' }, debitIfsc: { rx: IFSC_RX, hint: 'Like HDFC0001234' }, corporateId: { rx: /^[A-Za-z0-9_.-]{1,40}$/, hint: 'Given by the bank' }, contactEmail: unionSetup.contactEmail, contactMobile: unionSetup.contactMobile };
const setupFor = tpl => Object.fromEntries([...new Set([...(tpl.header || []).flat(), ...(tpl.other || [])].map(c => c.field))].filter(k => SETUP_RULES[k]).map(k => [k, SETUP_RULES[k]]));

module.exports = { BUILT_IN, NEEDS_SPEC, FIELDS, ACCOUNT_RX, IFSC_RX, SETUP_RULES, checkPerson, checkSetup, isOwn, render, readCustom, setupFor, plain };
