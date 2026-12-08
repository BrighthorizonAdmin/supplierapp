import { getDB, getUser } from '../store/store.js';
import { empByName, payslipFor, isHR } from './hr.js';
import { fmtMY, inr } from './format.js';

// Company details shown on payslips (the mockup's own figures: GST returns page).
export const COMPANY = { name: 'Buvvas One', city: 'Hyderabad, Telangana', gstin: '36AAGCB7712M1Z5' };

// months whose salaries are marked paid: only these payslips are released to employees
export const paidRuns = () => getDB().payruns.filter(r => r.step >= 5).map(r => r.ym).sort().reverse();

// who may open which payslip: HR and Admin any processed month; everyone else only their own released payslips
export function canSeePayslip(name, ym) {
  const run = getDB().payruns.find(r => r.ym === ym); if (!run) return false;
  if (isHR()) return true;
  return name === getUser().name && run.step >= 5;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Same printable HTML file the original downloadPayslip() produced.
export function downloadPayslip(n, ym) {
  const e = empByName(n) || { id: '—', des: '', dep: '' }, s = payslipFor(n, ym), mon = fmtMY(ym);
  const rows = r => r.map(([a, b]) => `<tr><td>${a}</td><td class="r">${inr(b)}</td></tr>`).join('');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Payslip ${mon} · ${esc(n)}</title><style>body{font:14px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;color:#222}h1{font-size:20px;margin:0}h3{margin:22px 0 4px}table{width:100%;border-collapse:collapse}td{padding:6px 0;border-bottom:1px solid #eee}.r{text-align:right}.t td{font-weight:600}.net{margin-top:20px;padding:12px 14px;background:#eef4ff;border-radius:8px;display:flex;justify-content:space-between;font-weight:600}small{color:#777}@media print{.np{display:none}}</style></head><body><h1>Buvvas One · Payslip for ${mon}</h1><p>${esc(n)} · ${esc(e.id)} · ${esc(e.des)}, ${esc(e.dep)}</p><h3>Earnings</h3><table>${rows(s.earn)}<tr class="t"><td>Gross</td><td class="r">${inr(s.g)}</td></tr></table><h3>Deductions</h3><table>${rows(s.ded)}<tr class="t"><td>Total deductions</td><td class="r">${inr(s.g - s.net)}</td></tr></table><div class="net"><span>Net pay</span><span>${inr(s.net)}</span></div><p><small>Sample payslip from the Buvvas One mockup. Figures are illustrative.</small></p><p class="np"><button onclick="print()">Print or save as PDF</button></p></body></html>`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' })); a.download = `Payslip-${ym}-${n.replace(/\W+/g, '-')}.html`; document.body.appendChild(a); a.click(); a.remove();
}
