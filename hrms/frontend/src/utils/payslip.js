import { saveResponse } from './docs.js';
import { getDB } from '../store/store.js';
import { fmtMY, inr } from './format.js';
import { payrollApi } from '../api/services.js';
import { mapSlip } from '../store/sync.js';

// Company details shown on payslips.
// shown only until the server sends the company details from payroll settings (HR-082); no GSTIN is assumed
export const COMPANY = { name: 'BUVVAS', city: 'Hyderabad, Telangana', gstin: '' }; // the company is BUVVAS; Buvvas One is only the app's name

// months whose salaries are marked paid for the signed-in person (only these payslips are released to them)
export const paidRuns = () => (getDB().myPayslips || []).map(p => p.month);

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** A payslip from the server (GET /api/payroll/payslips/:month/:employeeId), in the screens' shape plus its header details. */
export async function fetchPayslip(ym, empId) {
  const { item } = await payrollApi.payslip(ym, empId);
  return { ...mapSlip(item), status: item.status, paidOn: item.paidOn, bank: item.bank, pan: item.pan, month: item.month, company: item.company || COMPANY };
}

/** Printable HTML payslip built from the server's figures. */
export function downloadSlip(s, ym) {
  const co = s.company || COMPANY; // HR-082: company details from payroll settings
  const mon = fmtMY(ym), rows = r => r.map(([a, b]) => `<tr><td>${esc(a)}</td><td class="r">${inr(b)}</td></tr>`).join('');
  const draft = s.status !== 'Paid' ? `<p><b>${esc(s.status || 'Draft')}</b> · not yet released to the employee</p>` : '';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Payslip ${mon} · ${esc(s.name)}</title><style>body{font:14px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;color:#222}h1{font-size:20px;margin:0}h3{margin:22px 0 4px}table{width:100%;border-collapse:collapse}td{padding:6px 0;border-bottom:1px solid #eee}.r{text-align:right}.t td{font-weight:600}.net{margin-top:20px;padding:12px 14px;background:#eef4ff;border-radius:8px;display:flex;justify-content:space-between;font-weight:600}small{color:#777}@media print{.np{display:none}}</style></head><body><h1>${esc(co.name)} · Payslip for ${mon}</h1>${[co.address, co.city, co.gstin && 'GSTIN ' + co.gstin, co.pan && 'PAN ' + co.pan, co.tan && 'TAN ' + co.tan].filter(Boolean).length ? `<p><small>${esc([co.address, co.city, co.gstin && 'GSTIN ' + co.gstin, co.pan && 'PAN ' + co.pan, co.tan && 'TAN ' + co.tan].filter(Boolean).join(' · '))}</small></p>` : ''}${draft}<p>${esc(s.name)} · ${esc(s.empId)} · ${esc(s.des)}, ${esc(s.dep)}<br>Paid days ${s.days} of ${s.dim}${s.bank && s.bank.account ? ` · ${esc(s.bank.bankName)} ${esc(s.bank.account)}` : ''}</p><h3>Earnings</h3><table>${rows(s.earn)}<tr class="t"><td>Total earnings</td><td class="r">${inr(s.g)}</td></tr></table><h3>Deductions</h3><table>${rows(s.ded)}<tr class="t"><td>Total deductions</td><td class="r">${inr(s.g - s.net)}</td></tr></table><div class="net"><span>Net pay</span><span>${inr(s.net)}</span></div>${s.notes.length ? `<p><small>${s.notes.map(esc).join('<br>')}</small></p>` : ''}<p><small>Computer-generated statement from Buvvas One payroll.</small></p><p class="np"><button onclick="print()">Print or save as PDF</button></p></body></html>`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' })); a.download = `Payslip-${ym}-${String(s.name).replace(/\W+/g, '-')}.html`; document.body.appendChild(a); a.click(); a.remove();
}

/** Fetches a payslip (the server checks who may see it) and downloads it. */
// HRM-011: the PDF made by the server (same figures as the payslip page); returns the file name
export async function downloadPayslip(empId, ym) { return saveResponse(await payrollApi.payslipPdf(ym, empId)); }
