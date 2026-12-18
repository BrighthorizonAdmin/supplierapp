import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';

// "Reason for rejection" popup. onReject(reason) does the work and returns the toast text.
export default function RejectModal({ onReject, title = 'Reason for rejection', submit = 'Reject', note = '' }) {
  return (
    <Modal title={title} sub="The person sees this reason." submit={submit} danger onSubmit={d => onReject(d.reason.trim())}>
      {note ? <p className="text-[12px] text-amber-700 bg-amber-50 rounded-md px-3 py-2 mb-3" data-locked-note>{note}</p> : null}
      <FieldGrid><Field name="reason" label="Reason" type="textarea" req span /></FieldGrid>
    </Modal>
  );
}
