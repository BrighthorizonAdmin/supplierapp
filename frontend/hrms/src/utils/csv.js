import { update, audit } from '../store/store.js';

// Download rows as a CSV file (Excel-friendly), logged in the audit log like the original.
export function downloadCSV(name, rows) {
  update(d => audit(d, 'Export', `Downloaded ${name}`, name));
  const csv = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
