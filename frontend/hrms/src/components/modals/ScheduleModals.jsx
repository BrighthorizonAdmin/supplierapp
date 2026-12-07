import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getDB, update, audit, notify } from '../../store/store.js';
import { DEPTS, LOCS } from '../../data/constants.js';
import { fmtD } from '../../utils/format.js';

const YES_NO = [['yes', 'Yes'], ['no', 'No']];
export const HOL_DESC = { 'Republic Day': 'National holiday. All offices closed.', Holi: 'Festival of colours.', Ugadi: 'Telugu and Kannada New Year.', 'Independence Day': 'National holiday. All offices closed.', 'Ganesh Chaturthi': 'Offices closed; warehouse runs half day.', 'Gandhi Jayanti': 'National holiday.', Dussehra: 'Offices closed.', 'Diwali (observed)': 'Offices closed. Support runs a skeleton shift.', 'Guru Nanak Jayanti': 'Optional. Apply as Optional holiday leave.', Christmas: 'Offices closed.' };

export function HolidayModal({ id }) {
  const h = getDB().holidays.find(x => x.id === id) || {};
  const onSubmit = d => {
    const data = { name: d.name, date: d.date, type: d.type, loc: d.loc, dept: d.dept, desc: d.desc };
    update(db => {
      let x = db.holidays.find(z => z.id === id);
      if (x) Object.assign(x, data); else { x = { id: 'H' + (++db.seq.hol), ...data }; db.holidays.push(x); }
      audit(db, 'Holidays', `${id ? 'Edited' : 'Added'} holiday ${d.name} on ${fmtD(d.date)} (${d.loc}, ${d.dept})`, x.id);
      if (d.notify === 'yes') notify(db, 'calendar-days', `Holiday: ${d.name} on ${fmtD(d.date)} · ${d.loc}`);
    });
    return `${d.name} ${id ? 'updated' : 'added on ' + fmtD(d.date)}`;
  };
  return (
    <Modal title={id ? 'Edit holiday' : 'Add holiday'} submit={id ? 'Save holiday' : 'Add holiday'} onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Holiday name" req span value={h.name} />
        <Field name="date" label="Date" type="date" req value={h.date || '2026-12-31'} />
        <Field name="type" label="Type" type="select" options={['National', 'Festival', 'State', 'All offices', 'Optional']} value={h.type || 'Festival'} />
        <Field name="loc" label="Office" type="select" options={['All offices', ...LOCS]} value={h.loc || 'All offices'} />
        <Field name="dept" label="Department" type="select" options={['All departments', ...DEPTS]} value={h.dept || 'All departments'} />
        <Field name="desc" label="Description" type="textarea" span value={h.desc || HOL_DESC[h.name] || ''} ph="e.g. Offices closed; support runs a skeleton shift" />
        <Field name="notify" label="Notify employees" type="select" options={YES_NO} value={id ? 'no' : 'yes'} />
      </FieldGrid>
    </Modal>
  );
}

export function ShiftModal({ id }) {
  const s = getDB().shifts.find(x => x.id === id) || {};
  const onSubmit = d => {
    const data = { name: d.name, start: d.start, end: d.end, days: d.days, grace: +d.grace || 0, color: d.color };
    update(db => {
      const x = db.shifts.find(z => z.id === id);
      if (x) { Object.assign(x, data); audit(db, 'Shifts', `Edited shift ${d.name} (${d.start}–${d.end})`, x.id); }
      else { const nid = 'S' + (++db.seq.shift); db.shifts.push({ id: nid, ...data }); audit(db, 'Shifts', `Created shift ${d.name} (${d.start}–${d.end})`, nid); }
    });
    return id ? `${d.name} updated` : `${d.name} shift created`;
  };
  return (
    <Modal title={id ? 'Edit shift' : 'New shift'} submit={id ? 'Save shift' : 'Create shift'} onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Shift name" req span value={s.name} ph="e.g. Support night" />
        <Field name="start" label="Starts" type="time" req value={s.start || '09:30'} />
        <Field name="end" label="Ends" type="time" req value={s.end || '18:30'} />
        <Field name="days" label="Working days" type="select" options={['Mon–Sat', 'Mon–Fri', 'Rotational']} value={s.days || 'Mon–Sat'} />
        <Field name="grace" label="Grace period (minutes)" type="number" min={0} step={5} value={s.grace ?? 10} hint="Check-ins after this count as late" />
        <Field name="color" label="Colour" type="select" options={[['blue', 'Blue'], ['teal', 'Teal'], ['indigo', 'Indigo'], ['orange', 'Orange'], ['green', 'Green'], ['pink', 'Pink']]} value={s.color || 'blue'} />
      </FieldGrid>
    </Modal>
  );
}

export function ShiftTeamModal() {
  const db = getDB();
  const onSubmit = d => {
    const s = db.shifts.find(x => x.id === d.shift);
    const n = update(x => { const list = x.emp.filter(e => e.dep === d.dep && e.st !== 'Resigned'); list.forEach(e => { e.shift = d.shift; }); audit(x, 'Shifts', `Moved ${d.dep} (${list.length} people) to ${s.name} shift`, d.shift); return list.length; });
    return `${n} people in ${d.dep} moved to ${s.name}`;
  };
  return (
    <Modal title="Assign a shift to a team" sub="Everyone active in the department moves to this shift." submit="Assign" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="dep" label="Department" type="select" options={DEPTS.filter(d => db.emp.some(e => e.dep === d && e.st !== 'Resigned'))} />
        <Field name="shift" label="Shift" type="select" options={db.shifts.map(s => [s.id, `${s.name} · ${s.start}–${s.end}`])} />
      </FieldGrid>
    </Modal>
  );
}
