import { useEffect } from 'react';
import { useStore, update, audit } from '../../store/store.js';
import { empByName, isHR } from '../../utils/hr.js';
import { ANN_CATS } from '../../data/constants.js';
import { fmtD } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import PageHead from '../../components/common/PageHead.jsx';
import Seg from '../../components/common/Seg.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button from '../../components/common/Button.jsx';
import { EmptyRow } from '../../components/common/Table.jsx';
import { AnnouncementModal } from '../../components/modals/DocumentModals.jsx';
import { annFor } from '../MyWorkspace/MyWorkspacePage.jsx';

export default function AnnouncementsPage() {
  const { db, user } = useStore();
  const me = user.name;
  const [f, setF] = useUiKey('ann-f', 'All');
  const mine = isHR() ? [...db.ann].sort((a, b) => (b.pinned - a.pinned) || b.date.localeCompare(a.date)) : annFor(db, me);
  // opening the page marks what you can see as read (drives "Seen by")
  const unread = mine.filter(a => !(a.reads || []).includes(me)).map(a => a.id).join(',');
  useEffect(() => { if (unread) update(d => d.ann.forEach(a => { if (unread.split(',').includes(a.id)) { a.reads = a.reads || []; a.reads.push(me); } })); }, [unread, me]);
  const list = mine.filter(a => f === 'All' || a.cat === f);
  const total = a => db.emp.filter(e => e.st !== 'Resigned' && (a.aud === 'All company' || e.dep === a.aud)).length;
  const pin = a => { update(d => { const x = d.ann.find(z => z.id === a.id); x.pinned = !x.pinned; }); toast(!a.pinned ? 'Pinned to the top' : 'Unpinned'); };
  const del = a => { update(d => { d.ann = d.ann.filter(z => z.id !== a.id); audit(d, 'Announcements', `Deleted "${a.title}"`, a.id); }); toast('Announcement deleted'); };

  return (
    <>
      <PageHead title="Announcements" sub={isHR() ? 'Company and department news. Everyone in the audience gets a notification when you publish.' : `Company news and updates for ${(empByName(me) || {}).dep || 'your team'}`}>
        <Seg uiKey="ann-f" options={['All', ...Object.keys(ANN_CATS)]} value={f} onChange={setF} />
        {isHR() ? <Button kind="p" icon="megaphone" onClick={() => openModal(<AnnouncementModal />)}>New announcement</Button> : null}
      </PageHead>
      {list.length ? <div className="grid lg:grid-cols-2 gap-3">{list.map(a => (
        <article key={a.id} className={`panel p-4 ${a.pinned ? 'ring-1 ring-acc/40' : ''}`}>
          <div className="flex flex-wrap items-center gap-2">{a.pinned ? <Pill tone="info" icon="pin">Pinned</Pill> : null}<Pill tone={ANN_CATS[a.cat] || 'neu'}>{a.cat}</Pill><span className="text-[11.5px] text-muted">{a.aud}</span><span className="flex-1" />
            {isHR() ? <><button type="button" className="icon-btn !shadow-none" aria-label={a.pinned ? 'Unpin' : 'Pin'} onClick={() => pin(a)}><Icon name={a.pinned ? 'pin-off' : 'pin'} /></button><button type="button" className="icon-btn !shadow-none" aria-label="Delete announcement" onClick={() => del(a)}><Icon name="trash-2" /></button></> : null}</div>
          <h3 className="font-display text-[15px] font-semibold mt-2">{a.title}</h3>
          <p className="text-[12.5px] leading-relaxed mt-1">{a.body}</p>
          <div className="flex flex-wrap items-center gap-2 mt-3 text-[11.5px] text-muted"><Avatar name={a.by} className="w-5 h-5 text-[8.5px]" /><span>{a.by} · {fmtD(a.date)}</span>{isHR() ? <><span className="flex-1" /><span className="num">Seen by {Math.min((a.reads || []).length, total(a))} of {total(a)}</span></> : null}</div>
        </article>))}</div> : <div className="panel"><EmptyRow>No announcements in this category.</EmptyRow></div>}
    </>
  );
}
