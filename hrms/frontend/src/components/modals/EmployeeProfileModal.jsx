import { useRef, useState } from 'react';
import { EmpChangeModal, ProbationModal, CorrectionRequestModal, MyDetailsModal } from './EmployeeChangeModals.jsx';
import Modal from '../common/Modal.jsx';
import Avatar from '../common/Avatar.jsx';
import Icon from '../common/Icon.jsx';
import Tile from '../common/Tile.jsx';
import { StatusPill } from '../common/Pill.jsx';
import { SecLabel, KvRow } from '../common/misc.jsx';
import { useStore, getDB } from '../../store/store.js';
import { ExitNewModal } from './ExitModals.jsx';
import { isHR, canOpen, inScope, empDocs, shiftOf, salary, probEnd, canApproveFor, HIST_IC } from '../../utils/hr.js';
import { fmtDY, fmt12, inr } from '../../utils/format.js';
import { closeModal, openModal, toast } from '../../utils/ui.js';
import { act, submit } from '../../utils/act.js';
import RejectModal from './RejectModal.jsx';
import { employeesApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { navigate } from '../../utils/nav.js';

const Kv = ({ a, b }) => <div className="flex justify-between gap-4 py-2 text-[12.5px]"><span className="text-muted">{a}</span><span className="font-medium text-right">{b || '—'}</span></div>;

// Bank and statutory identifiers. The directory sync sends them masked (••••1234) for everyone but their owner;
// "Show" fetches the full record from GET /api/employees/:id, and the server logs that view.
function RestrictedIds({ e }) {
  const [full, setFull] = useState(null), [busy, setBusy] = useState(false);
  const v = full || e, masked = !full && ['bank', 'pan', 'uan', 'pfNo', 'esi', 'aadhaar', 'ins'].some(k => String(e[k] || '').includes('••••'));
  const show = async () => {
    setBusy(true);
    try { const r = await employeesApi.get(e.id); setFull(r.employee || e); } catch (err) { toast(errorText(err)); }
    finally { setBusy(false); }
  };
  return <>
    <div className="grid sm:grid-cols-2 gap-x-8"><div className="divide-y divide-line"><Kv a="Bank account" b={v.bank} /><Kv a="IFSC" b={v.ifsc} /></div><div className="divide-y divide-line"><Kv a="PAN" b={v.pan} /><Kv a="UAN (PF)" b={v.uan} /></div><div className="divide-y divide-line"><Kv a="PF number" b={v.pfNo} /><Kv a="ESI number" b={v.esi} /></div><div className="divide-y divide-line"><Kv a="Aadhaar" b={v.aadhaar} /><Kv a="Health insurance" b={v.ins} /></div></div>
    {masked ? <button type="button" className="btn btn-g mt-1" disabled={busy} onClick={show}><Icon name="eye" />{busy ? 'Loading…' : 'Show full details (logged)'}</button> : null}
  </>;
}

// Employee profile content and actions (emp-view in the original, all of its layers).
// Shown as a full page at /hr-employees/:id (EmployeeDetailPage) and, for people who cannot open Employees, as a popup.
export function useEmployeeProfile(id) {
  const { db, user } = useStore();
  const e = db.emp.find(x => x.id === id);
  if (!e) return null;
  const team = db.emp.filter(x => x.mgr === e.name);
  const docs = empDocs(e), visDocs = docs.filter(d => !d.restricted || isHR() || d.emp === user.name);
  const docsCell = docs.length ? <>{`${docs.length} file${docs.length === 1 ? '' : 's'}`}{visDocs.length ? <div className="text-[11px] text-muted font-normal">{visDocs.slice(0, 4).map(d => d.title).join(', ')}{visDocs.length > 4 ? ` +${visDocs.length - 4} more` : ''}</div> : null}</> : <span className="text-muted">None</span>;
  const sh = shiftOf(e), priv = isHR() || e.name === user.name;
  const hist = db.history.filter(x => x.emp === e.id).sort((a, b) => b.date.localeCompare(a.date));
  // exits go through the exit form (POST /api/employees/:id/exit), never a direct status change
  const exit = () => openModal(<ExitNewModal empId={e.id} />);
  const footer = <>
    {e.name === user.name ? <button type="button" className="btn btn-s" onClick={() => openModal(<CorrectionRequestModal id={e.id} />)}><Icon name="file-pen" />Request a correction</button> : null}
    {e.st === 'Probation' && canApproveFor(e.name) ? <button type="button" className="btn btn-s" onClick={() => openModal(<ProbationModal id={e.id} />)}><Icon name="badge-check" />Probation review</button> : null}
    {isHR() && e.st !== 'Exited' ? <button type="button" className="btn btn-s" onClick={() => openModal(<EmpChangeModal id={e.id} />)}><Icon name="trending-up" />Promote or transfer</button> : null}
    {/* HRM-002: deactivate (with a reason) / reactivate the record; the login follows */}
    {isHR() && e.name !== user.name && e.isActive !== false ? <button type="button" className="btn btn-s" onClick={() => openModal(<RejectModal title={`Deactivate ${e.name}`} submit="Deactivate" onReject={reason => submit(() => employeesApi.deactivate(e.id, reason), { reload: ['core'] })} />)}><Icon name="user-minus" />Deactivate</button> : null}
    {isHR() && e.isActive === false ? <button type="button" className="btn btn-s" onClick={() => act(() => employeesApi.reactivate(e.id), { reload: ['core'] })}><Icon name="user-check" />Reactivate</button> : null}
    {e.name === user.name ? <button type="button" className="btn btn-s" onClick={() => openModal(<MyDetailsModal id={e.id} />)}><Icon name="pencil" />Edit my details</button> : null}
    {isHR() ? <>
      {e.st !== 'Exited' && e.name !== user.name ? <button type="button" className="btn btn-g !text-[rgb(var(--bad-ink))] mr-auto" data-emp-exit={e.id} onClick={exit}><Icon name="user-x" />Mark as resigned</button> : null}
      <button type="button" className="btn btn-p" onClick={() => { closeModal(); navigate(`/hr-employees/${e.id}/edit`); }}><Icon name="pencil" />Edit</button>
    </> : null}
  </>;
  const body = (
    <>
      {e.isActive === false ? <div className="rounded-[10px] t-warn p-3 text-[12.5px] mb-3 flex items-center gap-2" data-deactivated=""><Icon name="user-minus" className="w-4 h-4" />{`Record deactivated${e.deactivationReason ? `: ${e.deactivationReason}` : ''}. The login is switched off; history is kept.`}</div> : null}
      <div className="flex items-center gap-4 mb-4"><Avatar name={e.name} className="w-14 h-14 text-[15px]" /><div><div className="font-display text-[17px] font-semibold">{e.name}</div><div className="text-[12.5px] text-muted">{e.des} · {e.dep}</div><div className="mt-1.5 flex gap-1.5"><StatusPill status={e.st} /><span className="font-mono">{e.id}</span></div></div></div>
      <div className="grid sm:grid-cols-2 gap-x-8 divide-y sm:divide-y-0 divide-line">
        <div className="divide-y divide-line"><Kv a="Role" b={e.des} /><Kv a="Department" b={e.dep} /><Kv a="Reports to" b={e.mgr} /><Kv a="Location" b={e.loc} /><Kv a="Joining date" b={fmtDY(e.doj)} /><Kv a="Status" b={e.st} /></div>
        <div className="divide-y divide-line"><Kv a="Documents" b={docsCell} /><Kv a="Email" b={e.email} /><Kv a="Mobile" b={e.phone} /><Kv a="Annual CTC" b={e.ctc ? inr(e.ctc) : ''} /><Kv a="Direct reports" b={team.length ? team.map(t => t.name).join(', ') : ''} /></div>
      </div>
      <div className="mt-5"><div className="text-[11px] font-semibold uppercase tracking-[.06em] text-muted mb-1">Work and emergency</div><div className="grid sm:grid-cols-2 gap-x-8"><div className="divide-y divide-line"><Kv a="Shift" b={`${sh.name} · ${fmt12(sh.start)} – ${fmt12(sh.end)}`} /></div><div className="divide-y divide-line"><Kv a="Emergency contact" b={e.ec} /><Kv a="Emergency phone" b={e.ecPhone} /></div></div></div>
      <div className="mt-5"><div className="text-[11px] font-semibold uppercase tracking-[.06em] text-muted mb-1">Bank and statutory · restricted</div>{priv
        ? <RestrictedIds key={e.id} e={e} />
        : <div className="rounded-[10px] t-neu p-3 text-[12px] flex items-center gap-2"><Icon name="lock" className="w-4 h-4" />Visible to HR, Admin and {e.name.split(' ')[0]} only</div>}</div>
      <div className="mt-5"><SecLabel>Personal</SecLabel><div className="grid sm:grid-cols-2 gap-x-8"><div className="divide-y divide-line"><KvRow label="Date of birth">{e.dob ? fmtDY(e.dob) : ''}</KvRow><KvRow label="Gender">{e.gender}</KvRow><KvRow label="Blood group">{e.blood}</KvRow><KvRow label="Marital status">{e.marital}</KvRow><KvRow label="Personal email">{e.pemail}</KvRow></div><div className="divide-y divide-line"><KvRow label="Alternate mobile">{e.alt}</KvRow><KvRow label="Current address">{e.addr}</KvRow><KvRow label="Permanent address">{e.paddr}</KvRow></div></div></div>
      <div className="mt-5"><SecLabel>Employment</SecLabel><div className="grid sm:grid-cols-2 gap-x-8"><div className="divide-y divide-line"><KvRow label="Employment type">{e.type}</KvRow><KvRow label="Grade">{e.grade}</KvRow></div><div className="divide-y divide-line"><KvRow label="Monthly gross">{priv ? inr(salary(e.name).g) : <span className="text-muted">Restricted</span>}</KvRow><KvRow label="Probation">{e.st === 'Probation' ? 'Ends ' + probEnd(e) : 'Confirmed'}</KvRow></div></div></div>
      <RowsSection title="Education" rows={e.edu} empty="No education added." cols={[['Qualification', 'deg'], ['Institution', 'inst'], ['Year', 'year'], ['Score', 'score']]} />
      <RowsSection title="Previous employment" rows={e.exp} empty="No previous employment added." cols={[['Company', 'co'], ['Role', 'role'], ['From', 'from', fmtMon], ['To', 'to', fmtMon]]} />
      {priv ? <RowsSection title="Family" rows={e.family} empty="No family members added." cols={[['Name', 'name'], ['Relation', 'rel'], ['Date of birth', 'dob', fmtDY], ['Phone', 'phone']]} /> : null}
      {isHR() && Array.isArray(e.notes) ? <HrNotes e={e} /> : null}
      <div className="mt-5"><SecLabel>Employment history</SecLabel>{hist.length
        ? <ol className="flex flex-col gap-2.5">{hist.map(x => <li key={x.id} className="flex gap-3"><Tile icon={HIST_IC[x.type] || 'circle-dot'} color="indigo" /><div className="flex-1 min-w-0"><div className="text-[12.5px]"><b className="font-semibold">{x.type}</b> · {x.detail}</div><div className="text-[11px] text-muted">{fmtDY(x.date)}{x.by ? ' · by ' + x.by : ''}</div></div></li>)}</ol>
        : <p className="text-[12.5px] text-muted">No changes recorded yet.</p>}</div>
    </>
  );
  return { e, body, footer };
}

// YYYY-MM (previous employment) → "Jan 2017"
const fmtMon = ym => (/^\d{4}-\d{2}$/.test(ym || '') ? `${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+ym.slice(5) - 1]} ${ym.slice(0, 4)}` : ym || '—');
// a small read-only table for the profile's list sections (education, previous employment, family)
function RowsSection({ title, rows, cols, empty }) {
  const list = Array.isArray(rows) ? rows : [];
  return (
    <div className="mt-5"><SecLabel>{title}</SecLabel>{list.length
      ? <div className="overflow-x-auto"><table className="w-full text-[12.5px]"><thead><tr>{cols.map(([h]) => <th key={h} className="text-left font-medium text-muted py-1.5 pr-4">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">{list.map((r, i) => <tr key={i}>{cols.map(([h, k, f]) => <td key={h} className="py-2 pr-4">{r[k] ? (f ? f(r[k]) : r[k]) : <span className="text-muted">—</span>}</td>)}</tr>)}</tbody></table></div>
      : <p className="text-[12.5px] text-muted">{empty}</p>}</div>
  );
}

// HR notes: private to HR and Admin (POST/DELETE /api/employees/:id/notes)
function HrNotes({ e }) {
  const ref = useRef(null);
  const add = () => {
    const f = ref.current, text = f.value.trim();
    if (!text) return toast('Write a note first');
    act(() => employeesApi.addNote(e.id, text), { reload: ['core'], ok: 'Note added' }).then(r => { if (r) f.value = ''; });
  };
  const del = n => act(() => employeesApi.deleteNote(e.id, n.nid), { reload: ['core'], ok: 'Note deleted' });
  // HR-021: edit in place; the server keeps the earlier text as a version
  const [editing, setEditing] = useState(null), editRef = useRef(null);
  const save = n => { const text = editRef.current.value.trim(); if (!text) return toast('Write a note first'); act(() => employeesApi.editNote(e.id, n.nid, text), { reload: ['core'], ok: 'Note updated' }).then(r => { if (r) setEditing(null); }); };
  const when = iso => (iso ? `${fmtDY(iso.slice(0, 10))}` : '');
  return (
    <div className="mt-5"><SecLabel>HR notes · only HR and Admin see these</SecLabel>
      {e.notes.length ? <ul className="flex flex-col gap-2 mb-3">{e.notes.slice().reverse().map(n => (
        <li key={n.nid} data-note={n.nid} className="rounded-[10px] t-neu p-3 text-[12.5px] flex gap-3"><div className="flex-1 min-w-0">
          {editing === n.nid
            ? <div className="flex flex-col gap-2"><textarea ref={editRef} defaultValue={n.text} rows={3} maxLength={2000} aria-label="Edit HR note" className="field !h-auto py-2 resize-none" /><div className="flex gap-2"><button type="button" className="btn btn-p" data-note-save="" onClick={() => save(n)}><Icon name="check" />Save</button><button type="button" className="btn btn-s" onClick={() => setEditing(null)}>Cancel</button></div></div>
            : <div className="whitespace-pre-wrap">{n.text}</div>}
          <div className="text-[11px] text-muted mt-1">{`Written ${fmtDY(n.date)}${n.by ? ' by ' + n.by : ''}`}{n.editedAt ? <span data-note-edited="">{` · edited ${when(n.editedAt)}${n.editedBy ? ' by ' + n.editedBy : ''}`}</span> : null}</div>
          {n.versions && n.versions.length ? <details className="mt-1 text-[11.5px]"><summary className="cursor-pointer text-muted">{`Earlier version${n.versions.length === 1 ? '' : 's'} (${n.versions.length})`}</summary><ul className="mt-1 flex flex-col gap-1">{n.versions.slice().reverse().map((v, i) => <li key={i} className="border-l-2 border-line pl-2"><div className="whitespace-pre-wrap">{v.text}</div><div className="text-muted">{`${when(v.at)}${v.by ? ' · ' + v.by : ''}`}</div></li>)}</ul></details> : null}
        </div>
          {editing === n.nid ? null : <div className="flex gap-1 items-start"><button type="button" className="icon-btn" aria-label="Edit note" title="Edit note" data-note-edit="" onClick={() => setEditing(n.nid)}><Icon name="pencil" /></button>
          <button type="button" className="icon-btn" aria-label="Delete note" title="Delete note" onClick={() => del(n)}><Icon name="trash-2" /></button></div>}</li>
      ))}</ul> : <p className="text-[12.5px] text-muted mb-2">No notes yet.</p>}
      <div className="flex gap-2 items-start"><textarea ref={ref} name="note" rows={2} maxLength={2000} aria-label="New HR note" className="field !h-auto py-2 resize-none flex-1" placeholder={`Add a note about ${e.name.split(' ')[0]}`} /><button type="button" className="btn btn-s" onClick={add}><Icon name="plus" />Add note</button></div>
    </div>
  );
}

export default function EmployeeProfileModal({ id }) {
  const p = useEmployeeProfile(id);
  return p ? <Modal title={p.e.name} wide footer={p.footer}>{p.body}</Modal> : null;
}

// open someone's profile: the full page for Admin, HR and managers (their own team), otherwise the popup
/** Employee search (top bar, and the menu on phones): Enter opens the first employee whose name, ID or designation matches. */
export function searchEmployee(emps, raw) {
  const q = String(raw || '').trim().toLowerCase(); if (!q) return;
  const em = emps.find(z => (z.name + z.id + z.des).toLowerCase().includes(q));
  if (em) { openEmployee(em.id); return; }
  toast(`No employee matches “${raw}”`);
}
export function openEmployee(id) {
  const e = getDB().emp.find(x => x.id === id);
  if (e && canOpen('hr-employees') && inScope(e.name)) { closeModal(); navigate(`/hr-employees/${id}`); }
  else openModal(<EmployeeProfileModal id={id} />);
}
