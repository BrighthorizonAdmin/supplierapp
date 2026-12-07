import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { update, audit } from '../../store/store.js';
import { REP_NAMES } from '../../utils/reports.js';

// email a report as CSV on a schedule
export default function SchedModal() {
  const onSubmit = d => { update(db => { const id = 'SC' + (++db.seq.sched); db.schedules.push({ id, rep: d.rep, freq: d.freq, to: d.to }); audit(db, 'Reports', `Scheduled ${REP_NAMES[d.rep]} report (${d.freq}) to ${d.to}`, id); }); return 'Report scheduled'; };
  return (
    <Modal title="Schedule a report" submit="Schedule" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="rep" label="Report" type="select" span options={Object.entries(REP_NAMES)} />
        <Field name="freq" label="How often" type="select" options={['Daily, 9 AM', 'Weekly, Monday 9 AM', 'Monthly, 1st']} />
        <Field name="to" label="Send to" req ph="e.g. Department managers" />
      </FieldGrid>
    </Modal>
  );
}
