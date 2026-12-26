/**
 * Values for the exit documents (experience letter, relieving letter, full and final settlement statement), taken from the
 * saved records only: the employee, the exit and its checklist, the saved settlement, and Settings › Payroll › Company.
 * Nothing here works out or changes an amount: the settlement lines are the ones saved with it, grouped for printing.
 */
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const iso = d => (!d ? '' : d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const longDate = d => { const [y, m, dd] = iso(d).split('-').map(Number); return y ? `${dd} ${MON[m - 1]} ${y}` : ''; };
const inr = n => (n < 0 ? '−' : '') + '₹' + Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-IN');

/** Company details for the letterhead (the logo itself is read separately). */
const companyOf = s => {
  const c = (s && s.company) || {};
  return { name: c.name || '', address: c.address || '', city: c.city || '', phone: c.phone || '', email: c.email || '', gstin: c.gstin || '', signatoryName: c.signatoryName || '', signatoryDesignation: c.signatoryDesignation || '' };
};
/** The uploaded logo as a Buffer, or null (the letterhead then uses the company mark). */
const logoOf = s => {
  const l = s && s.company && s.company.logo;
  if (!l || !l.data) return null;
  return Buffer.isBuffer(l.data) ? l.data : l.data.buffer ? Buffer.from(l.data.buffer) : Buffer.from(l.data);
};

const done = (x, re) => !!(x.checklist || []).find(c => re.test(c.t) && c.done);

/** The period the settlement covers: from the first day of the last month (or the joining date, if later) to the last day. */
function period(x, emp) {
  const lwd = iso(x.lastWorkingDay); if (!lwd) return '';
  const first = `${lwd.slice(0, 7)}-01`, doj = iso(emp.dateOfJoining), from = doj > first ? doj : first;
  return `${longDate(from)} to ${longDate(lwd)}`;
}

/** Placeholder values for one exit. */
function dataFor({ x, emp, company, issued, ref }) {
  const f = x.fnf || {}, paid = f.status === 'Paid';
  const all = (x.checklist || []).filter(c => !/Full and final/.test(c.t));
  return {
    'company.name': company.name, 'company.address': company.address, 'company.city': company.city, 'company.phone': company.phone, 'company.email': company.email, 'company.gstin': company.gstin,
    'employee.name': emp.name, 'employee.firstName': String(emp.name || '').trim().split(/\s+/)[0], 'employee.id': emp.employeeId, 'employee.designation': emp.designation || '',
    'employee.department': emp.department || '', 'employee.joined': longDate(emp.dateOfJoining), 'employee.lastDay': longDate(x.lastWorkingDay),
    'exit.type': x.type || '', 'exit.isResignation': x.type === 'Resignation', 'exit.resignationDate': longDate(x.resignationDate),
    'letter.date': longDate(issued), 'letter.ref': ref || '',
    'clearance.handover': done(x, /Handover/), 'clearance.assets': done(x, /assets returned/i), 'clearance.dues': done(x, /Reimbursements/), 'clearance.access': done(x, /access revoked/),
    'clearance.all': all.length > 0 && all.every(c => c.done),
    'settlement.paid': paid, 'settlement.paidOn': paid ? longDate(f.paidAt) : '', 'settlement.status': f.status || 'Not started',
    'settlement.net': f.at ? inr(f.amt) : '', 'settlement.netWords': f.at ? require('./payslipPdf').words(Math.abs(f.amt || 0)) : '',
    'settlement.period': period(x, emp), 'settlement.ref': `${x.exitId}/FNF`,
  };
}

/**
 * The saved settlement grouped for the statement. Lines are the saved [label, amount] pairs (deductions negative); the
 * difference between the saved net amount and the saved lines is HR's adjustment, with HR's reason. Net = the saved amount.
 */
function breakdown(f) {
  const lines = Array.isArray(f.lines) ? f.lines.filter(l => Array.isArray(l) && l.length >= 2) : [];
  const cat = ([label, amt]) => {
    if (/^Salary for /i.test(label)) return 'Salary payable';
    if (/leave encashment/i.test(label)) return 'Leave encashment';
    if (amt > 0 || (amt === 0 && !/asset|recover|loss of pay|balance/i.test(label))) return 'Other earnings';
    if (/\(LN\d+|loan|advance/i.test(label)) return 'Loan recoveries';
    return 'Other recoveries';
  };
  const rows = lines.map(([label, amt]) => ({ label: String(label), amount: Math.round(Number(amt) || 0), category: cat([String(label), Number(amt) || 0]) }));
  const sum = rows.reduce((a, r) => a + r.amount, 0), adj = Math.round((Number(f.amt) || 0) - sum);
  if (adj) rows.push({ label: `Adjustment by HR${f.reason ? `: ${f.reason}` : ''}`, amount: adj, category: adj > 0 ? 'Other earnings' : 'Other recoveries' });
  const EARN = ['Salary payable', 'Leave encashment', 'Other earnings'];
  const earnings = rows.filter(r => EARN.includes(r.category)), deductions = rows.filter(r => !EARN.includes(r.category));
  const totalEarnings = earnings.reduce((a, r) => a + r.amount, 0), totalDeductions = -deductions.reduce((a, r) => a + r.amount, 0);
  return { earnings, deductions, totalEarnings, totalDeductions, net: Math.round(Number(f.amt) || 0) };
}

module.exports = { companyOf, logoOf, dataFor, breakdown, longDate, inr, iso };
