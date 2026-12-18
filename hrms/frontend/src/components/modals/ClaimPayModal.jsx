import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { fmtMY } from '../../utils/format.js';
import { claimsApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';

// HR-089: add an approved claim to a salary: the next payroll that is not frozen (default) or the month after it.
// It shows "Added to salary" until that payroll is marked paid.
export default function ClaimPayModal({ id, months }) {
  const onSubmit = d => submit(() => claimsApi.pay(id, d.month), { reload: ['claims'] });
  return (
    <Modal title={`Pay ${id} with salary`} sub="It is paid with the salary of the month you choose and shows as paid once that payroll is marked paid." submit="Add to salary" onSubmit={onSubmit}>
      <FieldGrid><Field name="month" label="Salary month" type="select" options={months.map((m, i) => [m, `${fmtMY(m)}${i === 0 ? ' (next payroll)' : ''}`])} value={months[0]} span /></FieldGrid>
    </Modal>
  );
}
