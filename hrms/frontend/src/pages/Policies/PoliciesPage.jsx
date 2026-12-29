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
import { reload } from '../../store/sync.js';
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

// HR-033: both lists come from the server (current, active employees only), so the counts match the reminder.
// HR-109: who signed which version, when and as what; earlier versions can be downloaded; CSV of every signature.
function AckListModal({ p, acks, not }) {
  const sig = new Map((p.signatures || []).map(x => [x.name, x]));
  const when = d => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const csv = async () => { try { toast('Downloading ' + await saveResponse(await policiesApi.acknowledgementsCsv(p.id), `${p.id}-acknowledgements.csv`)); } catch (err) { toast(errorText(err)); } };
  const old = async v => { try { toast('Downloading ' + await saveResponse(await policiesApi.downloadVersion(p.id, v), `${p.title} v${v}`)); } catch (err) { toast(errorText(err)); } };
  return (
    <Modal wide title={`${p.title} · v${p.ver || 1}`} sub={`${acks.length} of ${acks.length + not.length} have signed this version`}>
      <div className="grid sm:grid-cols-2 gap-4 text-[12.5px]" data-ack-lists>
        <div><div className="font-semibold mb-1.5">Signed ({acks.length})</div><ul className="flex flex-col gap-1">{acks.length ? acks.map(n => { const x = sig.get(n); return <li key={n} data-signed={n}>{n}{x ? <span className="text-muted">{` · ${when(x.at)}${x.signedName ? '' : ' · one click (before signatures)'}`}</span> : null}</li>; }) : <li className="text-muted">Nobody yet</li>}</ul></div>
        <div><div className="font-semibold mb-1.5">Not yet ({not.length})</div><ul className="flex flex-col gap-1">{not.length ? not.map(n => <li key={n}>{n}</li>) : <li className="text-muted">Everyone has signed</li>}</ul></div>
      </div>
      <div className="mt-5 text-[12.5px]" data-versions><div className="font-semibold mb-1.5">Versions</div>
        <ul className="divide-y divide-line">{(p.versions || []).slice().reverse().map(v => <li key={v.v} className="flex items-center gap-3 py-1.5"><span className="font-semibold w-10">{`v${v.v}`}</span><span className="flex-1 text-muted">{`${v.date ? when(v.date) : ''}${v.by ? ' · ' + v.by : ''}${v.note ? ' · ' + v.note : ''}`}</span><span className="num">{`${v.signed} signed`}</span><button type="button" className="text-acc hover:underline" onClick={() => old(v.v)}>Download</button></li>)}</ul>
      </div>
      <div className="mt-4 flex justify-end"><Button icon="download" onClick={csv}>Who signed which version (CSV)</Button></div>
    </Modal>
  );
}

// HR-109 (decided 17 Dec 2026): sign by typing your full name, after opening this version
function SignModal({ p }) {
  const onSubmit = d => submit(() => policiesApi.acknowledge(p.id, { version: p.ver || 1, name: (d.name || '').trim(), agree: d.agree === 'on' || d.agree === true }), { reload: ['policies'] });
  return (
    <Modal title={`Sign ${p.title} · v${p.ver || 1}`} sub="Your typed name, the date and time are recorded as your signature on this version." submit="Sign" onSubmit={onSubmit}>
      <FieldGrid><Field name="name" label="Your full name" req span ph="As on your employee record" /></FieldGrid>
      <label className="flex items-start gap-2 mt-3 text-[12.5px]"><input type="checkbox" name="agree" required className="mt-0.5" />{`I have read version ${p.ver || 1} of ${p.title} and agree to follow it.`}</label>
    </Modal>
  );
}

export default function PoliciesPage() {
  const { db, user } = useStore();
  const me = user.name, hr = isHR();
  const [q, setQ] = useState('');
  const notOf = p => p.notYet || [];
  const pols = db.policyDocs.filter(p => matches(q, p.title, p.by)).sort((a, b) => a.title.localeCompare(b.title));
  const ackOf = p => db.acks[p.id] || [];
  const pending = db.policyDocs.filter(p => !ackOf(p).includes(me)).length;

  // HR-109: opening the policy is recorded on the server; then it can be signed
  const download = async p => { try { toast('Downloading ' + await saveResponse(await policiesApi.download(p.id), p.fileName)); if (!p.opened) await reload('policies'); } catch (err) { toast(errorText(err)); } };
  const ack = p => openModal(<SignModal p={p} />);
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
              <div className="flex-1 min-w-[180px]">
                <div className="text-[13px] font-semibold">{p.title} <span className="text-[11px] font-normal text-muted">v{p.ver || 1} · {fmtDY(p.date)}{p.by ? ` · ${p.by}` : ''}</span></div>
                {p.lastNote ? <div className="text-[11.5px] text-muted mt-0.5">What changed: {p.lastNote}</div> : null}
                {hr ? <button type="button" className="mt-1.5 flex items-center gap-2 text-left max-w-full" onClick={() => openModal(<AckListModal p={p} acks={acks} not={notOf(p)} />)}><div className="w-40"><Progress pct={acks.length + notOf(p).length ? Math.round(acks.length / (acks.length + notOf(p).length) * 100) : 0} /></div><span className="text-[11.5px] text-muted underline-offset-2 hover:underline" data-ack-count={p.id}>{acks.length} of {acks.length + notOf(p).length} acknowledged</span></button> : null}
              </div>
              <Button icon="download" onClick={() => download(p)}>Download</Button>
              {mine ? <Pill tone="good" icon="check">Signed</Pill> : p.opened ? <Button kind="p" icon="pen-line" onClick={() => ack(p)}>Sign</Button> : <span title="Open (download) the policy first, then sign it" data-sign-locked><Button kind="p" icon="pen-line" disabled>Sign</Button></span>}
              {hr ? <><IconButton icon="bell-ring" label="Remind people who have not acknowledged" onClick={() => remind(p)} /><IconButton icon="upload" label="Upload a new version" onClick={() => openModal(<DocVersionModal id={p.id} />)} /><IconButton icon="trash-2" label="Remove policy" onClick={() => remove(p)} /></> : null}
            </li>
          );
        })}</ul> : <EmptyRow>{q ? 'No policy matches the search.' : 'No policies yet.'}</EmptyRow>}
      </Card>
    </div>
  );
}
