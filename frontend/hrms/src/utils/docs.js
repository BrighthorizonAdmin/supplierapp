import { TODAY } from '../data/constants.js';
import { fmtDY } from './format.js';
// Uploaded files are kept in memory for this browser session only, like the original (no backend).
export const DOCFILES = {};
export const RESTRICTED_CATS = ['Identity & address', 'Payslips & tax'];
export const sizeLabel = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';

// Leave attachments uploaded in this session (kept in memory, like LEAVEFILES in the original).
export const LEAVEFILES = {};
export function dlStored(f, toast) {
  if (!f) { toast('Sample record: no file is stored for it in this mockup'); return; }
  const a = document.createElement('a'); a.href = f.url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); toast('Downloading ' + f.name);
}
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// letter-style HTML download (offer letters, relieving letters), same template as downloadHTML() in the original
export function downloadHTML(file, title, body) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:14px/1.65 system-ui,sans-serif;max-width:680px;margin:40px auto;padding:0 16px;color:#222}h1{font-size:20px;margin:0}h2{font-size:17px;margin:24px 0 8px}.m{color:#666;font-size:12.5px}table{width:100%;border-collapse:collapse;margin:10px 0}td{padding:6px 0;border-bottom:1px solid #eee}small{color:#777}@media print{.np{display:none}}</style></head><body><h1>Buvvas One</h1><div class="m">Hyderabad · ${fmtDY(TODAY)}</div><hr>${body}<p style="margin-top:36px">For Buvvas One<br><b>Lavanya Kumar</b><br>HR Manager</p><p><small>Sample document from the Buvvas One mockup.</small></p><p class="np"><button onclick="print()">Print or save as PDF</button></p></body></html>`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' })); a.download = file; document.body.appendChild(a); a.click(); a.remove();
}
