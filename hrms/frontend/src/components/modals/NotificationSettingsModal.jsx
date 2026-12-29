import { useEffect, useState } from 'react';
import Modal from '../common/Modal.jsx';
import Icon from '../common/Icon.jsx';
import Pill from '../common/Pill.jsx';
import { useStore } from '../../store/store.js';
import { notificationsApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { closeModal, toast } from '../../utils/ui.js';
import { pushSupport, permission, currentHash, enablePush, disablePushHere } from '../../utils/push.js';
import { fmtDY } from '../../utils/format.js';

const WHY = 'Get leave decisions, approvals waiting for you, attendance and payroll updates, announcements and reminders on this computer or phone, even when Buvvas HRMS is not open. Your browser will ask once; only notifications are requested, nothing else (no camera, microphone or location).';
const BLOCKED = 'Notifications are blocked for this site in your browser, so it will not ask again. To allow them: on a computer, click the icon at the left of the address bar › Site settings › Notifications › Allow. On Android Chrome: ⋮ › Settings › Site settings › Notifications. On an iPhone: Settings › Notifications › Buvvas HRMS. Then come back and turn them on.';
const UNSUPPORTED = {
  insecure: 'Notifications need a secure (https) address. Open Buvvas HRMS at its https address to turn them on.',
  'ios-install': 'On an iPhone or iPad (iOS 16.4 or later), add Buvvas HRMS to the Home Screen first: Share › Add to Home Screen. Then open it from the Home Screen and turn notifications on there.',
  unsupported: 'This browser cannot show push notifications. You will still see every notification in the bell.',
};

// Notification settings of the signed-in person: this device, all their devices, and which kinds of notification they get.
export default function NotificationSettingsModal() {
  const { auth } = useStore();
  const uid = auth.user && auth.user.id;
  const sup = pushSupport();
  const [perm, setPerm] = useState(permission());
  const [here, setHere] = useState('');
  const [devices, setDevices] = useState(null);
  const [prefs, setPrefs] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try {
      const [d, p, h] = await Promise.all([notificationsApi.pushDevices(), notificationsApi.prefs(), currentHash().catch(() => '')]);
      setDevices(d.items); setPrefs(p); setHere(h); setPerm(permission());
    } catch (err) { toast(errorText(err)); }
  };
  useEffect(() => { load(); }, []);
  const onHere = !!here && (devices || []).some(d => d.endpointHash === here);
  const run = async fn => { if (busy) return; setBusy(true); try { await fn(); } finally { setBusy(false); await load(); } };
  const turnOn = () => run(async () => {
    try { const r = await enablePush(uid); toast(r.message || 'Notifications are on'); }
    catch (err) { toast(err.code === 'denied' ? 'Notifications are blocked in this browser. See how to allow them below.' : err.code === 'dismissed' ? 'Notifications stay off: the browser permission was not given.' : err.code === 'server' ? 'Push notifications are not set up on the server yet.' : UNSUPPORTED[err.code] || errorText(err)); }
  });
  const turnOff = () => run(async () => { await disablePushHere(uid); toast('Notifications are off on this device'); });
  const test = () => run(async () => { try { toast((await notificationsApi.pushTest()).message); } catch (err) { toast(errorText(err)); } });
  const remove = d => run(async () => { try { toast((await notificationsApi.pushRemoveDevice(d.id)).message); if (d.endpointHash === here) await disablePushHere(uid); } catch (err) { toast(errorText(err)); } });
  const save = body => run(async () => { try { const r = await notificationsApi.setPrefs(body); setPrefs(r); toast(r.message); } catch (err) { toast(errorText(err)); } });
  const setCat = (key, ch, on) => save({ categories: { [key]: { [ch]: on } } });

  return (
    <Modal title="Notification settings" sub="Which notifications you get, and where" wide footer={<button type="button" className="btn btn-p" data-close="" onClick={closeModal}>Done</button>}>
      <section className="mb-5" data-push-here>
        <div className="text-[12px] font-semibold text-muted mb-2">This device</div>
        {!sup.ok ? <p className="text-[12.5px] rounded-[10px] t-neu p-3" data-push-unsupported={sup.reason}>{UNSUPPORTED[sup.reason]}</p>
          : onHere ? <div className="flex flex-wrap items-center gap-2"><Pill tone="good" icon="bell-ring">On for this device</Pill><span className="flex-1" />
            <button type="button" className="btn btn-s" disabled={busy} onClick={test} data-push-test><Icon name="send" />Send a test</button>
            <button type="button" className="btn btn-s" disabled={busy} onClick={turnOff} data-push-off><Icon name="bell-off" />Turn off here</button></div>
          : perm === 'denied' ? <p className="text-[12.5px] rounded-[10px] t-warn p-3" data-push-blocked>{BLOCKED}</p>
          : <div className="rounded-[10px] border border-line p-3"><p className="text-[12.5px] mb-3">{WHY}</p>
            <button type="button" className="btn btn-p" disabled={busy} onClick={turnOn} data-push-on><Icon name="bell-ring" />Turn on notifications on this device</button></div>}
      </section>
      {prefs ? <section className="mb-5">
        <label className="flex items-center gap-2 text-[12.5px] mb-2"><input type="checkbox" checked={prefs.pushEnabled} onChange={e => save({ pushEnabled: e.target.checked })} data-push-master />Send notifications to my devices</label>
        <div className="text-[12px] font-semibold text-muted mb-1.5 mt-3">My devices</div>
        {devices && devices.length ? <ul className="divide-y divide-line" data-push-devices>{devices.map(d => <li key={d.id} className="flex flex-wrap items-center gap-2 py-2 text-[12.5px]" data-device={d.id}>
          <Icon name={/Android|iPhone|iPad/.test(d.label) ? 'smartphone' : 'monitor'} className="w-4 h-4 text-muted" />
          <div className="flex-1 min-w-[160px]"><div className="font-medium">{d.label}{d.endpointHash === here ? <span className="text-muted font-normal"> · this device</span> : null}</div><div className="text-[11.5px] text-muted">Added {fmtDY(String(d.added).slice(0, 10))}{d.lastDelivered ? ` · last notification ${fmtDY(String(d.lastDelivered).slice(0, 10))}` : ''}</div></div>
          <button type="button" className="btn btn-s" disabled={busy} onClick={() => remove(d)}><Icon name="trash-2" />Remove</button></li>)}</ul>
          : <p className="text-[12.5px] text-muted">No device gets notifications yet.</p>}
      </section> : <p className="text-[12.5px] text-muted">Loading…</p>}
      {prefs ? <section data-prefs>
        <div className="text-[12px] font-semibold text-muted mb-1.5">What you get</div>
        <div className="overflow-x-auto"><table className="w-full text-[12.5px]"><thead><tr className="text-[11.5px] text-muted text-left"><th className="py-1.5 font-semibold">Kind</th><th className="py-1.5 px-2 font-semibold text-center">In the app</th><th className="py-1.5 px-2 font-semibold text-center">On my devices</th></tr></thead>
          <tbody>{prefs.categories.map(c => <tr key={c.key} className="border-t border-line" data-cat={c.key}>
            <td className="py-2 pr-2">{c.label}{c.essential ? <span className="block text-[11px] text-muted">Always on: security and official HR messages</span> : null}</td>
            {['inApp', 'push'].map(ch => <td key={ch} className="py-2 px-2 text-center"><input type="checkbox" aria-label={`${c.label}: ${ch === 'inApp' ? 'in the app' : 'on my devices'}`} checked={c[ch]} disabled={c.essential || busy || (ch === 'push' && !prefs.pushEnabled)} onChange={e => setCat(c.key, ch, e.target.checked)} data-ch={ch} /></td>)}
          </tr>)}</tbody></table></div>
        <p className="text-[11.5px] text-muted mt-2">Email notifications will be added here once email is connected.</p>
      </section> : null}
    </Modal>
  );
}
