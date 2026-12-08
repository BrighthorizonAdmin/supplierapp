import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { reportsApi } from '../../api/services.js';
import { getDB } from '../../store/store.js';
import { submit } from '../../utils/act.js';
import { REP_NAMES } from '../../utils/reports.js';

// email a report as CSV on a schedule (the server builds and sends it)
export default function SchedModal() {
  const onSubmit = d => submit(() => reportsApi.addSchedule({ report: d.rep, frequency: d.freq, recipients: d.to }), { reload: ['reports'] });
  return (
    <Modal title="Schedule a report" submit="Schedule" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="rep" label="Report" type="select" span options={Object.entries(getDB().reportNames || REP_NAMES)} />
        <Field name="freq" label="How often" type="select" options={['Daily, 9 AM', 'Weekly, Monday 9 AM', 'Monthly, 1st']} />
        <Field name="to" label="Send to" req value="HR team" hint="HR team, Admin team, All managers, or the emails of people with a login" />
      </FieldGrid>
    </Modal>
  );
}
