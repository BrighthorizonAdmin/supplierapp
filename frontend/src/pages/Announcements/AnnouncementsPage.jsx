import { useEffect, useRef } from 'react';
import { useStore } from '../../store/store.js';
import { empByName, isHR } from '../../utils/hr.js';
import { ANN_CATS } from '../../data/constants.js';
import { fmtD } from '../../utils/format.js';
import { openModal, useUiKey } from '../../utils/ui.js';
import { announcementsApi } from '../../api/services.js';
import { act } from '../../utils/act.js';
import { reload } from '../../store/sync.js';
import PageHead from '../../components/common/PageHead.jsx';
import Seg from '../../components/common/Seg.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button from '../../components/common/Button.jsx';
import { EmptyRow } from '../../components/common/Table.jsx';
import { AnnouncementModal, AnnReadsModal } from '../../components/modals/DocumentModals.jsx';

export default function AnnouncementsPage() {
  const { db, user, loading } = useStore();
  const me = user.name, hr = isHR();
  const [f, setF] = useUiKey('ann-f', 'All');
  // the server sends only announcements meant for this user (HR and Admin: all), pinned first
  const mine = db.ann;
  // opening the page marks what you can see as read (drives "Seen by"); what was new stays marked "New" for this visit
  const fresh = useRef(new Set());
  const unread = mine.filter(a => !a.read).map(a => a.id).join(',');
  useEffect(() => {
    if (!unread) return;
    const ids = unread.split(','); ids.forEach(id => fresh.current.add(id));
    announcementsApi.markRead(ids).then(() => reload('announcements')).catch(() => {});
  }, [unread]);
  const list = mine.filter(a => f === 'All' || a.cat === f);
  const pin = a => act(() => announcementsApi.pin(a.id, !a.pinned), { reload: ['announcements'] });
  const del = a => act(() => announcementsApi.remove(a.id), { reload: ['announcements'] });

  return (
    <>
      <PageHead title="Announcements" sub={hr ? 'Company and department news. Everyone in the audience sees it in the app when you publish.' : `Company news and updates for ${(empByName(me) || {}).dep || 'your team'}`}>
        <Seg uiKey="ann-f" options={['All', ...Object.keys(ANN_CATS)]} value={f} onChange={setF} />
        {hr ? <Button kind="p" icon="megaphone" onClick={() => openModal(<AnnouncementModal />)}>New announcement</Button> : null}
      </PageHead>
      {list.length ? <div className="grid lg:grid-cols-2 gap-3">{list.map(a => (
        <article key={a.id} className={`panel p-4 ${a.pinned ? 'ring-1 ring-acc/40' : ''}`}>
          <div className="flex flex-wrap items-center gap-2">{a.pinned ? <Pill tone="info" icon="pin">Pinned</Pill> : null}{fresh.current.has(a.id) || !a.read ? <Pill tone="good">New</Pill> : null}<Pill tone={ANN_CATS[a.cat] || 'neu'}>{a.cat}</Pill><span className="text-[11.5px] text-muted">{a.aud}</span><span className="flex-1" />
            {hr ? <><button type="button" className="icon-btn !shadow-none" aria-label={`Edit ${a.title}`} onClick={() => openModal(<AnnouncementModal id={a.id} />)}><Icon name="pencil" /></button><button type="button" className="icon-btn !shadow-none" aria-label={a.pinned ? 'Unpin' : 'Pin'} onClick={() => pin(a)}><Icon name={a.pinned ? 'pin-off' : 'pin'} /></button><button type="button" className="icon-btn !shadow-none" aria-label="Delete announcement" onClick={() => del(a)}><Icon name="trash-2" /></button></> : null}</div>
          <h3 className="font-display text-[15px] font-semibold mt-2">{a.title}</h3>
          <p className="text-[12.5px] leading-relaxed mt-1 whitespace-pre-line">{a.body}</p>
          <div className="flex flex-wrap items-center gap-2 mt-3 text-[11.5px] text-muted"><Avatar name={a.by} className="w-5 h-5 text-[8.5px]" /><span>{a.by} · {fmtD(a.date)}{a.edited ? ' · edited' : ''}</span>{hr && a.total !== undefined ? <><span className="flex-1" /><button type="button" className="num hover:underline hover:text-ink" onClick={() => openModal(<AnnReadsModal id={a.id} title={a.title} />)}>Seen by {a.seen} of {a.total}</button></> : null}</div>
        </article>))}</div> : <div className="panel"><EmptyRow>{!db.annLoaded && loading ? 'Loading announcements…' : f === 'All' ? 'No announcements yet.' : 'No announcements in this category.'}</EmptyRow></div>}
    </>
  );
}
