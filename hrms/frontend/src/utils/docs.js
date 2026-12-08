import { TODAY } from '../data/constants.js';
import { fmtDY } from './format.js';
import { getRole, getUser } from '../store/store.js';
// Employee documents are stored on the server and downloaded through the API (downloadDoc).
export const RESTRICTED_CATS = ['Identity & address', 'Payslips & tax'];
export const sizeLabel = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// letter-style HTML download (offer letters, relieving letters), same template as downloadHTML() in the original
export function downloadHTML(file, title, body) {
  const u = getUser(), isLead = ['admin', 'hr'].includes(getRole()); // signed by whoever in HR or Admin prepares it
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:14px/1.65 system-ui,sans-serif;max-width:680px;margin:40px auto;padding:0 16px;color:#222}h1{font-size:20px;margin:0}h2{font-size:17px;margin:24px 0 8px}.m{color:#666;font-size:12.5px}table{width:100%;border-collapse:collapse;margin:10px 0}td{padding:6px 0;border-bottom:1px solid #eee}small{color:#777}@media print{.np{display:none}}</style></head><body><h1>Buvvas One</h1><div class="m">Hyderabad · ${fmtDY(TODAY)}</div><hr>${body}<p style="margin-top:36px">For Buvvas One${isLead ? `<br><b>${esc(u.name)}</b>` : ''}<br>${isLead && u.role ? esc(u.role) : 'Human Resources'}</p><p class="np"><button onclick="print()">Print or save as PDF</button></p></body></html>`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' })); a.download = file; document.body.appendChild(a); a.click(); a.remove();
}

// GET /api/documents/:id/download with the session cookie; the server checks access and audits restricted files
export async function downloadDoc(id, name) {
  const { documentsApi } = await import('../api/services.js');
  return saveResponse(await documentsApi.download(id), name);
}

// Saves a file the API streamed (raw fetch Response) under the name the server gave it
export async function saveResponse(res, name) {
  const cd = res.headers.get('content-disposition') || '';
  const m = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(cd);
  const file = m ? decodeURIComponent(m[1] || m[2]) : name || 'document';
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a'); a.href = url; a.download = file; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return file;
}
