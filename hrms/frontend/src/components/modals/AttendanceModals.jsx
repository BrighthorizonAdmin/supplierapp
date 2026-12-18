import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getDB, getUser, getRole } from '../../store/store.js';
import { TODAY, ATT_CORR_TYPES } from '../../data/constants.js';
import { attendanceApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';
import { addDays, dowOf, fmtD, fmtDY, fmtMY } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';
import { attLocked, canEditAttFor, isOffDay } from '../../utils/attendance.js';

// An employee asks for a missed or wrong punch to be fixed: POST /api/attendance/corrections.
// It goes to the reporting manager, then HR applies it to the record. `request` answers a manager's regularisation request.
export function CorrectionModal({ date, request }) {
  const onSubmit = d => {
    if (attLocked(d.date)) { toast(`Attendance for ${fmtMY(d.date.slice(0, 7))} is locked for payroll. Raise a helpdesk request for an arrears adjustment.`); return false; }
    if (d.date > TODAY) { toast('Pick today or an earlier date'); return false; }
    // only the check-in time can be corrected; the punch-out (exit) time cannot
    const body = { date: d.date, type: d.type, checkIn: d.in || undefined, reason: d.reason };
    if (request) body.requestId = request.id;
    return submit(() => attendanceApi.raiseCorrection(body), { reload: ['corrections'] });
  };
  return (
    <Modal title="Request attendance correction" sub="Your reporting manager approves it first, then HR applies it. Your times stay as recorded until then." submit="Submit request" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="date" label="Date" type="date" req max={TODAY} value={(request && request.date) || date || addDays(TODAY, -1)} />
        <Field name="type" label="Issue" type="select" options={ATT_CORR_TYPES.filter(t => t !== 'Missed check-out')} value={request ? 'Regularisation' : 'Missed check-in'} />
        <Field name="in" label="Correct check-in" type="time" value="09:30" hint="The check-out time cannot be corrected" />
        <Field name="reason" label="Reason" type="textarea" req span ph="e.g. Was at a customer site with no network" />
      </FieldGrid>
    </Modal>
  );
}

// Super Admin / HR Manager edit of a day's times (written to the audit log)
export function AttEditModal({ name, date }) {
  const a = getDB().attLog.find(z => z.name === name && z.date === date) || {};
  const locked = attLocked(date), admin = getRole() === 'admin';
  const onSubmit = d => {
    if (!canEditAttFor(name)) { toast('Only the Super Admin or HR Manager can change check-in and check-out times'); return false; }
    if (d.out <= d.in) { toast('Check-out must be after check-in'); return false; }
    if (!d.why.trim()) { toast('Give a reason for the change'); return false; }
    // HR-051: only Admin changes a locked day, ticking the override; it is flagged for an arrears adjustment
    if (locked && !admin) { toast('This day is locked for payroll. Only Admin can change it (as an arrears adjustment).'); return false; }
    if (locked && !d.override) { toast('Tick the box to change a locked day'); return false; }
    if (locked && d.why.trim().length < 10) { toast('Explain why a locked day is changed (at least 10 characters)'); return false; }
    const e = getDB().emp.find(x => x.name === name);
    return submit(() => attendanceApi.editTimes({ employeeId: e && e.id, date, checkIn: d.in, checkOut: d.out, breakMinutes: +d.brk || 0, reason: d.why.trim(), ...(locked ? { override: true } : {}) }), { reload: ['attendance'] });
  };
  return (
    <Modal title={`Edit attendance · ${name}`} sub={`${dowOf(date)} ${fmtDY(date)}. Only Admin and HR can do this; the change is written to the audit log.`} submit="Save times" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="in" label="Check-in" type="time" req value={a.in || ''} />
        <Field name="out" label="Check-out" type="time" req value={a.out || ''} />
        <Field name="brk" label="Break (minutes)" type="number" min={0} step={5} value={a.brk ?? 0} />
        <Field name="why" label="Reason for the change" req ph="e.g. Biometric device offline" />
      </FieldGrid>
      {locked ? <div className="mt-3 rounded-[9px] t-warn p-3 text-[12px]" data-locked-day>{admin
        ? <label className="flex items-start gap-2"><input type="checkbox" name="override" value="1" className="w-4 h-4 mt-0.5" /><span><b>This day is locked for payroll.</b> Change it anyway. It is written to the audit log and flagged for an arrears adjustment in payroll.</span></label>
        : <span><b>This day is locked for payroll.</b> Only Admin can change it; it then goes to payroll as an arrears adjustment.</span>}</div> : null}
    </Modal>
  );
}

export function OtRequestModal() {
  const onSubmit = d => {
    const h = +d.hrs, me = getUser().name;
    if (d.date > TODAY) { toast('Pick today or an earlier date'); return false; }
    const off = isOffDay(d.date, me);
    if (off && (h < 4 || h > 12)) { toast('Work on a weekly off or holiday earns comp-off from 4 hours (half a day) or 8 hours (a full day)'); return false; }
    if (!off && (!(h > 0) || h > 6)) { toast('Overtime must be between 0.5 and 6 hours a day'); return false; }
    if (!off && attLocked(d.date)) { toast('Attendance for that month is locked'); return false; }
    if (getDB().ot.some(o => o.name === me && o.date === d.date && o.status !== 'Rejected')) { toast('You already claimed overtime for that day'); return false; }
    return submit(() => attendanceApi.addOvertime({ date: d.date, hours: h, reason: d.reason }), { reload: ['attendance'] });
  };
  return (
    <Modal title="Claim overtime or comp-off" sub="Goes to your manager. A working day is paid with the salary. A weekly off or holiday is not paid: it earns comp-off, half a day from 4 hours and a full day from 8." submit="Submit claim" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="date" label="Date" type="date" req value={addDays(TODAY, -1)} />
        <Field name="hrs" label="Hours" type="number" req min={0.5} step={0.5} value={1} />
        <Field name="reason" label="What was the work?" type="textarea" req span />
      </FieldGrid>
    </Modal>
  );
}
