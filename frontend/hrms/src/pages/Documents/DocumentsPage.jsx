import { useState } from 'react';
import { useStore, update, audit, notify } from '../../store/store.js';
import { isHR } from '../../utils/hr.js';
import { DOC_CATS, PAL, TODAY } from '../../data/constants.js';
import { addDays, daysBetween, fmtD, fmtDY } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import { DOCFILES } from '../../utils/docs.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Tile from '../../components/common/Tile.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import { Progress } from '../../components/common/misc.jsx';
import { UploadDocModal, DocVersionModal } from '../../components/modals/DocumentModals.jsx';
import { TicketModal } from '../../components/modals/HelpdeskModals.jsx';

const ICONS = [['file-pen', 'blue'], ['contact', 'red'], ['award', 'green'], ['book-open', 'indigo'], ['receipt', 'orange']];

export default function DocumentsPage() {
  const { db, user } = useStore();
  const me = user.name;
  const [cat, setCat] = useUiKey('doc-cat', 'All');
  const [q, setQ] = useState('');
  const vis = db.docs.filter(d => d.emp === 'All' || isHR() || d.emp === me);
  const list = vis.filter(d => cat === 'All' || d.cat === cat).filter(d => matches(q, d.title, d.emp === 'All' ? 'Everyone' : d.emp, d.cat, d.by)).sort((a, b) => b.date.localeCompare(a.date));
  const cnt = c => vis.filter(d => d.cat === c).length;
  const exp = vis.filter(d => d.expiry && d.expiry <= addDays(TODAY, 60)).sort((a, b) => a.expiry.localeCompare(b.expiry));
  const pols = db.docs.filter(d => d.cat === 'Company policies'), N = db.emp.filter(e => e.st !== 'Exited').map(e => e.name);

  const download = d => {
    if (d.restricted && d.emp !== me) update(x => audit(x, 'Documents', `Opened restricted document: ${d.title} (${d.emp})`, d.id));
    const f = DOCFILES[d.id];
    if (f) { const a = document.createElement('a'); a.href = f.url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); toast('Downloading ' + f.name); }
    else toast('Sample record: no file is stored for it in this mockup');
  };
  const del = d => { update(x => { x.docs = x.docs.filter(z => z.id !== d.id); audit(x, 'Documents', `Deleted "${d.title}" (${d.emp === 'All' ? 'everyone' : d.emp})`, d.id); }); toast(`${d.title} deleted`); };
  const ack = p => { update(x => { (x.acks[p.id] = x.acks[p.id] || []).push(me); audit(x, 'Documents', `Acknowledged "${p.title}" v${p.ver || 1}`, p.id); }); toast('Thanks. Your acknowledgement is recorded.'); };
  const nudge = (ic, t, rec) => { update(x => { if (rec) audit(x, 'Documents', rec.text, rec.id); notify(x, ic, t); }); toast('Reminder sent'); };

  return (
    <>
      <PageHead title="Documents" sub={isHR() ? 'Every employee document in one place. Identity and tax papers are restricted, and opening someone else’s is written to the audit log.' : 'Your documents and company policies. Only you, HR and Admin can see your personal documents.'}>
        {isHR() ? <Button kind="p" icon="upload" onClick={() => openModal(<UploadDocModal />)}>Upload document</Button> : <Button icon="file-plus" onClick={() => openModal(<TicketModal cat="HR assistance" subj="Request: experience or salary letter" />)}>Request a document</Button>}
      </PageHead>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-3">
        {DOC_CATS.map((c, i) => <button key={c} type="button" className={`panel p-3.5 text-left hover:ring-2 hover:ring-acc/30 ${cat === c ? 'ring-2 ring-acc' : ''}`} onClick={() => setCat(cat === c ? 'All' : c)}><Tile icon={ICONS[i][0]} color={ICONS[i][1]} /><div className="text-[12.5px] font-semibold mt-2">{c}</div><div className="text-[11.5px] text-muted num">{cnt(c)} file{cnt(c) === 1 ? '' : 's'}</div></button>)}
      </div>
      <Card flush>
        <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line"><SearchBox placeholder="Search documents or people" id="docSearch" value={q} onChange={setQ} /><Seg uiKey="doc-cat" options={['All', ...DOC_CATS]} value={cat} onChange={setCat} /></div>
        {list.length ? <Table cols={['Document', 'Employee', 'Category', 'Added', 'By', 'Access', '']}>
          {list.map(d => <tr key={d.id} className="hover:bg-ink/[.02]">
            <Td><div className="flex items-center gap-2.5"><span className="tile w-8 h-8" style={{ '--c': d.restricted ? PAL.red : PAL.blue }}><Icon name={d.restricted ? 'file-lock' : 'file-text'} className="w-4 h-4" /></span><div><div className="font-semibold">{d.title}</div><div className="text-[11px] text-muted">{d.size || ''}{DOCFILES[d.id] ? ' · file attached' : ''}</div></div></div></Td>
            <Td>{d.emp === 'All' ? <span className="text-muted">Everyone</span> : <PersonCell name={d.emp} />}</Td>
            <Td><Pill tone={d.cat === 'Company policies' ? 'info' : 'neu'}>{d.cat}</Pill></Td>
            <Td className="num text-muted whitespace-nowrap">{fmtD(d.date)} {d.date.slice(0, 4)}</Td>
            <Td className="whitespace-nowrap">{d.by}</Td>
            <Td>{d.restricted ? <Pill tone="bad" icon="lock">Restricted</Pill> : <Pill tone="neu">{d.emp === 'All' ? 'Everyone' : 'Employee and HR'}</Pill>}</Td>
            <Td><div className="flex gap-1"><button type="button" className="icon-btn" aria-label={`Download ${d.title}`} onClick={() => download(d)}><Icon name="download" /></button>{isHR() ? <button type="button" className="icon-btn" aria-label={`Delete ${d.title}`} onClick={() => del(d)}><Icon name="trash-2" /></button> : null}</div></Td>
          </tr>)}
        </Table> : <EmptyRow>No documents in this view.</EmptyRow>}
      </Card>
      <div className="grid xl:grid-cols-[1.3fr_1fr] gap-3 mt-3 items-start">
        <Card title="Policy acknowledgements" sub="A new version asks everyone to acknowledge again">
          {pols.length ? <ul className="divide-y divide-line -my-1">{pols.map(p => { const acks = (db.acks[p.id] || []).filter(n => N.includes(n)), mine = acks.includes(me); return (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5">
              <div className="flex-1 min-w-[200px]"><div className="text-[12.5px] font-semibold">{p.title} <span className="text-[11px] font-normal text-muted">v{p.ver || 1} · {fmtDY(p.date)}</span></div><div className="mt-1.5 flex items-center gap-2"><div className="w-40"><Progress pct={acks.length / N.length * 100} className={acks.length === N.length ? 'bg-good' : 'bg-acc'} /></div><span className="text-[11px] text-muted num">{acks.length} of {N.length} read and accepted</span></div></div>
              {mine ? <Pill tone="good" icon="check">Acknowledged</Pill> : <Button kind="p !h-7" icon="check" onClick={() => ack(p)}>I have read this</Button>}
              {isHR() ? <><IconButton icon="bell-ring" label="Remind people who have not acknowledged" onClick={() => nudge('book-open', `Reminder: please read and acknowledge ${p.title}`)} /><IconButton icon="upload" label="Upload a new version" onClick={() => openModal(<DocVersionModal id={p.id} />)} /></> : null}
            </li>); })}</ul> : <EmptyRow>No policies.</EmptyRow>}
        </Card>
        <Card title="Expiring documents" sub="Licences, passports, certifications and insurance">
          {exp.length ? <ul className="divide-y divide-line -my-1">{exp.map(d => { const n = daysBetween(TODAY, d.expiry); return (
            <li key={d.id} className="flex items-center gap-3 py-2"><Tile icon={d.restricted ? 'file-lock' : 'file-text'} color={n < 0 ? 'red' : 'orange'} /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold truncate">{d.title}</div><div className="text-[11.5px] text-muted">{d.emp} · expires {fmtDY(d.expiry)}</div></div>
              <Pill tone={n < 0 ? 'bad' : n <= 30 ? 'warn' : 'neu'}>{n < 0 ? 'Expired' : `In ${n} d`}</Pill>
              {isHR() ? <IconButton icon="bell-ring" label={'Remind ' + d.emp} onClick={() => nudge('file-clock', `Reminder to ${d.emp}: ${d.title} expires ${fmtD(d.expiry)}`, { id: d.id, text: `Sent expiry reminder for ${d.title} (${d.emp})` })} /> : null}</li>); })}</ul> : <div className="text-[12.5px] text-muted">Nothing expires in the next 60 days.</div>}
        </Card>
      </div>
    </>
  );
}
