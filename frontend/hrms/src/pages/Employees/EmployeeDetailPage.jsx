import { Link, Navigate, useParams } from 'react-router-dom';
import Card from '../../components/common/Card.jsx';
import Avatar from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Tile from '../../components/common/Tile.jsx';
import Button from '../../components/common/Button.jsx';
import Pill, { StatusPill } from '../../components/common/Pill.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import { KvRow } from '../../components/common/misc.jsx';
import ExitCard from '../../components/exit/ExitCard.jsx';
import { EmpChangeModal, ProbationModal, CorrectionRequestModal, MyDetailsModal } from '../../components/modals/EmployeeChangeModals.jsx';
import { ExitNewModal, ResignModal, MarkResignedModal } from '../../components/modals/ExitModals.jsx';
import { UploadDocModal } from '../../components/modals/DocumentModals.jsx';
import { TicketModal } from '../../components/modals/HelpdeskModals.jsx';
import { PolicyAcks } from '../Documents/DocumentsPage.jsx';
import { useStore, update, audit } from '../../store/store.js';
import { isHR, canOpen, canApproveFor, inScope, empDocs, shiftOf, salary, probEnd, HIST_IC } from '../../utils/hr.js';
import { EX_TONE, exitActive } from '../../utils/exit.js';
import { fmtD, fmtDY, fmt12, inr } from '../../utils/format.js';
import { DOCFILES } from '../../utils/docs.js';
import { PAL } from '../../data/constants.js';
import { openModal, toast } from '../../utils/ui.js';

// One employee on a full page, split into tabs. To add a tab, add an entry to TABS and a case in the body.
const TABS = [['overview', 'Overview'], ['documents', 'Documents'], ['resignation', 'Resignation'], ['history', 'History']];

// a titled block of label/value rows in two columns
function Section({ title, note, left, right }) {
  return (
    <Card title={title} sub={note}>
      <div className="grid sm:grid-cols-2 gap-x-8">
        <div className="divide-y divide-line">{left.map(([a, b]) => <KvRow key={a} label={a}>{b}</KvRow>)}</div>
        <div className="divide-y divide-line">{right.map(([a, b]) => <KvRow key={a} label={a}>{b}</KvRow>)}</div>
      </div>
    </Card>
  );
}

export default function EmployeeDetailPage() {
  const { id, tab = 'overview' } = useParams();
  const { db, user } = useStore();
  const e = db.emp.find(x => x.id === id);
  const back = canOpen('hr-employees') ? '/hr-employees' : '/hr-me';
  if (!e) return <Card><p className="text-[12.5px] text-muted pt-4">No employee has the ID {id}. <Link to={back} className="text-acc hover:underline">Go back</Link></p></Card>;

  const self = e.name === user.name, priv = isHR() || self;
  // documents: HR and the person; resignation: HR, the person and whoever approves for them
  const can = { overview: true, history: true, documents: priv, resignation: priv || canApproveFor(e.name) };
  const tabs = TABS.filter(([k]) => can[k]);
  if (!can[tab]) return <Navigate to={`/hr-employees/${e.id}`} replace />;

  const docs = empDocs(e).filter(d => !d.restricted || priv);
  const exits = db.exits.filter(x => x.name === e.name);
  const openExit = exits.find(exitActive);
  const resigned = e.st === 'Resigned';
  const count = { documents: docs.length, resignation: openExit ? '1 open' : '' };

  const actions = <>
    {self && !resigned ? <Button icon="file-pen" onClick={() => openModal(<CorrectionRequestModal id={e.id} />)}>Request a correction</Button> : null}
    {self && !resigned ? <Button icon="pencil" onClick={() => openModal(<MyDetailsModal id={e.id} />)}>Edit my details</Button> : null}
    {e.st === 'Probation' && canApproveFor(e.name) ? <Button icon="badge-check" onClick={() => openModal(<ProbationModal id={e.id} />)}>Probation review</Button> : null}
    {isHR() && !resigned ? <Button icon="trending-up" onClick={() => openModal(<EmpChangeModal id={e.id} />)}>Promote or transfer</Button> : null}
    {isHR() ? <Link to={`/hr-employees/${e.id}/edit`} className="btn btn-p"><Icon name="pencil" />Edit</Link> : null}
  </>;

  return (
    <>
      <Link to={back} className="inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-ink mb-3"><Icon name="arrow-left" className="w-3.5 h-3.5" />{back === '/hr-employees' ? 'All employees' : 'My workspace'}</Link>

      {/* header: who, status, main actions */}
      <section className="panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={e.name} className="w-16 h-16 text-[17px]" />
          <div className="flex-1 min-w-[200px]">
            <h1 className="font-display text-[22px] leading-tight font-bold">{e.name}</h1>
            <div className="text-[12.5px] text-muted mt-0.5">{e.des} · {e.dep} · {e.loc}</div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5"><StatusPill status={e.st} /><span className="font-mono text-[11.5px] text-muted">{e.id}</span>{openExit ? <Pill tone={EX_TONE[openExit.status]} icon="door-open">{openExit.status === 'Serving notice' ? `Notice period · last day ${fmtD(openExit.lwd)}` : 'Resignation awaiting approval'}</Pill> : null}</div>
          </div>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </div>
        {/* tabs */}
        <nav className="flex gap-1 mt-5 -mb-4 sm:-mb-5 overflow-x-auto scroll-thin" aria-label="Employee sections">
          {tabs.map(([k, label]) => (
            <Link key={k} to={k === 'overview' ? `/hr-employees/${e.id}` : `/hr-employees/${e.id}/${k}`} replace
              className={`px-3 py-2.5 text-[12.5px] font-medium whitespace-nowrap border-b-2 ${tab === k ? 'border-acc text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
              {label}{count[k] ? <span className="ml-1.5 text-[11px] text-muted">{count[k]}</span> : null}
            </Link>
          ))}
        </nav>
      </section>

      <div className="mt-3">
        {tab === 'overview' ? <Overview e={e} db={db} priv={priv} />
          : tab === 'documents' ? <Documents e={e} docs={docs} me={user.name} />
          : tab === 'resignation' ? <Resignation e={e} exits={exits} openExit={openExit} self={self} />
          : <History e={e} db={db} />}
      </div>
    </>
  );
}

function Overview({ e, db, priv }) {
  const team = db.emp.filter(x => x.mgr === e.name && x.st !== 'Resigned');
  const sh = shiftOf(e);
  const held = db.assets.filter(a => a.holder === e.name && a.status === 'Assigned'), goals = db.goals.filter(g => g.name === e.name);
  const mgr = db.emp.find(x => x.name === e.mgr);
  return (
    <div className="grid gap-3">
      <Section title="Job" left={[['Role', e.des], ['Department', e.dep], ['Reports to', mgr && inScope(mgr.name) ? <Link to={`/hr-employees/${mgr.id}`} className="text-acc hover:underline">{e.mgr}</Link> : e.mgr], ['Location', e.loc]]}
        right={[['Joining date', fmtDY(e.doj)], ['Employment type', e.type], ['Grade', e.grade], ['Probation', e.st === 'Probation' ? 'Ends ' + probEnd(e) : 'Confirmed']]} />
      <Section title="Contact and work" left={[['Work email', e.email], ['Mobile', e.phone], ['Personal email', e.pemail], ['Address', e.addr]]}
        right={[['Shift', `${sh.name} · ${fmt12(sh.start)} – ${fmt12(sh.end)}`], ['Emergency contact', e.ec], ['Emergency phone', e.ecPhone], ['Direct reports', team.map(t => t.name).join(', ')]]} />
      {priv
        ? <Section title="Pay, bank and statutory" note="Visible to HR, Admin and the employee only" left={[['Annual CTC', e.ctc ? inr(e.ctc) : ''], ['Monthly gross', inr(salary(e.name).g)], ['Bank account', e.bank]]} right={[['IFSC', e.ifsc], ['PAN', e.pan], ['UAN (PF)', e.uan]]} />
        : <Card title="Pay, bank and statutory"><div className="rounded-[10px] t-neu p-3 text-[12px] flex items-center gap-2"><Icon name="lock" className="w-4 h-4" />Visible to HR, Admin and {e.name.split(' ')[0]} only</div></Card>}
      <Section title="Assets and goals" left={[['Assets held', held.map(a => a.tag).join(', ')]]} right={[['Goals this quarter', goals.length ? `${goals.length} · ${Math.round(goals.reduce((a, g) => a + g.prog, 0) / goals.length)}% average` : '']]} />
    </div>
  );
}

function Documents({ e, docs, me }) {
  const sorted = docs.slice().sort((a, b) => b.date.localeCompare(a.date));
  const download = d => {
    if (d.restricted && d.emp !== me) update(x => audit(x, 'Documents', `Opened restricted document: ${d.title} (${d.emp})`, d.id));
    const f = DOCFILES[d.id];
    if (f) { const a = document.createElement('a'); a.href = f.url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); toast('Downloading ' + f.name); }
    else toast('Sample record: no file is stored for it in this mockup');
  };
  const del = d => { update(x => { x.docs = x.docs.filter(z => z.id !== d.id); audit(x, 'Documents', `Deleted "${d.title}" (${d.emp})`, d.id); }); toast(`${d.title} deleted`); };
  return (<div className="grid gap-3">
    <Card title="Documents" sub="Identity and tax papers are restricted to HR, Admin and the employee" flush
      action={isHR() ? <Button kind="p" icon="upload" onClick={() => openModal(<UploadDocModal emp={e.name} />)}>Upload</Button>
        : e.name === me ? <Button icon="file-plus" onClick={() => openModal(<TicketModal cat="HR assistance" subj="Request: experience or salary letter" />)}>Request a document</Button> : null}>
      {sorted.length ? <Table cols={['Document', 'Category', 'Added', 'By', 'Expires', '']}>
        {sorted.map(d => <tr key={d.id} className="hover:bg-ink/[.02]">
          <Td><div className="flex items-center gap-2.5"><span className="tile w-8 h-8" style={{ '--c': d.restricted ? PAL.red : PAL.blue }}><Icon name={d.restricted ? 'file-lock' : 'file-text'} className="w-4 h-4" /></span><div><div className="font-semibold">{d.title}</div><div className="text-[11px] text-muted">{d.size || ''}{d.restricted ? ' · restricted' : ''}</div></div></div></Td>
          <Td><Pill tone="neu">{d.cat}</Pill></Td>
          <Td className="num text-muted whitespace-nowrap">{fmtDY(d.date)}</Td>
          <Td className="whitespace-nowrap">{d.by}</Td>
          <Td className="num whitespace-nowrap">{d.expiry ? fmtDY(d.expiry) : <span className="text-muted">—</span>}</Td>
          <Td><div className="flex gap-1 justify-end"><button type="button" className="icon-btn" aria-label={`Download ${d.title}`} title="Download" onClick={() => download(d)}><Icon name="download" /></button>{isHR() ? <button type="button" className="icon-btn" aria-label={`Delete ${d.title}`} title="Delete" onClick={() => del(d)}><Icon name="trash-2" /></button> : null}</div></Td>
        </tr>)}
      </Table> : <EmptyRow>No documents yet.{isHR() ? ' Use Upload to add one.' : ''}</EmptyRow>}
    </Card>
    {e.name === me ? <PolicyAcks /> : null}
  </div>);
}

function Resignation({ e, exits, openExit, self }) {
  const resigned = e.st === 'Resigned';
  const past = exits.filter(x => x !== openExit);
  const start = !openExit && !resigned
    ? <div className="flex flex-wrap gap-2">
        {self ? <Button kind="p" icon="log-out" onClick={() => openModal(<ResignModal />)}>Submit resignation</Button> : null}
        {isHR() && !self ? <><Button kind="p" icon="door-open" onClick={() => openModal(<ExitNewModal name={e.name} />)}>Start exit</Button><Button icon="user-x" onClick={() => openModal(<MarkResignedModal id={e.id} />)}>Mark as resigned today</Button></> : null}
      </div>
    : null;
  return (
    <div className="grid gap-3">
      {openExit ? <ExitCard x={openExit} /> : null}
      {!openExit && !resigned ? <Card title="No resignation in progress" sub={self ? 'If you decide to leave, submit your resignation here. It goes to your manager and HR.' : isHR() ? 'Start exit runs the notice period and exit checklist. Mark as resigned is for someone who has already left.' : `${e.name.split(' ')[0]} has not resigned.`}>{start}</Card> : null}
      {past.map(x => <ExitCard key={x.id} x={x} />)}
    </div>
  );
}

function History({ e, db }) {
  const hist = db.history.filter(x => x.emp === e.id).sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Card title="Employment history" sub="Joining, promotions, transfers, salary and probation changes">
      {hist.length
        ? <ol className="flex flex-col gap-3">{hist.map(x => <li key={x.id} className="flex gap-3"><Tile icon={HIST_IC[x.type] || 'circle-dot'} color="indigo" /><div className="flex-1 min-w-0"><div className="text-[12.5px]"><b className="font-semibold">{x.type}</b> · {x.detail}</div><div className="text-[11px] text-muted">{fmtDY(x.date)}{x.by ? ' · by ' + x.by : ''}</div></div></li>)}</ol>
        : <p className="text-[12.5px] text-muted">No changes recorded yet.</p>}
    </Card>
  );
}
