import { useEffect, useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import Pill from '../common/Pill.jsx';
import Icon from '../common/Icon.jsx';
import { SecLabel } from '../common/misc.jsx';
import { getDB, getRole, getUser } from '../../store/store.js';
import { DEPTS, TODAY, ST_TONE } from '../../data/constants.js';
import { addDays, fmtD } from '../../utils/format.js';
import { reportsUnder, empByName, stateOfEmp } from '../../utils/hr.js';
import { shiftsApi, holidaysApi, officesApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { submit } from '../../utils/act.js';

const YES_NO = [['yes', 'Yes'], ['no', 'No']];
export const HOL_DESC = { 'Republic Day': 'National holiday. All offices closed.', Holi: 'Festival of colours.', Ugadi: 'Telugu and Kannada New Year.', 'Independence Day': 'National holiday. All offices closed.', 'Ganesh Chaturthi': 'Offices closed; warehouse runs half day.', 'Gandhi Jayanti': 'National holiday.', Dussehra: 'Offices closed.', 'Diwali (observed)': 'Offices closed. Support runs a skeleton shift.', 'Guru Nanak Jayanti': 'Optional. Apply as Optional holiday leave.', Christmas: 'Offices closed.' };
const depts = () => { const m = getDB().masters; return m && m.departments && m.departments.length ? m.departments : DEPTS; };

// Add or edit a holiday in one state's list. A new holiday can go to every state's list at once ("All states"); choosing
// National picks All states, which can still be changed to one state.
export function HolidayModal({ id, state }) {
  const db = getDB(), h = db.holidays.find(x => x.id === id) || {};
  const states = db.holStates.length ? db.holStates : db.states;
  const ALL = '__all', allLabel = `All states (${states.length}) · every office`;
  const [st, setSt] = useState(h.state || (state && state !== 'All' ? state : states[0])), [offs, setOffs] = useState(h.offices || []);
  const everywhere = !id && st === ALL;
  const branches = everywhere ? [] : db.offices.filter(o => o.active && o.state === st).map(o => o.name);
  const onType = ev => { if (!id && ev.target.value === 'National') { const el = document.getElementById('m-st'); if (el) el.value = ALL; setSt(ALL); setOffs([]); } };
  const tick = (o, on) => setOffs(x => (on ? [...x, o] : x.filter(y => y !== o)));
  const onSubmit = d => {
    const body = { name: d.name, date: d.date, type: d.type, department: d.dept, description: d.desc, offices: offs.filter(o => branches.includes(o)) };
    if (id) return submit(() => holidaysApi.update(id, { ...body, state: d.st }), { reload: ['schedule'] });
    return submit(() => holidaysApi.create({ ...body, ...(d.st === ALL ? { state: states[0], allStates: true, offices: [] } : { state: d.st }), notify: d.notify === 'yes' }), { reload: ['schedule'] });
  };
  return (
    <Modal title={id ? 'Edit holiday' : 'Add holiday'} sub="Each office follows the holiday list of its state. Tick offices for a holiday that only they have." submit={id ? 'Save holiday' : 'Add holiday'} onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Holiday name" req span value={h.name} />
        <Field name="date" label="Date" type="date" req value={h.date || TODAY} />
        <Field name="type" label="Type" type="select" options={['National', 'State', 'Festival', 'Optional']} value={h.type || 'Festival'} onChange={onType} />
        <Field name="st" label="State list" type="select" options={id ? states : [[ALL, allLabel], ...states]} value={st} hint={everywhere ? `Added to the ${states.join(' and ')} lists` : 'Offices in this state follow it'} onChange={ev => { setSt(ev.target.value); setOffs([]); }} />
        <Field name="dept" label="Department" type="select" options={['All departments', ...depts()]} value={h.dept || 'All departments'} />
        {everywhere ? null : <fieldset className="sm:col-span-2" data-hol-offices=""><legend className="text-[12px] font-medium mb-1">Only for these offices</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px]">{branches.map(o => <label key={o} className="inline-flex items-center gap-1.5"><input type="checkbox" checked={offs.includes(o)} onChange={ev => tick(o, ev.target.checked)} aria-label={`Only for ${o}`} />{o}</label>)}</div>
          <p className="text-[11px] text-muted mt-1">{offs.length ? `A holiday only in ${offs.join(', ')}.` : `Nothing ticked: every office in ${st}.`}</p></fieldset>}
        <Field name="desc" label="Description" type="textarea" span value={h.desc || HOL_DESC[h.name] || ''} ph="e.g. Offices closed; support runs a skeleton shift" />
        {id ? null : <Field name="notify" label="Notify employees" type="select" options={YES_NO} value="yes" hint="By email, to everyone the holiday applies to" />}
      </FieldGrid>
    </Modal>
  );
}

// Add an office and the state whose holiday list it follows
export function OfficeModal() {
  const db = getDB();
  const onSubmit = d => submit(() => officesApi.create({ name: d.name, state: d.state }), { reload: ['schedule', 'core'] });
  return (
    <Modal title="Add an office" sub="The office follows its state's holiday list. Employees can then be placed in it." submit="Add office" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Office (city)" req span ph="e.g. Vijayawada" />
        <Field name="state" label="State" type="select" span options={db.states} value="Telangana" />
      </FieldGrid>
    </Modal>
  );
}

export function ShiftModal({ id }) {
  const s = getDB().shifts.find(x => x.id === id) || {};
  const onSubmit = d => {
    const body = { name: d.name, start: d.start, end: d.end, days: d.days, grace: +d.grace || 0, breakMinutes: +d.breakMinutes || 0, color: d.color };
    return submit(() => (id ? shiftsApi.update(id, body) : shiftsApi.create(body)), { reload: ['schedule'] });
  };
  return (
    <Modal title={id ? 'Edit shift' : 'New shift'} submit={id ? 'Save shift' : 'Create shift'} onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Shift name" req span value={s.name} ph="e.g. Support night" />
        <Field name="start" label="Starts" type="time" req value={s.start || '09:30'} />
        <Field name="end" label="Ends" type="time" req value={s.end || '18:30'} />
        <Field name="days" label="Working days" type="select" options={['Mon–Sat', 'Mon–Fri', 'Rotational']} value={s.days || 'Mon–Sat'} />
        <Field name="grace" label="Grace period (minutes)" type="number" min={0} max={120} step={5} value={s.grace ?? 10} hint="Check-ins after this count as late" />
        <Field name="breakMinutes" label="Break allowance (minutes)" type="number" min={0} max={240} step={5} value={s.breakMinutes ?? 0} hint="Days with longer breaks are flagged. 0 = no allowance" />
        <Field name="color" label="Colour" type="select" options={[['blue', 'Blue'], ['teal', 'Teal'], ['indigo', 'Indigo'], ['orange', 'Orange'], ['green', 'Green'], ['pink', 'Pink']]} value={s.color || 'blue'} />
      </FieldGrid>
    </Modal>
  );
}

export function ShiftTeamModal() {
  const db = getDB();
  const onSubmit = d => submit(() => shiftsApi.assignTeam({ department: d.dep, shiftId: d.shift, from: d.from, ...(d.to ? { to: d.to } : {}), ...(d.office ? { office: d.office } : {}) }), { reload: ['schedule', 'core'] });
  return (
    <Modal title="Assign a shift to a team" sub="Everyone active in the department (or one office of it) moves to this shift from the date you pick. With an end date they go back to their own shift the day after." submit="Assign" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="dep" label="Department" type="select" options={depts().filter(d => db.emp.some(e => e.dep === d && e.st !== 'Exited'))} />
        <Field name="shift" label="Shift" type="select" options={db.shifts.map(s => [s.id, `${s.name} · ${s.start}–${s.end}`])} />
        <Field name="office" label="Office (optional)" type="select" options={[['', 'All offices'], ...(db.offices || []).map(o => [o.name, o.name])]} />
        <Field name="from" label="From" type="date" req value={TODAY} />
        <Field name="to" label="Until (optional)" type="date" hint="Empty = from then on" />
      </FieldGrid>
    </Modal>
  );
}

// HR-068: move one person to a shift from a chosen date, optionally until a date (then back to their own shift)
export function ShiftMoveModal({ employee, shiftId, onDone }) {
  const s = getDB().shifts.find(x => x.id === shiftId) || {};
  const onSubmit = d => submit(() => shiftsApi.assign({ employeeId: employee.employeeId, shiftId, from: d.from, ...(d.to ? { to: d.to } : {}), ...(d.reason ? { reason: d.reason } : {}) }), { reload: ['schedule', 'core'] }).then(r => { if (onDone) onDone(r); return r; });
  return (
    <Modal title={`Move ${employee.name} to ${s.name || shiftId}`} sub="With an end date the person goes back to their own shift the day after." submit="Move" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="from" label="From" type="date" req value={TODAY} />
        <Field name="to" label="Until (optional)" type="date" hint="Empty = from then on" />
        <Field name="reason" label="Reason" span ph="e.g. Covering the night desk" />
      </FieldGrid>
    </Modal>
  );
}

// Ask HR to move yourself (or, as a manager, someone in your team) to another shift
export function ShiftRequestModal({ onDone }) {
  const db = getDB(), me = getUser().name;
  const people = getRole() === 'manager' ? [me, ...reportsUnder(me)] : [me];
  const opts = people.map(n => empByName(n)).filter(Boolean).map(e => [e.id, e.name === me ? `${e.name} (me)` : e.name]);
  const onSubmit = d => submit(() => shiftsApi.requestChange({ employeeId: d.emp, shiftId: d.shift, from: d.from, reason: d.reason }), { reload: ['schedule'] }).then(r => { if (onDone) onDone(); return r; });
  return (
    <Modal title="Request a shift change" sub="HR reviews the request. You can follow it under Shift change requests." submit="Send request" onSubmit={onSubmit}>
      <FieldGrid>
        {opts.length > 1 ? <Field name="emp" label="For" type="select" span options={opts} /> : <input type="hidden" name="emp" value={opts.length ? opts[0][0] : ''} />}
        <Field name="shift" label="New shift" type="select" options={db.shifts.map(s => [s.id, `${s.name} · ${s.start}–${s.end}`])} />
        <Field name="from" label="From" type="date" req value={addDays(TODAY, 1)} />
        <Field name="reason" label="Reason" type="textarea" req span ph="e.g. College classes in the morning until March" />
      </FieldGrid>
    </Modal>
  );
}

// One person's shift history: every assignment and change request
export function ShiftHistoryModal({ id, name }) {
  const [d, setD] = useState({ loading: true });
  useEffect(() => { shiftsApi.history(id).then(x => setD(x)).catch(err => setD({ error: errorText(err) })); }, [id]);
  return (
    <Modal title={`${name} · shift history`}>
      {d.loading ? <p className="text-[12.5px] text-muted">Loading…</p> : d.error ? <p className="text-[12.5px] x-bad">{d.error}</p> : <>
        <p className="text-[12.5px] mb-3">Current shift: <b className="font-semibold">{d.currentShift || '—'}</b>{stateOfEmp(empByName(name)) ? <span className="text-muted"> · holidays from the {stateOfEmp(empByName(name))} list</span> : null}</p>
        <SecLabel>Assignments</SecLabel>
        {d.assignments.length ? <ul className="flex flex-col gap-1.5 text-[12.5px] mb-4">{d.assignments.map((a, i) => <li key={i} className="flex gap-2"><Icon name="dot" className="w-4 h-4 text-muted shrink-0" /><span><b className="font-semibold">{a.shift}</b> from {fmtD(a.from)} {a.from.slice(0, 4)} · {a.source}{a.reason ? ` · ${a.reason}` : ''}{a.by ? <span className="text-muted"> · {a.by}</span> : null}</span></li>)}</ul> : <p className="text-[12.5px] text-muted mb-4">No changes recorded. The shift has been the same since joining.</p>}
        <SecLabel>Change requests</SecLabel>
        {d.requests.length ? <ul className="flex flex-col gap-1.5 text-[12.5px]">{d.requests.map(r => <li key={r.id} className="flex items-center gap-2 flex-wrap"><span className="font-mono font-semibold">{r.id}</span><span>{r.fromShift || '—'} → {r.toShift} from {fmtD(r.from)}</span><Pill tone={ST_TONE[r.status] || 'neu'}>{r.status}</Pill></li>)}</ul> : <p className="text-[12.5px] text-muted">None.</p>}
      </>}
    </Modal>
  );
}
