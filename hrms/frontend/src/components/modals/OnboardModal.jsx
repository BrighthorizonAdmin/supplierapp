import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getDB, getUser } from '../../store/store.js';
import { DEPTS, LOCS, TODAY } from '../../data/constants.js';
import { addDays } from '../../utils/format.js';
import { onboardingApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';

const masters = (k, fb) => { const m = getDB().masters; return m && m[k] && m[k].length ? m[k] : fb; };
const people = () => getDB().emp.filter(e => e.st !== 'Exited').map(e => [e.id, e.name]);

// Add a joiner directly (not through recruitment), or edit a joiner's details (HR, Admin)
export default function OnboardModal({ id }) {
  const db = getDB(), o = db.onboard.find(x => x.id === id) || {};
  const me = (db.emp.find(e => e.name === getUser().name) || {}).id;
  const onSubmit = d => {
    const body = { name: d.name, designation: d.des, department: d.dep, reportsTo: d.mgr, location: d.loc, joiningDate: d.doj, ctc: +d.ctc || 0, phone: d.phone, workEmail: d.email };
    return submit(() => (id ? onboardingApi.update(id, body) : onboardingApi.create(body)), { reload: ['onboarding'] });
  };
  return (
    <Modal title={id ? 'Edit joiner' : 'Add joiner'} sub={id ? 'These details become the employee record.' : 'Starts the onboarding checklist. The employee record is created when it is complete.'} submit={id ? 'Save' : 'Add joiner'} onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Full name" req span value={o.name} />
        <Field name="des" label="Designation" type="select" options={masters('designations', [o.des || 'Sales Executive'])} value={o.des} hint="From the employee form's list" />
        <Field name="dep" label="Department" type="select" options={masters('departments', DEPTS)} value={o.dep || 'Sales'} />
        <Field name="mgr" label="Reports to" type="select" options={people()} value={o.mgrId || me} />
        <Field name="loc" label="Location" type="select" options={masters('offices', LOCS)} value={o.loc} />
        <Field name="doj" label="Joining date" type="date" req value={o.doj || addDays(TODAY, 7)} />
        <Field name="ctc" label="Annual CTC (₹)" type="number" min={0} step={10000} value={o.ctc} />
        <Field name="phone" label="Mobile" type="tel" value={o.phone} ph="+91 " />
        <Field name="email" label="Work email" type="email" span value={o.workEmail} hint="Needed to create their login" />
      </FieldGrid>
    </Modal>
  );
}

// Checklist done: create the employee record (once) and, if wanted, their login
export function CompleteJoinerModal({ id }) {
  const o = getDB().onboard.find(x => x.id === id) || {};
  const onSubmit = d => submit(() => onboardingApi.complete(id, d.login === 'yes'), { reload: ['onboarding', 'core'] });
  return (
    <Modal title={`Create employee record · ${o.name}`} sub="Uses the same checks as Add employee: the record gets the next employee ID." submit="Create employee record" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="login" label="Create their login" type="select" span options={o.workEmail ? [['yes', `Yes, for ${o.workEmail} (role: Employee)`], ['no', 'Not now']] : [['no', 'No work email yet: add it with Edit to create a login']]} hint="They set their own password with “Forgot password” on the sign-in page" />
      </FieldGrid>
    </Modal>
  );
}
