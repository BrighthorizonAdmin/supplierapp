// The employee import template. Checking and importing the file is done by the server (POST /api/security/import).
import { downloadCSV } from './csv.js';

export const IMP_COLS = ['Name', 'Designation', 'Department', 'Reports to', 'Location', 'Joined', 'Email', 'Phone', 'Employment type', 'Grade'];
export const impTemplate = () => downloadCSV('employee-import-template.csv', [IMP_COLS, ['Sample Person', 'Sales Executive', 'Sales', 'Sanjay Rao', 'Hyderabad', '2026-12-01', 'sample.person@yourcompany.in', '+91 90000 00000', 'Full-time', 'E2']]);
