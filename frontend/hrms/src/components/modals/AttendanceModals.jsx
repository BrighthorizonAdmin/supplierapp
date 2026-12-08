import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getDB, getUser, update, audit } from '../../store/store.js';
import { TODAY } from '../../data/constants.js';
import { addDays, dowOf, fmtD, fmtDY, fmtMY } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';
import { attLocked, canEditAttFor, setAttTimes } from '../../utils/attendance.js';

// An employee asks for a missed or wrong punch to be fixed. Times change only when HR / Admin approve it.
export function CorrectionModal() {
  const onSubmit = d => {
    if (attLocked(d.date)) { toast(`Attendance for ${fmtMY(d.date.slice(0, 7))} is locked for payroll. Raise a helpdesk request for an arrears adjustment.`); return false; }
    if (d.date > TODAY) { toast('Pick today or an earlier date'); return false; }
    if (d.in && d.out && d.out <= d.in) { toast('Check-out must be after check-in'); return false; }
    update(db => { const id = 'AC' + (++db.seq.corr); db.corrections.unshift({ id, name: getUser().name, date: d.date, type: d.type, in: d.in, out: d.out, reason: d.reason, status: 'Pending' }); audit(db, 'Attendance', `Requested correction for ${fmtD(d.date)}: ${d.type}`, id); });
    return 'Correction request sent for approval';
  };
  return (
    <Modal title="Request attendance correction" sub="Check-in and check-out times can only be changed by the HR Manager or Super Admin. Your times stay as recorded until one of them approves this." submit="Submit request" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="date" label="Date" type="date" req value="2026-11-18" />
        <Field name="type" label="Issue" type="select" options={['Missed check-in', 'Missed check-out', 'Wrong time recorded', 'Marked absent but present', 'Work from home not recorded']} />
        <Field name="in" label="Correct check-in" type="time" value="09:30" />
        <Field name="out" label="Correct check-out" type="time" value="18:30" />
        <Field name="reason" label="Reason" type="textarea" req span ph="e.g. Was at a customer site with no network" />
      </FieldGrid>
    </Modal>
  );
}

// Super Admin / HR Manager edit of a day's times (written to the audit log)
export function AttEditModal({ name, date }) {
  const a = getDB().attLog.find(z => z.name === name && z.date === date) || {};
  const onSubmit = d => {
    if (!canEditAttFor(name)) { toast('Only the Super Admin or HR Manager can change check-in and check-out times'); return false; }
    if (d.out <= d.in) { toast('Check-out must be after check-in'); return false; }
    if (!d.why.trim()) { toast('Give a reason for the change'); return false; }
    const err = update(db => setAttTimes(db, name, date, d.in, d.out, d.why.trim(), d.brk));
    if (err) { toast(err); return false; }
    return `Attendance updated for ${name}`;
  };
  return (
    <Modal title={`Edit attendance · ${name}`} sub={`${dowOf(date)} ${fmtDY(date)}. Only the Super Admin and HR Manager can do this; the change is written to the audit log.`} submit="Save times" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="in" label="Check-in" type="time" req value={a.in || ''} />
        <Field name="out" label="Check-out" type="time" req value={a.out || ''} />
        <Field name="brk" label="Break (minutes)" type="number" min={0} step={5} value={a.brk ?? 0} />
        <Field name="why" label="Reason for the change" req ph="e.g. Biometric device offline" />
      </FieldGrid>
    </Modal>
  );
}

export function OtRequestModal() {
  const onSubmit = d => {
    const h = +d.hrs, me = getUser().name;
    if (d.date > TODAY) { toast('Pick today or an earlier date'); return false; }
    if (!(h > 0) || h > 6) { toast('Overtime must be between 0.5 and 6 hours a day'); return false; }
    if (attLocked(d.date)) { toast('Attendance for that month is locked'); return false; }
    if (getDB().ot.some(o => o.name === me && o.date === d.date && o.status !== 'Rejected')) { toast('You already claimed overtime for that day'); return false; }
    update(db => { const id = 'OT' + (++db.seq.ot); db.ot.unshift({ id, name: me, date: d.date, hrs: h, reason: d.reason, status: 'Pending' }); audit(db, 'Attendance', `Claimed ${h} h overtime for ${fmtD(d.date)}`, id); });
    return 'Overtime claim sent to your manager';
  };
  return (
    <Modal title="Claim overtime" sub="Goes to your manager. Approved hours are paid with your salary." submit="Submit claim" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="date" label="Date" type="date" req value={addDays(TODAY, -1)} />
        <Field name="hrs" label="Hours" type="number" req min={0.5} step={0.5} value={1} />
        <Field name="reason" label="What was the work?" type="textarea" req span />
      </FieldGrid>
    </Modal>
  );
}
