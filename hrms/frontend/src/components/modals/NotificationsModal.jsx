import Modal from '../common/Modal.jsx';
import Icon from '../common/Icon.jsx';
import { useStore } from '../../store/store.js';
import { notificationsApi } from '../../api/services.js';
import { reload } from '../../store/sync.js';
import { submit } from '../../utils/act.js';
import { closeModal, openModal } from '../../utils/ui.js';
import NotificationSettingsModal from './NotificationSettingsModal.jsx';
import { EmailSettingsModal } from './EmailModals.jsx';
import { navigate } from '../../utils/nav.js';

// Your notifications from the server. Opening one marks it read and goes to its screen.
export default function NotificationsModal() {
  const { db } = useStore();
  const open = n => { (n.read ? Promise.resolve() : notificationsApi.read([n.id]).then(() => reload('notifications'))).catch(() => {}); if (n.link) { closeModal(); navigate('/' + n.link); } };
  return (
    <Modal title="Notifications" submit={db.notifs.some(n => !n.read) ? 'Mark all as read' : undefined} onSubmit={() => submit(() => notificationsApi.read('all'), { reload: ['notifications'] }).then(() => 'All notifications marked as read')}>
      <div className="flex flex-wrap justify-end gap-1 -mt-1 mb-2"><button type="button" className="btn btn-g" data-email-settings="" onClick={() => openModal(<EmailSettingsModal />)}><Icon name="mail" />Email settings</button><button type="button" className="btn btn-g" data-notify-settings="" onClick={() => openModal(<NotificationSettingsModal />)}><Icon name="settings-2" />Notification settings</button></div>
      {db.notifs.length ? <ul className="divide-y divide-line -my-2">
        {db.notifs.map(n => (
          <li key={n.id}><button type="button" className={`w-full text-left flex gap-3 py-2.5 hover:bg-ink/[.02] ${n.read ? 'opacity-60' : ''}`} onClick={() => open(n)}><span className="tile w-8 h-8" style={{ '--c': 'var(--blue)' }}><Icon name={n.ic} className="w-4 h-4" /></span><div className="flex-1 text-[12.5px]"><div className={n.read ? '' : 'font-semibold'}>{n.text}</div><div className="text-[11px] text-muted">{n.when}</div></div></button></li>
        ))}
      </ul> : <p className="text-[12.5px] text-muted">No notifications yet.</p>}
    </Modal>
  );
}
