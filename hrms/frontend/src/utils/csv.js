// Download rows as a CSV file (Excel-friendly), built from data already on screen.
// (Server-side downloads such as the bank file, payroll register and backup are audit-logged by the server.)
/** Saves rows as a CSV file. A file with only the header row (nothing to export) is not saved: returns false. */
export function downloadCSV(name, rows) {
  if (!rows || rows.length < 2) { return false; }
  const csv = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  return true;
}
