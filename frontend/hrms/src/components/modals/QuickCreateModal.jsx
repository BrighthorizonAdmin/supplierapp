import Modal from '../common/Modal.jsx';
import Icon from '../common/Icon.jsx';
import { navigate } from '../../utils/nav.js';
import { canOpen } from '../../utils/hr.js';
import { openModal, closeModal, toast } from '../../utils/ui.js';
import { ApplyLeaveModal } from './LeaveModals.jsx';
import { TicketModal } from './HelpdeskModals.jsx';
import { CorrectionModal } from './AttendanceModals.jsx';

// "Create new" picker behind the top bar's New button, same layout as the original.
// Only the People & HR entries are kept: CRM and Finance are not part of this app.
const ITEMS = [
  ['employee', 'users', 'Employee', 'Add to HRMS', () => { if (!canOpen('hr-employees')) { toast('Only HR and managers can add employees'); return; } closeModal(); navigate('/hr-employees/new'); }],
  ['leave', 'plane', 'Leave request', 'Apply for time off', () => openModal(<ApplyLeaveModal />)],
  ['ticket', 'life-buoy', 'HR request', 'Payroll, IT, assets, HR help', () => openModal(<TicketModal />)],
  ['correction', 'clock', 'Attendance fix', 'Correct a missed punch', () => openModal(<CorrectionModal />)]
];

export default function QuickCreateModal() {
  return (
    <Modal title="Create new" sub="Pick what you want to add">
      <div className="grid grid-cols-2 gap-2">
        {ITEMS.map(([k, ic, t, d, go]) => (
          <button key={k} type="button" data-modal={k} onClick={go} className="flex items-start gap-3 p-3 rounded-[10px] text-left shadow-[0_0_0_1px_var(--hair)] hover:bg-[rgb(var(--fill))]">
            <span className="tile w-8 h-8" style={{ '--c': 'var(--blue)' }}><Icon name={ic} className="w-4 h-4" /></span>
            <span><span className="block text-[13px] font-semibold">{t}</span><span className="block text-[11.5px] text-muted">{d}</span></span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
