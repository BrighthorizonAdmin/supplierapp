// HR-133: files made in the browser from data already on screen are recorded in the audit log before they are saved.
// The server writes the wording itself and refuses a role that cannot see that data. Employees saving their own data are not recorded.
import { auditApi } from '../api/services.js';
import { getRole } from '../store/store.js';

/** kind: 'tds' | 'payroll-journal' | 'timesheets' | 'attendance'; resolves when recorded (or when nothing needs recording). */
export const recordExport = (kind, period, rows) => (getRole() === 'EMPLOYEE' ? Promise.resolve() : auditApi.exportEvent({ kind, period: period || undefined, rows }));
