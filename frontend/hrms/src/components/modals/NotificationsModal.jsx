import Modal from '../common/Modal.jsx';
import Icon from '../common/Icon.jsx';
import { useStore, update } from '../../store/store.js';

export default function NotificationsModal() {
  const { db } = useStore();
  return (
    <Modal title="Notifications" submit="Mark all as read" onSubmit={() => { update(d => d.notifs.forEach(n => { n.read = true; })); return 'All notifications marked as read'; }}>
      <ul className="divide-y divide-line -my-2">
        {db.notifs.map(n => (
          <li key={n.id} className={`flex gap-3 py-2.5 ${n.read ? 'opacity-60' : ''}`}><span className="tile w-8 h-8" style={{ '--c': 'var(--blue)' }}><Icon name={n.ic} className="w-4 h-4" /></span><div className="flex-1 text-[12.5px]"><div className={n.read ? '' : 'font-semibold'}>{n.text}</div><div className="text-[11px] text-muted">{n.when}</div></div>{n.read ? null : <span className="w-2 h-2 rounded-full bg-acc mt-1.5" />}</li>
        ))}
      </ul>
    </Modal>
  );
}
