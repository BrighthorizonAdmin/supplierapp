import { useEffect, useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import Pill from '../common/Pill.jsx';
import Avatar from '../common/Avatar.jsx';
import Icon from '../common/Icon.jsx';
import { useStore, getDB } from '../../store/store.js';
import { TK_ST, TODAY } from '../../data/constants.js';
import { daysBetween, fmtD } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';
import { helpdeskApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { submit } from '../../utils/act.js';
import { reload } from '../../store/sync.js';
import { tkDue, tkActive } from '../../utils/helpdesk.js';
export { TK_SLA, tkDue, tkActive, priTone } from '../../utils/helpdesk.js';

// "New request": the server routes it to the queue that handles the category (HR team or Admin team)
export function TicketModal({ cat, subj }) {
  const cats = getDB().tkCats || [];
  const onSubmit = d => submit(() => helpdeskApi.create({ category: d.cat, priority: d.pri, subject: d.subj, details: d.body }), { reload: ['tickets'] });
  return (
    <Modal title="New request" sub="Routed to the right team by category. You can follow it under Helpdesk." submit="Submit request" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="cat" label="Category" type="select" options={cats.map(c => [c.name, `${c.name} · ${c.queueLabel}`])} value={cat || 'HR assistance'} />
        <Field name="pri" label="Priority" type="select" options={['Low', 'Medium', 'High']} value="Medium" />
        <Field name="subj" label="Subject" req span value={subj || ''} />
        <Field name="body" label="Details" type="textarea" req span ph="What do you need? Add dates, amounts or other details." />
      </FieldGrid>
    </Modal>
  );
}

// One request: status, owner, conversation, history and the status buttons the server allows for this person
export function TicketViewModal({ id }) {
  const { db } = useStore();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState(null);
  const t = db.tickets.find(x => x.id === id);
  useEffect(() => { if (t && t.canAssign) helpdeskApi.assignees(t.queue, id).then(d => setPeople(d.items)).catch(() => setPeople([])); }, [id, t && t.canAssign, t && t.queue]);
  if (!t) return null;
  const due = tkDue(t);
  const run = async (call, after) => {
    if (busy) return; setBusy(true);
    try { const r = await call(); await reload('tickets'); if (after) after(); if (r && r.message) toast(r.message); }
    catch (err) { toast(errorText(err)); }
    finally { setBusy(false); }
  };
  const addComment = () => { const v = comment.trim(); if (!v) { toast('Write a comment first'); return; } run(() => helpdeskApi.comment(id, v), () => setComment('')); };
  const setStatus = s => run(() => helpdeskApi.setStatus(id, s, comment.trim() || undefined), () => setComment(''));
  const assign = uid => run(() => helpdeskApi.assign(id, uid));
  // HR-115 (decided 18 Dec 2026): the queue's team changes the priority with a reason; the resolve-by date follows
  const priority = p => { if (p === t.pri) return; const why = window.prompt(`Why change the priority to ${p}?`); if (why && why.trim().length >= 3) run(() => helpdeskApi.setPriority(id, p, why.trim())); else if (why !== null) toast('Give a reason (at least 3 characters)'); };
  const can = s => t.nextStatus.includes(s);
  const B = ({ lab, ic, s, k = 's' }) => <button type="button" disabled={busy} className={`btn btn-${k}`} onClick={() => setStatus(s)}><Icon name={ic} />{lab}</button>;
  const kv = (a, b) => <div><div className="text-[11px] text-muted">{a}</div><div className="text-[12.5px] font-medium mt-0.5">{b}</div></div>;
  const footer = <>
    {t.canComment ? <button type="button" disabled={busy} className="btn btn-s mr-auto" onClick={addComment}><Icon name="message-square" />Comment</button> : <span className="mr-auto" />}
    {t.status === 'Open' && can('In progress') ? <B lab="Start work" ic="play" s="In progress" /> : null}
    {can('Resolved') ? <B lab="Resolve" ic="circle-check" s="Resolved" k="p" /> : null}
    {t.status === 'Resolved' && can('In progress') ? <B lab="Reopen" ic="rotate-ccw" s="In progress" /> : null}
    {can('Closed') ? <B lab="Close" ic="check" s="Closed" k="p" /> : null}
    {t.status === 'Closed' && can('Open') ? <B lab="Reopen" ic="rotate-ccw" s="Open" /> : null}
  </>;
  return (
    <Modal title={`${t.id} · ${t.subj}`} wide footer={footer}>
      {tkActive(t) ? <div className={`mb-3 rounded-[10px] px-3 py-2 text-[12px] ${due < TODAY ? 't-bad' : 't-info'}`}><Icon name="timer" className="w-3.5 h-3.5 inline -mt-0.5" /> Target: resolve by {fmtD(due)} ({t.pri} priority) · open {daysBetween(t.created, TODAY)} days{t.escalated ? ' · escalated to Admin' : ''}</div> : null}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
        {kv('Status', <Pill tone={TK_ST[t.status]}>{t.status}</Pill>)}{kv('Priority', t.canAssign && tkActive(t) ? <select className="field !h-7 text-[12px]" aria-label="Priority" data-priority value={t.pri} disabled={busy} onChange={e => priority(e.target.value)}>{['High', 'Medium', 'Low'].map(p => <option key={p}>{p}</option>)}</select> : t.pri)}{kv('Category', `${t.cat} · ${t.queueLabel}`)}{kv('Raised by', t.by)}{kv('Created', fmtD(t.created))}
        {kv('Assigned to', t.canAssign && people && t.status !== 'Closed' ? <select className="field !h-7 text-[12px]" aria-label="Assign to" value={t.assigneeId} disabled={busy} onChange={e => e.target.value && assign(e.target.value)}><option value="">{t.assigned ? '' : `Unassigned · ${t.queueLabel}`}</option>{people.map(p => <option key={p.id} value={p.id}>{p.name} ({p.role === 'ADMIN' ? 'Admin' : 'HR'})</option>)}</select> : t.assignee)}
      </div>
      <div className="text-[11px] font-semibold uppercase tracking-[.06em] text-muted mb-1">Conversation</div>
      <div className="divide-y divide-line">{t.thread.map((m, i) => <div key={i} className="flex gap-2.5 py-2.5"><Avatar name={m.who} className="w-7 h-7 text-[10px]" /><div className="flex-1 min-w-0"><div className="text-[12.5px]"><b className="font-semibold">{m.who}</b> <span className="text-[11px] text-muted">· {m.when}</span></div><div className="text-[12.5px] mt-0.5 whitespace-pre-line">{m.text}</div></div></div>)}</div>
      {t.canComment ? <><label htmlFor="tkComment" className="sr-only">Add a comment</label><textarea id="tkComment" rows={2} className="field !h-auto py-2 resize-none mt-2" placeholder={`Add a comment${t.canManage ? ' or resolution note' : ''}…`} value={comment} onChange={e => setComment(e.target.value)} /></> : null}
      <details className="mt-3"><summary className="text-[12px] text-muted cursor-pointer">History ({t.hist.length})</summary><ul className="mt-2 text-[11.5px] text-muted flex flex-col gap-1">{t.hist.map((h, i) => <li key={i}>{h}</li>)}</ul></details>
    </Modal>
  );
}
