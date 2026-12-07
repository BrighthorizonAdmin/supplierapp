import { getDB, update, audit, stamp, restoreData } from '../store/store.js';
import { DEPTS, EMP_TYPES, GRADE_LIST, LOCS, MON, TODAY } from '../data/constants.js';
import { empNames, histAdd } from './hr.js';
import { downloadCSV } from './csv.js';
import { setUiKey, toast } from './ui.js';

export const IMP_COLS = ['Name', 'Designation', 'Department', 'Reports to', 'Location', 'Joined', 'Email', 'Phone', 'Employment type', 'Grade'];
const GRADES = { Director: 'M5', 'Sales Manager': 'M3', 'Engineering Lead': 'M3', 'Finance & Admin Manager': 'M3', 'HR Manager': 'M3', 'Support Lead': 'M2', 'Sr. Sales Executive': 'E3', 'Software Developer': 'E3', 'Sales Executive': 'E2', 'Support Engineer': 'E1', 'Accounts Executive': 'E1' };

export function parseCSV(text) { const rows = []; let row = [], cur = '', q = false; text = text.replace(/^﻿/, ''); for (let i = 0; i < text.length; i++) { const ch = text[i]; if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; } else cur += ch; } if (cur || row.length) { row.push(cur); rows.push(row); } return rows.filter(r => r.some(c => c.trim())); }

// check every row before anything is saved
export function validateImport(text) {
  const DB = getDB();
  const rows = parseCSV(text); if (!rows.length) return { error: 'The file is empty.' };
  const hdr = rows[0].map(h => h.trim().toLowerCase()), idx = c => hdr.indexOf(c.toLowerCase());
  const miss = ['Name', 'Designation', 'Department', 'Location', 'Joined'].filter(c => idx(c) < 0); if (miss.length) return { error: 'Missing columns: ' + miss.join(', ') };
  const names = rows.slice(1).map(r => (r[idx('Name')] || '').trim()), seen = {};
  return { rows: rows.slice(1).map(r => {
    const g = c => idx(c) >= 0 ? (r[idx(c)] || '').trim() : '';
    const d = { name: g('Name'), des: g('Designation'), dep: g('Department'), mgr: g('Reports to') || '—', loc: g('Location'), doj: g('Joined'), email: g('Email'), phone: g('Phone'), type: g('Employment type') || 'Full-time', grade: g('Grade') || GRADES[g('Designation')] || 'E1' }; const err = [];
    if (!d.name) err.push('name is empty'); if (!d.des) err.push('designation is empty');
    if (!DEPTS.includes(d.dep)) err.push(`unknown department “${d.dep}”`); if (!LOCS.includes(d.loc)) err.push(`unknown location “${d.loc}”`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.doj)) err.push('joined must be YYYY-MM-DD');
    if (d.mgr !== '—' && !empNames().includes(d.mgr) && !names.includes(d.mgr)) err.push(`manager “${d.mgr}” not found`);
    if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) err.push('email looks wrong');
    if (!EMP_TYPES.includes(d.type)) err.push(`unknown employment type “${d.type}”`); if (!GRADE_LIST.includes(d.grade)) err.push(`unknown grade “${d.grade}”`);
    if (d.name && (DB.emp.some(e => e.name.toLowerCase() === d.name.toLowerCase()) || seen[d.name.toLowerCase()])) err.push('duplicate name'); seen[d.name.toLowerCase()] = 1;
    if (d.email && DB.emp.some(e => (e.email || '').toLowerCase() === d.email.toLowerCase())) err.push('email already used');
    return { d, err };
  }) };
}

// read a chosen file as text, then clear the input so the same file can be chosen again
export const readFile = (input, cb) => { const f = input.files && input.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => cb(f, String(rd.result)); rd.readAsText(f); input.value = ''; };

export const impTemplate = () => downloadCSV('employee-import-template.csv', [IMP_COLS, ['Sample Person', 'Sales Executive', 'Sales', 'Sanjay Rao', 'Hyderabad', '2026-12-01', 'sample.person@yourcompany.in', '+91 90000 00000', 'Full-time', 'E2']]);
export function impRun(imp) {
  const ok = imp.res.rows.filter(r => !r.err.length);
  update(db => {
    ok.forEach(({ d }) => { const id = 'BV-' + (++db.seq.emp); const [y, m] = d.doj.split('-').map(Number); db.emp.push({ id, name: d.name, des: d.des, dep: d.dep, mgr: d.mgr, loc: d.loc, doj: d.doj, j: `${MON[m - 1]} ${y}`, st: d.doj > TODAY ? 'Probation' : 'Active', email: d.email || d.name.toLowerCase().replace(/[^a-z]+/g, '.') + '@yourcompany.in', phone: d.phone, ctc: 0, type: d.type, grade: d.grade, ec: '', ecPhone: '', bank: '', ifsc: '', pan: '', uan: '' }); histAdd(db, id, 'Joined', `${d.des} · ${d.dep} · ${d.loc} (imported)`, d.doj); });
    audit(db, 'Data', `Imported ${ok.length} employees from ${imp.file}`);
  });
  setUiKey('imp', null); toast(`${ok.length} employees imported`);
}

export function backup() {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(getDB(), null, 1)], { type: 'application/json' })); a.download = `buvvas-hrms-backup-${TODAY}.json`; document.body.appendChild(a); a.click(); a.remove();
  update(db => { db.settings.lastBackup = stamp(); audit(db, 'Export', `Downloaded full backup buvvas-hrms-backup-${TODAY}.json`); });
  toast('Backup downloaded');
}
// The original also required CRM data (leads) in the file; CRM is not part of this app, so People & HR data is enough.
export const isBackup = b => b && Array.isArray(b.emp) && Array.isArray(b.leaves) && b.seq;
export function doRestore(b) { restoreData(b); update(db => audit(db, 'Data', 'Restored data from a backup file')); return 'Backup restored'; }
