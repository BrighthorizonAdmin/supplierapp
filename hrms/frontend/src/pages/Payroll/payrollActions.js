import { createElement } from 'react';
import { getDB } from '../../store/store.js';
import { payrollApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act } from '../../utils/act.js';
import { toast } from '../../utils/ui.js';
import { saveResponse } from '../../utils/docs.js';
import { downloadCSV } from '../../utils/csv.js';

// Move a run to its next step. `from` is the step the button was showing: the server refuses it if the run has moved on,
// so a double click or a stale screen never processes a step twice. Steps 4 and 5 are Admin only (checked by the server).
export const payStep = (ym, from) => act(() => payrollApi.advance(ym, from), { reload: ['payroll'] });
export const payStart = month => act(() => payrollApi.start(month), { reload: ['payroll'] });
export const payDel = (ym, id) => act(() => payrollApi.removeAdjustment(ym, id), { reload: ['payroll'] });

// files streamed by the server after its checks (bank file: Admin, after Finance approval)
const file = call => call().then(res => saveResponse(res)).then(name => toast(`${name} downloaded`)).catch(err => toast(errorText(err)));
export const payBank = (ym, released) => file(() => payrollApi.bankFile(ym, released));
export const payRegister = ym => file(() => payrollApi.register(ym));

export const journalRows = ym => (getDB().payruns.find(r => r.ym === ym) || {}).journal || [];
export function payJournal(ym) { downloadCSV(`payroll-journal-${ym}.csv`, [['Account', 'Debit', 'Credit'], ...journalRows(ym)]); toast('Journal downloaded'); }
export { createElement };
