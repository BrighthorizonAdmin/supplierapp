// Letter templates (Employees > Documents > Templates). Each template turns a few form values into a
// print-ready HTML letter that opens in a new tab, where it can be printed or saved as PDF.
import { esc } from './docs.js';

export const COMPANY = { name: 'Bhave Technologies Private Limited', short: 'Bhave Technologies', city: 'Hyderabad' };

// offer letter defaults, taken from the current internship offer letter
export const OFFER_DEFAULTS = {
  position: 'Full Stack Developer Intern', dept: 'Technical Team', reportTo: 'Sowmya G (Technical Lead)',
  location: 'Bhave Technologies, Hyderabad', stipend: 16000, confirmed: 18000
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ord = n => n + ((n % 100 >= 11 && n % 100 <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));
// 2026-10-26 -> "26<sup>th</sup> October 2026"
export const letterDate = iso => { const [y, m, d] = iso.split('-').map(Number); const o = ord(d); return `${d}<sup>${o.slice(-2)}</sup> ${MONTHS[m - 1]} ${y}`; };
const money = n => Number(n || 0).toLocaleString('en-IN');

// whole months between two dates, or weeks / days when shorter than a month
export function durationLabel(start, end) {
  const [sy, sm, sd] = start.split('-').map(Number), [ey, em, ed] = end.split('-').map(Number);
  let months = (ey - sy) * 12 + (em - sm); if (ed < sd) months--;
  if (months >= 1) return `${months} Month${months === 1 ? '' : 's'}`;
  const days = Math.round((new Date(end) - new Date(start)) / 864e5);
  return days >= 7 && days % 7 === 0 ? `${days / 7} Week${days === 7 ? '' : 's'}` : `${days} Day${days === 1 ? '' : 's'}`;
}

const LOGO = `<div class="logo"><svg width="37" height="48" viewBox="0 0 41 53" aria-hidden="true"><path d="M0 0H26.5A12.1 12.1 0 0 1 26.5 24.2H20L13.6 28.8Z" fill="#4a9fdb"/><path d="M15.9 22.7H25.75A15.15 15.15 0 0 1 25.75 53H2.3Z" fill="#25225e"/></svg><div><div class="lw">BHAVE</div><div class="lt">TECHNOLOGIES</div></div></div>`;

export function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page{size:A4;margin:18mm 20mm}
body{font:14.5px/1.55 Calibri,Carlito,'Segoe UI',Arial,sans-serif;color:#111;max-width:720px;margin:32px auto;padding:0 20px}
.logo{display:flex;align-items:flex-start;gap:14px;margin-bottom:34px}.lw{font:700 37px/1 Arial,sans-serif;letter-spacing:13px;color:#25225e;margin-top:-3px}.lt{font:700 10.5px/1 Arial,sans-serif;letter-spacing:8px;color:#4a9fdb;margin-top:9px;padding-left:1px}
ul{margin:10px 0 14px;padding-left:56px}li{margin:1px 0}p{margin:0 0 14px}.meta{display:flex;justify-content:space-between;margin-bottom:18px}
.sign{display:flex;justify-content:space-between;gap:40px;margin-top:40px}.line{border-top:1px solid #999;padding-top:4px;width:280px;font-size:12.5px;color:#555;margin-top:44px}
.np{position:fixed;top:12px;right:12px}.np button{font:600 13px system-ui;padding:8px 14px;border-radius:8px;border:0;background:#25225e;color:#fff;cursor:pointer}
@media print{.np{display:none}body{margin:0;padding:0}}
</style></head><body><div class="np"><button onclick="print()">Print or save as PDF</button></div>${LOGO}${body}</body></html>`;
}

// internship offer letter: d = { name, start, end, issued, position, dept, reportTo, location, stipend, confirmed }
export function offerLetterHTML(d) {
  const first = esc(d.name.trim().split(/\s+/)[0]), c = esc(COMPANY.name);
  const body = `
<div class="meta"><span><b>${esc(d.name.trim())}</b></span><span>Date: ${letterDate(d.issued)}</span></div>
<p>Dear ${first},</p>
<p>We are pleased to extend to you an offer for the position of <b>${esc(d.position)}</b> at <b>${c}</b>. We were impressed by your background and enthusiasm, and we believe this internship will provide you with a valuable opportunity to gain practical experience in a professional environment.</p>
<p>Here are the details of your internship:</p>
<ul>
<li><b>Position:</b> ${esc(d.position)}</li>
<li><b>Department:</b> ${esc(d.dept)}</li>
<li><b>Reporting To:</b> ${esc(d.reportTo)}</li>
<li><b>Duration:</b> ${letterDate(d.start)} to ${letterDate(d.end)}</li>
<li><b>Internship Duration:</b> ${durationLabel(d.start, d.end)}</li>
<li><b>Location:</b> ${esc(d.location)}</li>
<li><b>Probation:</b> Internship will be for ${durationLabel(d.start, d.end).toLowerCase()} and you will be paid ${money(d.stipend)}/ month during the program and after the confirmation you will be paid ${money(d.confirmed)}/month.</li>
</ul>
<p>Please note that the <b>offer of employment</b> will be evaluated after ${durationLabel(d.start, d.end).toLowerCase()} and does not guarantee future employment at ${c}. However, outstanding performance during the internship may be considered favorably for any future openings, subject to business needs.</p>
<p>During the course of your internship, you are expected to follow the policies, procedures, and code of conduct of the organization. A copy of our internship and HR policies will be shared with you upon joining.<br>To confirm your acceptance of this offer, please sign and return a copy of this letter along with the following photo copies of the documents by your joining date:</p>
<ul>
<li>Copies of academic certificates (10th to Degree or Masters)</li>
<li>PAN Card and Aadhar Card</li>
<li>Passport-size photograph</li>
<li>Bank account details (Account Number, Bank Name, IFSC Code, Branch) – for record purposes only</li>
</ul>
<p>We are excited to have you onboard and look forward to your contribution to our team. We are confident that this internship will offer you meaningful learning opportunities and valuable insights into the operations of a dynamic business.<br>Welcome to <b>${c}</b>, and we wish you a productive and enriching internship experience.</p>
<div class="sign"><div><p>Kind Regards,</p><p><i>HR Team</i></p></div><div><div class="line">Accepted by ${esc(d.name.trim())}<br>Signature &amp; date</div></div></div>`;
  return page(`Offer letter · ${d.name.trim()}`, body);
}

// open the letter in a new tab; if pop-ups are blocked, download it instead. Returns the blob URL.
export function openLetter(html, file) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const w = window.open(url, '_blank');
  if (!w) { const a = document.createElement('a'); a.href = url; a.download = file; document.body.appendChild(a); a.click(); a.remove(); }
  return url;
}

// full and final settlement statement: x = the exit record, e = the employee, est = the server's estimate (or null)
export function fnfStatementHTML(x, e, est) {
  const row = (a, v, b) => `<tr${b ? ' class="tot"' : ''}><td>${esc(a)}</td><td class="r">₹${money(v)}</td></tr>`;
  const lines = est && est.lines ? est.lines : [];
  const today = new Date(); const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const fnf = x.fnf || {};
  const body = `<style>table.st{width:100%;border-collapse:collapse;margin:8px 0 18px}table.st td{padding:7px 4px;border-bottom:1px solid #ddd}table.st .r{text-align:right;font-variant-numeric:tabular-nums}table.st tr.tot td{font-weight:700;border-top:2px solid #25225e;border-bottom:0}.kv td{padding:3px 12px 3px 0}h2{font:700 19px Arial,sans-serif;color:#25225e;margin:0 0 14px}</style>
<div class="meta"><span></span><span>Date: ${letterDate(iso)}</span></div>
<h2>Full and Final Settlement Statement</h2>
<table class="kv"><tr><td>Employee</td><td><b>${esc(x.name)}</b>${e.id ? ` (${esc(e.id)})` : ''}</td></tr><tr><td>Designation</td><td>${esc(x.des || e.des || '')}</td></tr><tr><td>Department</td><td>${esc(x.dep || e.dep || '')}</td></tr>${e.doj ? `<tr><td>Date of joining</td><td>${letterDate(e.doj)}</td></tr>` : ''}${x.lwd ? `<tr><td>Last working day</td><td>${letterDate(x.lwd)}</td></tr>` : ''}<tr><td>Separation</td><td>${esc(x.type || 'Resignation')}</td></tr></table>
${lines.length ? `<table class="st"><tr><td><b>Component</b></td><td class="r"><b>Amount</b></td></tr>${lines.map(([a, v]) => row(a, v)).join('')}${row('Calculated total', est.total, true)}</table>` : ''}
<table class="st">${fnf.amt || (est && est.total) ? row('Net settlement payable', fnf.amt || est.total, true) : '<tr class="tot"><td>Net settlement payable</td><td class="r">To be confirmed by HR</td></tr>'}</table>
<p>Status: <b>${esc(fnf.status || 'Not started')}</b>.${est && est.note ? ` ${esc(est.note)}` : ''}</p>
<p>I confirm that I have received the above amount in full and final settlement of all my dues from ${esc(COMPANY.name)}, and that I have no further claims against the company.</p>
<div class="sign"><div><p>For ${esc(COMPANY.name)}</p><div class="line">Authorised signatory (HR)</div></div><div><div class="line">${esc(x.name)}<br>Signature &amp; date</div></div></div>`;
  return page(`Full and final settlement · ${x.name}`, body);
}
