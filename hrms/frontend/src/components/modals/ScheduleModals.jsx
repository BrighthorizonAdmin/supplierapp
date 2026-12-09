import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getDB } from '../../store/store.js';
import { DEPTS, TODAY } from '../../data/constants.js';
import { holidaysApi, officesApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';

const YES_NO = [['yes', 'Yes'], ['no', 'No']];
export const HOL_DESC = { 'Republic Day': 'National holiday. All offices closed.', Holi: 'Festival of colours.', Ugadi: 'Telugu and Kannada New Year.', 'Independence Day': 'National holiday. All offices closed.', 'Ganesh Chaturthi': 'Offices closed; warehouse runs half day.', 'Gandhi Jayanti': 'National holiday.', Dussehra: 'Offices closed.', 'Diwali (observed)': 'Offices closed. Support runs a skeleton shift.', 'Guru Nanak Jayanti': 'Optional. Apply as Optional holiday leave.', Christmas: 'Offices closed.' };
const depts = () => { const m = getDB().masters; return m && m.departments && m.departments.length ? m.departments : DEPTS; };

// Add or edit a holiday in one state's list. A new national holiday can go to every state's list at once.
export function HolidayModal({ id, state }) {
  const db = getDB(), h = db.holidays.find(x => x.id === id) || {};
  const states = db.holStates.length ? db.holStates : db.states;
  const onSubmit = d => {
    const body = { name: d.name, date: d.date, type: d.type, department: d.dept, description: d.desc };
    if (id) return submit(() => holidaysApi.update(id, { ...body, state: d.st }), { reload: ['schedule'] });
    return submit(() => holidaysApi.create({ ...body, state: d.st, allStates: d.type === 'National' && d.all === 'yes', notify: d.notify === 'yes' }), { reload: ['schedule'] });
  };
  return (
    <Modal title={id ? 'Edit holiday' : 'Add holiday'} sub="Each office follows the holiday list of its state." submit={id ? 'Save holiday' : 'Add holiday'} onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Holiday name" req span value={h.name} />
        <Field name="date" label="Date" type="date" req value={h.date || TODAY} />
        <Field name="type" label="Type" type="select" options={['National', 'State', 'Festival', 'Optional']} value={h.type || 'Festival'} />
        <Field name="st" label="State list" type="select" options={states} value={h.state || (state && state !== 'All' ? state : states[0])} hint="Offices in this state follow it" />
        {id ? null : <Field name="all" label="For a national holiday" type="select" options={[['yes', 'Add it to every state list'], ['no', 'Only this state']]} hint="Ignored for state, festival and optional holidays" />}
        <Field name="dept" label="Department" type="select" options={['All departments', ...depts()]} value={h.dept || 'All departments'} />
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
