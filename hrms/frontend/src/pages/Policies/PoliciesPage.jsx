// Handbook & policies (HR-110): the company's policy documents, who has acknowledged each version, add a policy,
// publish a new version, remind people. Everyone can read, download and acknowledge. Uses /api/policies.
import { useState } from 'react';
import { useStore } from '../../store/store.js';
import { isHR } from '../../utils/hr.js';
import { fmtDY } from '../../utils/format.js';
import { openModal, toast } from '../../utils/ui.js';
import { saveResponse } from '../../utils/docs.js';
import { policiesApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act, submit } from '../../utils/act.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Pill from '../../components/common/Pill.jsx';
import Tile from '../../components/common/Tile.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import { EmptyRow } from '../../components/common/Table.jsx';
import { Progress } from '../../components/common/misc.jsx';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';
import { DocVersionModal } from '../../components/modals/DocumentModals.jsx';

function AddPolicyModal() {
  const onSubmit = d => {
    if (!d.file || !d.file.size) { toast('Choose a file'); return false; }
    const fd = new FormData(); fd.append('file', d.file); fd.append('title', (d.title || '').trim() || d.file.name.replace(/\.[^.]+$/, ''));
    return submit(() => policiesApi.create(fd), { reload: ['policies'] });
  };
  return (
    <Modal title="Add policy" sub="Everyone sees it and is asked to acknowledge it." submit="Publish policy" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="title" label="Policy name" span ph="e.g. Leave policy 2027" />
        <Field name="file" label="File" type="file" req span hint="PDF, JPG or PNG. Stored on the server." />
      </FieldGrid>
    </Modal>
  );
}

function AckListModal({ p, acks, people }) {
  const not = people.filter(n => !acks.includes(n));
  return (
    <Modal title={`${p.title} · v${p.ver || 1}`} sub={`${acks.length} of ${people.length} have acknowledged`}>
      <div className="grid sm:grid-cols-2 gap-4 text-[12.5px]">
        <div><div className="font-semibold mb-1.5">Acknowledged ({acks.length})</div><ul className="flex flex-col gap-1">{acks.length ? acks.map(n => <li key={n}>{n}</li>) : <li className="text-muted">Nobody yet</li>}</ul></div>
        <div><div className="font-semibold mb-1.5">Not yet ({not.length})</div><ul className="flex flex-col gap-1">{not.length ? not.map(n => <li key={n}>{n}</li>) : <li className="text-muted">Everyone has acknowledged</li>}</ul></div>
      </div>
    </Modal>
  );
}

export default function PoliciesPage() {
  const { db, user } = useStore();
  const me = user.name, hr = isHR();
  const [q, setQ] = useState('');
  const people = db.emp.filter(e => e.st !== 'Exited').map(e => e.name);
  const pols = db.policyDocs.filter(p => matches(q, p.title, p.by)).sort((a, b) => a.title.localeCompare(b.title));
  const ackOf = p => (db.acks[p.id] || []).filter(n => !hr || people.includes(n));
  const pending = db.policyDocs.filter(p => !ackOf(p).includes(me)).length;

  const download = async p => { try { toast('Downloading ' + await saveResponse(await policiesApi.download(p.id), p.fileName)); } catch (err) { toast(errorText(err)); } };
  const ack = p => act(() => policiesApi.acknowledge(p.id), { reload: ['policies'] });
  const remind = p => act(() => policiesApi.remind(p.id));
  const remove = p => { if (window.confirm(`Remove “${p.title}”? People will no longer see it.`)) act(() => policiesApi.remove(p.id), { reload: ['policies'] }); };

  return (
    <div>
      <PageHead title="Handbook & policies" sub={hr ? 'Company policies, their versions and who has acknowledged each one. A new version asks everyone to acknowledge again.' : 'Read the company policies and confirm you have read each one.'}>
        {hr ? <Button kind="p" icon="plus" onClick={() => openModal(<AddPolicyModal />)}>Add policy</Button> : null}
      </PageHead>
      {!hr && pending ? <div className="panel p-3 mb-3 text-[12.5px] flex items-center gap-2"><Pill tone="warn">{pending}</Pill>{pending === 1 ? 'policy is' : 'policies are'} waiting for you to read and acknowledge.</div> : null}
      <Card title="Policies" sub={`${db.policyDocs.length} published`} action={<SearchBox value={q} onChange={setQ} placeholder="Search policies" />}>
        {pols.length ? <ul className="divide-y divide-line -my-1" data-policies>{pols.map(p => {
          const acks = ackOf(p), mine = acks.includes(me);
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-3" data-policy={p.id}>
              <Tile icon="book-open" color="indigo" />
              <div className="flex-1 min-w-[220px]">
                <div className="text-[13px] font-semibold">{p.title} <span className="text-[11px] font-normal text-muted">v{p.ver || 1} · {fmtDY(p.date)}{p.by ? ` · ${p.by}` : ''}</span></div>
                {p.lastNote ? <div className="text-[11.5px] text-muted mt-0.5">What changed: {p.lastNote}</div> : null}
                {hr ? <button type="button" className="mt-1.5 flex items-center gap-2 text-left" onClick={() => openModal(<AckListModal p={p} acks={acks} people={people} />)}><div className="w-40"><Progress pct={people.length ? Math.round(acks.length / people.length * 100) : 0} /></div><span className="text-[11.5px] text-muted underline-offset-2 hover:underline">{acks.length} of {people.length} acknowledged</span></button> : null}
              </div>
              <Button icon="download" onClick={() => download(p)}>Download</Button>
              {mine ? <Pill tone="good" icon="check">Acknowledged</Pill> : <Button kind="p" icon="check" onClick={() => ack(p)}>I have read this</Button>}
              {hr ? <><IconButton icon="bell-ring" label="Remind people who have not acknowledged" onClick={() => remind(p)} /><IconButton icon="upload" label="Upload a new version" onClick={() => openModal(<DocVersionModal id={p.id} />)} /><IconButton icon="trash-2" label="Remove policy" onClick={() => remove(p)} /></> : null}
            </li>
          );
        })}</ul> : <EmptyRow>{q ? 'No policy matches the search.' : 'No policies yet.'}</EmptyRow>}
      </Card>
    </div>
  );
}
