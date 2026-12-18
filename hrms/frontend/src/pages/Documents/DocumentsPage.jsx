import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../../store/store.js';
import { isHR, canUseTemplates } from '../../utils/hr.js';
import { DOC_CATS, PAL, TODAY } from '../../data/constants.js';
import { addDays, daysBetween, fmtD, fmtDY } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import { downloadDoc, saveResponse } from '../../utils/docs.js';
import { documentsApi, policiesApi, docRequestsApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act } from '../../utils/act.js';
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
import { UploadDocModal, DocVersionModal, OfferLetterModal, DocRequestModal } from '../../components/modals/DocumentModals.jsx';
import RejectModal from '../../components/modals/RejectModal.jsx';
import { submit } from '../../utils/act.js';
import { TicketModal } from '../../components/modals/HelpdeskModals.jsx';

const ICONS = [['file-pen', 'blue'], ['contact', 'red'], ['award', 'green'], ['book-open', 'indigo'], ['receipt', 'orange']];

// Documents. Admin, HR and managers see it as a tab inside Employees (embedded), with letter templates on top;
// employees open it from the sidebar for their own documents and company policies.
export default function DocumentsPage({ embedded }) {
  const { db, user } = useStore();
  const me = user.name;
  const [cat, setCat] = useUiKey('doc-cat', 'All');
  const [q, setQ] = useState('');
  // personal documents (GET /api/employees/sync) and company policies (GET /api/policies)
  const vis = [...db.docs, ...db.policyDocs].filter(d => d.emp === 'All' || isHR() || d.emp === me || !d.restricted);
  const list = vis.filter(d => cat === 'All' || d.cat === cat).filter(d => matches(q, d.title, d.emp === 'All' ? 'Everyone' : d.emp, d.cat, d.by)).sort((a, b) => b.date.localeCompare(a.date));
  const cnt = c => vis.filter(d => d.cat === c).length;
  const exp = vis.filter(d => d.expiry && d.expiry <= addDays(TODAY, 60)).sort((a, b) => a.expiry.localeCompare(b.expiry));
  const pols = db.policyDocs, N = db.emp.filter(e => e.st !== 'Exited').map(e => e.name);

  const download = async d => {
    try { const f = d.policy ? await saveResponse(await policiesApi.download(d.id), d.fileName) : await downloadDoc(d.id, d.fileName || d.title); toast('Downloading ' + f); }
    catch (err) { toast(errorText(err)); }
  };
  // DELETE /api/documents/:id (HR, Admin); the file is kept on the server and the record is marked deleted
  const del = d => act(() => (d.policy ? policiesApi.remove(d.id) : documentsApi.remove(d.id)), { reload: [d.policy ? 'policies' : 'core'] });
  const ack = p => act(() => policiesApi.acknowledge(p.id), { reload: ['policies'] });
  const nudge = d => act(() => (d.policy ? policiesApi.remind(d.id) : documentsApi.remind(d.id)));

  return (
    <>
      {embedded ? null : <PageHead title="Documents" sub={isHR() ? 'Every employee document in one place. Identity and tax papers are restricted, and opening someone else’s is written to the audit log.' : 'Your documents and company policies. Only you, HR and Admin can see your personal documents.'}>
        {isHR() ? <Button kind="p" icon="upload" onClick={() => openModal(<UploadDocModal />)}>Upload document</Button> : <Button icon="file-plus" onClick={() => openModal(<TicketModal cat="HR assistance" subj="Request: experience or salary letter" />)}>Request a document</Button>}
      </PageHead>}
      {canUseTemplates() ? <Templates /> : null}
      <DocRequests />
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-3">
        {DOC_CATS.map((c, i) => <button key={c} type="button" className={`panel p-3.5 text-left hover:ring-2 hover:ring-acc/30 ${cat === c ? 'ring-2 ring-acc' : ''}`} onClick={() => setCat(cat === c ? 'All' : c)}><Tile icon={ICONS[i][0]} color={ICONS[i][1]} /><div className="text-[12.5px] font-semibold mt-2">{c}</div><div className="text-[11.5px] text-muted num">{cnt(c)} file{cnt(c) === 1 ? '' : 's'}</div></button>)}
      </div>
      <Card flush>
        <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line"><SearchBox placeholder="Search documents or people" id="docSearch" value={q} onChange={setQ} /><Seg uiKey="doc-cat" options={['All', ...DOC_CATS]} value={cat} onChange={setCat} />{embedded && isHR() ? <><span className="flex-1" /><Button kind="p" icon="upload" onClick={() => openModal(<UploadDocModal />)}>Upload document</Button></> : null}</div>
        {list.length ? <Table cols={['Document', 'Employee', 'Category', 'Added', 'By', 'Access', '']}>
          {list.map(d => <tr key={d.id} className="hover:bg-ink/[.02]">
            <Td><div className="flex items-center gap-2.5"><span className="tile w-8 h-8" style={{ '--c': d.restricted ? PAL.red : PAL.blue }}><Icon name={d.restricted ? 'file-lock' : 'file-text'} className="w-4 h-4" /></span><div><div className="font-semibold">{d.title}</div><div className="text-[11px] text-muted">{d.size || ''}{d.vers && d.vers.length ? ` · v${d.vers.length + 1}` : ''}</div></div></div></Td>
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
              {isHR() ? <><IconButton icon="bell-ring" label="Remind people who have not acknowledged" onClick={() => nudge(p)} /><IconButton icon="upload" label="Upload a new version" onClick={() => openModal(<DocVersionModal id={p.id} />)} /></> : null}
            </li>); })}</ul> : <EmptyRow>No policies.</EmptyRow>}
        </Card>
        <Card title="Expiring documents" sub="Licences, passports, certifications and insurance">
          {exp.length ? <ul className="divide-y divide-line -my-1">{exp.map(d => { const n = daysBetween(TODAY, d.expiry); return (
            <li key={d.id} className="flex items-center gap-3 py-2"><Tile icon={d.restricted ? 'file-lock' : 'file-text'} color={n < 0 ? 'red' : 'orange'} /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold truncate">{d.title}</div><div className="text-[11.5px] text-muted">{d.emp} · expires {fmtDY(d.expiry)}</div></div>
              <Pill tone={n < 0 ? 'bad' : n <= 30 ? 'warn' : 'neu'}>{n < 0 ? 'Expired' : `In ${n} d`}</Pill>
              {isHR() ? <IconButton icon="bell-ring" label={'Remind ' + d.emp} onClick={() => nudge(d)} /> : null}</li>); })}</ul> : <div className="text-[12.5px] text-muted">Nothing expires in the next 60 days.</div>}
        </Card>
      </div>
    </>
  );
}

// HR-032: document requests. HR sees everyone's and can ask for more or cancel; an employee sees their own and uploads against them.
function DocRequests() {
  const hr = isHR();
  const [items, setItems] = useState(null), [err, setErr] = useState('');
  const load = useCallback(() => docRequestsApi.list().then(r => setItems(r.items || [])).catch(e => setErr(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  if (!hr && !(items || []).some(r => r.status === 'Open')) return null;
  const shown = (items || []).filter(r => r.status === 'Open' || (hr && r.submittedAt && daysBetween(String(r.submittedAt).slice(0, 10), TODAY) <= 30));
  const cancel = r => openModal(<RejectModal title={`Cancel the request for ${r.title}`} submit="Cancel request" onReject={reason => submit(() => docRequestsApi.cancel(r.id, reason)).then(m => { load(); return m; })} />);
  return (
    <Card title={hr ? 'Document requests' : 'Documents HR asked you for'} sub={hr ? 'Open requests and those submitted in the last 30 days' : 'Upload each one here; HR is told when it arrives'} className="mb-3" flush
      action={hr ? <Button kind="p" icon="file-plus" onClick={() => openModal(<DocRequestModal onDone={load} />)}>Request from employee</Button> : null}>
      {err ? <EmptyRow><span className="x-bad">{err}</span></EmptyRow> : items === null ? <EmptyRow>Loading…</EmptyRow> : shown.length ? <Table cols={[...(hr ? ['Employee'] : []), 'Document', 'Category', 'Due', 'Status', '']}>
        {shown.map(r => <tr key={r.id} data-docreq={r.id}>
          {hr ? <Td><PersonCell name={r.name} /></Td> : null}
          <Td><div className="font-semibold text-[12.5px]">{r.title}</div>{r.note ? <div className="text-[11.5px] text-muted">{r.note}</div> : null}</Td>
          <Td><Pill tone="neu">{r.cat}</Pill></Td>
          <Td className="num whitespace-nowrap">{r.due ? `${fmtD(r.due)} ${r.due.slice(0, 4)}` : '—'}</Td>
          <Td>{r.status === 'Submitted' ? <Pill tone="good" icon="check">Submitted</Pill> : r.overdue ? <Pill tone="bad">Overdue</Pill> : <Pill tone="warn">Waiting</Pill>}</Td>
          <Td className="text-right whitespace-nowrap">{r.status === 'Open' ? (hr ? <Button kind="s !h-7" icon="x" onClick={() => cancel(r)}>Cancel</Button> : <Button kind="p !h-7" icon="upload" onClick={() => openModal(<UploadDocModal req={r} onDone={load} />)}>Upload</Button>) : null}</Td>
        </tr>)}
      </Table> : <EmptyRow>No open requests.</EmptyRow>}
    </Card>
  );
}

// letter templates: fill in a few details and the letter is generated (Admin, HR and managers only)
const TEMPLATES = [
  { id: 'offer-intern', title: 'Internship offer letter', sub: 'Name, start and end date. Position, stipend and reporting are prefilled.', icon: 'file-pen-line', color: 'indigo', open: () => openModal(<OfferLetterModal />) }
];
function Templates() {
  return (
    <Card title="Templates" sub="Generate standard letters. Only Admin, HR and managers can see these." className="mb-3">
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {TEMPLATES.map(t => (
          <div key={t.id} className="rounded-[12px] p-3.5 shadow-[0_0_0_1px_var(--hair)] flex items-start gap-3">
            <Tile icon={t.icon} color={t.color} />
            <div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold">{t.title}</div><div className="text-[11.5px] text-muted mt-0.5">{t.sub}</div>
              <Button kind="p !h-7 mt-2.5" icon="wand-sparkles" onClick={t.open}>Generate</Button></div>
          </div>
        ))}
      </div>
    </Card>
  );
}
