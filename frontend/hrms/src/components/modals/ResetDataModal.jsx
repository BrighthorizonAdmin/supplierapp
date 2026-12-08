import Modal from '../common/Modal.jsx';
import { resetData } from '../../store/store.js';

export default function ResetDataModal() {
  return (
    <Modal title="Reset demo data?" sub="Everything you added or changed in this browser is replaced with the original sample data." submit="Reset data" danger onSubmit={() => { resetData(); return 'Demo data reset'; }}>
      <p className="text-[12.5px] text-muted">Leads, employees, pipeline, quotations, leave, holidays, invoices, payments and users go back to the sample set.</p>
    </Modal>
  );
}
