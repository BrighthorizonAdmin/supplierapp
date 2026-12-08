import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { update, audit } from '../../store/store.js';
import { empNames } from '../../utils/hr.js';
import { DEPTS, LOCS, TODAY } from '../../data/constants.js';
import { addDays } from '../../utils/format.js';
import { obChecklist } from '../../utils/recruit.js';

// Add a joiner directly (not through recruitment)
export default function OnboardModal() {
  const onSubmit = d => { update(db => { const id = 'OB' + (++db.seq.onb); db.onboard.push({ id, name: d.name, des: d.des, dep: d.dep, mgr: d.mgr, loc: d.loc, doj: d.doj, ctc: +d.ctc || 0, tasks: obChecklist(0), empId: null }); audit(db, 'Onboarding', `Started onboarding for ${d.name}`, id); }); return `Onboarding started for ${d.name}`; };
  return (
    <Modal title="Add joiner" sub="Starts the onboarding checklist. The employee record is created when it is complete." submit="Add joiner" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Full name" req span />
        <Field name="des" label="Designation" req />
        <Field name="dep" label="Department" type="select" options={DEPTS} value="Sales" />
        <Field name="mgr" label="Reports to" type="select" options={empNames()} value="Sanjay Rao" />
        <Field name="loc" label="Location" type="select" options={LOCS} />
        <Field name="doj" label="Joining date" type="date" req value={addDays(TODAY, 7)} />
        <Field name="ctc" label="Annual CTC (₹)" type="number" min={0} step={10000} />
      </FieldGrid>
    </Modal>
  );
}
