import { useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import Pill from '../common/Pill.jsx';
import Avatar from '../common/Avatar.jsx';
import Icon from '../common/Icon.jsx';
import { useStore, getUser, update, audit, stamp } from '../../store/store.js';
import { isHR, empNames } from '../../utils/hr.js';
import { TK_CATS, TK_ST, TODAY } from '../../data/constants.js';
import { daysBetween, fmtD } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';

import { tkDue, tkActive } from '../../utils/helpdesk.js';
export { TK_SLA, tkDue, tkActive, priTone } from '../../utils/helpdesk.js';

// "New request": routed to the owner of the category
export function TicketModal({ cat, subj }) {
  const onSubmit = d => {
    const to = TK_CATS[d.cat];
    const id = update(db => {
      const id = 'HR-' + String(++db.seq.tkt).padStart(4, '0'), who = getUser().name;
      db.tickets.unshift({ id, by: who, cat: d.cat, subj: d.subj, pri: d.pri, assignee: to, status: 'Open', created: TODAY, thread: [{ who, when: stamp(), text: d.body }], hist: [`${stamp()} · Created by ${who}, assigned to ${to}`] });
      return id;
    });
    return `${id} raised and assigned to ${to}`;
  };
  return (
    <Modal title="New request" sub="Routed to the right person by category. You can follow it under Helpdesk." submit="Submit request" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="cat" label="Category" type="select" options={Object.keys(TK_CATS)} value={cat || 'HR assistance'} />
        <Field name="pri" label="Priority" type="select" options={['Low', 'Medium', 'High']} value="Medium" />
        <Field name="subj" label="Subject" req span value={subj || ''} />
        <Field name="body" label="Details" type="textarea" req span ph="What do you need? Add dates, amounts or asset details." />
      </FieldGrid>
    </Modal>
  );
}

// One request: status, owner, conversation, history and the status buttons
export function TicketViewModal({ id }) {
  const { db, user } = useStore();
  const [comment, setComment] = useState('');
  const t = db.tickets.find(x => x.id === id);
  if (!t) return null;
  const manage = isHR() || t.assignee === user.name, due = tkDue(t);
  const addComment = () => {
    const v = comment.trim(); if (!v) { toast('Write a comment first'); return; }
    update(d => { d.tickets.find(z => z.id === id).thread.push({ who: user.name, when: stamp(), text: v }); }); setComment(''); toast('Comment added');
  };
  const setStatus = s => {
    const v = comment.trim();
    update(d => { const k = d.tickets.find(z => z.id === id); if (v) k.thread.push({ who: user.name, when: stamp(), text: v }); k.hist.push(`${stamp()} · ${user.name} changed status from ${k.status} to ${s}`); k.status = s; audit(d, 'Helpdesk', `${id} moved to ${s}`, id); });
    setComment(''); toast(`${id} is now ${s.toLowerCase()}`);
  };
  const assign = to => { update(d => { const k = d.tickets.find(z => z.id === id); k.hist.push(`${stamp()} · ${user.name} reassigned from ${k.assignee} to ${to}`); audit(d, 'Helpdesk', `${k.id} reassigned to ${to}`, k.id); k.assignee = to; }); toast(`Assigned to ${to}`); };
  const B = ({ lab, ic, s, k = 's' }) => <button type="button" className={`btn btn-${k}`} onClick={() => setStatus(s)}><Icon name={ic} />{lab}</button>;
  const kv = (a, b) => <div><div className="text-[11px] text-muted">{a}</div><div className="text-[12.5px] font-medium mt-0.5">{b}</div></div>;
  const footer = <>
    {t.status !== 'Closed' ? <button type="button" className="btn btn-s mr-auto" onClick={addComment}><Icon name="message-square" />Comment</button> : <span className="mr-auto" />}
    {manage && t.status === 'Open' ? <B lab="Start work" ic="play" s="In progress" /> : null}
    {manage && ['Open', 'In progress'].includes(t.status) ? <B lab="Resolve" ic="circle-check" s="Resolved" k="p" /> : null}
    {t.status === 'Resolved' && (t.by === user.name || manage) ? <><B lab="Reopen" ic="rotate-ccw" s="In progress" /><B lab="Close" ic="check" s="Closed" k="p" /></> : null}
    {t.status === 'Closed' && manage ? <B lab="Reopen" ic="rotate-ccw" s="Open" /> : null}
  </>;
  return (
    <Modal title={`${t.id} · ${t.subj}`} wide footer={footer}>
      {tkActive(t) ? <div className={`mb-3 rounded-[10px] px-3 py-2 text-[12px] ${due < TODAY ? 't-bad' : 't-info'}`}><Icon name="timer" className="w-3.5 h-3.5 inline -mt-0.5" /> Target: resolve by {fmtD(due)} ({t.pri} priority) · open {daysBetween(t.created, TODAY)} days</div> : null}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
        {kv('Status', <Pill tone={TK_ST[t.status]}>{t.status}</Pill>)}{kv('Priority', t.pri)}{kv('Category', t.cat)}{kv('Raised by', t.by)}{kv('Created', fmtD(t.created))}
        {kv('Assigned to', isHR() ? <select className="field !h-7 text-[12px]" aria-label="Assign to" value={t.assignee} onChange={e => assign(e.target.value)}>{[...new Set([...empNames(), t.assignee])].map(n => <option key={n}>{n}</option>)}</select> : t.assignee)}
      </div>
      <div className="text-[11px] font-semibold uppercase tracking-[.06em] text-muted mb-1">Conversation</div>
      <div className="divide-y divide-line">{t.thread.map((m, i) => <div key={i} className="flex gap-2.5 py-2.5"><Avatar name={m.who} className="w-7 h-7 text-[10px]" /><div className="flex-1 min-w-0"><div className="text-[12.5px]"><b className="font-semibold">{m.who}</b> <span className="text-[11px] text-muted">· {m.when}</span></div><div className="text-[12.5px] mt-0.5 whitespace-pre-line">{m.text}</div></div></div>)}</div>
      {t.status !== 'Closed' ? <><label htmlFor="tkComment" className="sr-only">Add a comment</label><textarea id="tkComment" rows={2} className="field !h-auto py-2 resize-none mt-2" placeholder={`Add a comment${manage ? ' or resolution note' : ''}…`} value={comment} onChange={e => setComment(e.target.value)} /></> : null}
      <details className="mt-3"><summary className="text-[12px] text-muted cursor-pointer">History ({t.hist.length})</summary><ul className="mt-2 text-[11.5px] text-muted flex flex-col gap-1">{t.hist.map((h, i) => <li key={i}>{h}</li>)}</ul></details>
    </Modal>
  );
}
