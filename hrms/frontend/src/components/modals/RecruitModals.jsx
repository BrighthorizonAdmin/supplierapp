import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import Button from '../common/Button.jsx';
import Pill from '../common/Pill.jsx';
import Tile from '../common/Tile.jsx';
import Avatar from '../common/Avatar.jsx';
import Icon from '../common/Icon.jsx';
import { KvRow, SecLabel, Stars, RATING, ratingOpts } from '../common/misc.jsx';
import { useRef, useState } from 'react';
import { useStore, getDB, getUser } from '../../store/store.js';
import { reload } from '../../store/sync.js';
import { errorText, serverPending, PENDING_TEXT } from '../../api/client.js';
import { empByName, isHR } from '../../utils/hr.js';
import { recruitmentApi } from '../../api/services.js';
import { act, submit } from '../../utils/act.js';
import { DEPTS, LOCS, TODAY } from '../../data/constants.js';
import { addDays, dowOf, fmt12, fmtD, fmtDY, inr } from '../../utils/format.js';
import { closeModal, openModal, setUiKey, toast } from '../../utils/ui.js';
import { REC_TONE, jobOf, recJobs, ivIcon, candMove, candDecline, candAccept, offerLetter, downloadResume, downloadInvite } from '../../utils/recruit.js';

const depts = () => { const m = getDB().masters; return m && m.departments && m.departments.length ? m.departments : DEPTS; };
const offices = () => { const m = getDB().masters; return m && m.offices && m.offices.length ? m.offices : LOCS; };
const people = () => getDB().emp.filter(e => e.st !== 'Exited').map(e => [e.id, e.name]);
const idOf = name => (getDB().emp.find(e => e.name === name) || {}).id;

// New or edit a job opening (HR)
export function JobModal({ id }) {
  const j = getDB().jobs.find(x => x.id === id) || {};
  const onSubmit = d => {
    const body = { title: d.title, department: d.dep, location: d.loc, openings: +d.open || 1, employmentType: d.etype, band: d.band, hiringManager: d.mgr, status: d.status, description: d.desc || '', ...(d.moreWhy ? { openingsReason: d.moreWhy } : {}) };
    return submit(() => (id ? recruitmentApi.updateJob(id, body) : recruitmentApi.createJob(body)), { reload: ['recruitment'] });
  };
  return (
    <Modal title={id ? 'Edit opening' : 'New job opening'} submit={id ? 'Save' : 'Publish opening'} onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="title" label="Role" req span value={j.title} ph="e.g. Sales Executive · field sales" />
        <Field name="dep" label="Department" type="select" options={depts()} value={j.dep || 'Sales'} />
        <Field name="loc" label="Location" type="select" options={offices()} value={j.loc} />
        <Field name="open" label="Openings" type="number" req min={id ? 0 : 1} value={j.open ?? 1} hint={j.openChange ? `An increase to ${j.openChange.to} is waiting for Admin` : 'More than approved needs Admin approval'} />
        <Field name="etype" label="Employment type" type="select" options={OFFER_TYPES} value={j.etype || 'Full-time'} hint="New offers follow it; offers already sent keep theirs" />
        <Field name="band" label="Salary band" value={j.band} ph="e.g. ₹3–6 L" />
        <Field name="mgr" label="Hiring manager" type="select" options={people()} value={j.mgrId || idOf(getUser().name)} />
        <Field name="status" label="Status" type="select" options={id ? ['Open', 'On hold', 'Filled', 'Closed'] : ['Open', 'On hold']} value={j.status || 'Open'} />
        <Field name="desc" label="Job description (shown on the job post and careers page)" type="textarea" span value={j.desc || ''} ph="What the role does, who we are looking for, and how to apply" />
        {id ? <Field name="moreWhy" label="If you raise the openings: why (Admin approves the increase)" type="textarea" span /> : null}
      </FieldGrid>
    </Modal>
  );
}

// Add a candidate to an open position
export function CandidateModal() {
  const onSubmit = d => {
    if (!d.job) { toast('There is no open position to add a candidate to'); return false; }
    const fd = new FormData();
    [['jobId', d.job], ['name', d.name], ['phone', d.phone], ['email', d.email], ['source', d.src], ['experience', d.exp], ['expectedCtc', d.ctc]].forEach(([k, v]) => fd.append(k, v || ''));
    if (d.cv && d.cv.size) fd.append('file', d.cv);
    return submit(() => recruitmentApi.addCandidate(fd), { reload: ['recruitment'] }).then(m => { setUiKey('rec-job', 'All'); return m; });
  };
  return (
    <Modal title="Add candidate" submit="Add candidate" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="job" label="Opening" type="select" req span options={recJobs().filter(j => j.status === 'Open').map(j => [j.id, `${j.title} · ${j.loc} · ${j.etype || 'Full-time'}`])} hint="The offer follows the opening's employment type" />
        <Field name="name" label="Full name" req />
        <Field name="phone" label="Phone" type="tel" req ph="+91 " />
        <Field name="email" label="Email" type="email" />
        <Field name="src" label="Source" type="select" options={['Naukri', 'LinkedIn', 'Referral', 'Website', 'Walk-in', 'Campus']} />
        <Field name="exp" label="Experience (years)" type="number" min={0} step={0.5} value={1} />
        <Field name="ctc" label="Expected CTC (₹ a year)" type="number" min={0} step={10000} />
        <Field name="cv" label="Resume (PDF, JPG or PNG)" type="file" span />
      </FieldGrid>
    </Modal>
  );
}

const Danger = ({ icon, onClick, children }) => <button type="button" className="btn btn-g !text-[rgb(var(--bad-ink))] mr-auto" onClick={onClick}><Icon name={icon} />{children}</button>;

// Candidate details, interview rounds, offer and the next step. Shown as a full page at /hr-recruit/candidates/:id
// (CandidatePage) and still available as a popup.
export function useCandidate(id) {
  const { db, user } = useStore();
  const x = db.cands.find(z => z.id === id);
  if (!x) return null;
  const j = jobOf(x.job);
  const iv = () => openModal(<InterviewModal id={x.id} />);
  let footer;
  if (!isHR()) footer = null; // managers give interview feedback only; stage moves, offers and hiring are HR and Admin
  else if (x.stage === 'Rejected') footer = <Button icon="rotate-ccw" onClick={() => candMove(x.id, 'Screening')}>Move back to screening</Button>;
  else if (x.stage === 'Hired') footer = <a href="#/hr-employees/new" className="btn btn-s" onClick={closeModal}><Icon name="user-plus" />Add as employee</a>;
  else footer = <>
    <Danger icon="x" onClick={() => candMove(x.id, 'Rejected')}>Reject</Danger>
    {{
      Applied: <Button kind="p" icon="arrow-right" onClick={() => candMove(x.id, 'Screening')}>Move to screening</Button>,
      Screening: <Button kind="p" icon="calendar-plus" onClick={iv}>Schedule interview</Button>,
      Interview: <><Button icon="calendar-plus" onClick={iv}>Another round</Button>{isHR() ? <Button kind="p" icon="file-signature" onClick={() => openModal(<OfferModal id={x.id} />)}>Make offer</Button> : null}</>,
      Offer: isHR() ? <><Button icon="x" onClick={() => candDecline(x.id)}>Declined</Button><Button kind="p" icon="check" onClick={() => candAccept(x.id)}>Offer accepted</Button></> : null
    }[x.stage]}
  </>;
  const body = (
    <>
      <div className="flex items-center gap-4 mb-4"><Avatar name={x.name} className="w-12 h-12 text-[14px]" /><div><div className="font-display text-[17px] font-semibold">{x.name}</div><div className="text-[12.5px] text-muted">{j.title} · {j.loc}</div><div className="mt-1.5 flex gap-1.5 items-center"><Pill tone={REC_TONE[x.stage]}>{x.stage}</Pill>{x.ready && x.stage === 'Interview' ? <span data-ready-offer title={x.readyBy ? `Cleared by ${x.readyBy}` : undefined}><Pill tone="good">Ready for offer</Pill></span> : null}</div></div></div>
      <div className="grid sm:grid-cols-2 gap-x-8">
        <div className="divide-y divide-line"><KvRow label="Phone">{x.phone}</KvRow><KvRow label="Email">{x.email}</KvRow><KvRow label="Source">{x.src}</KvRow><KvRow label="Resume">{x.resume ? <button type="button" className="text-acc hover:underline" onClick={() => downloadResume(x.id, x.resume)}>{x.resume}</button> : ''}</KvRow></div>
        <div className="divide-y divide-line"><KvRow label="Experience">{x.exp + ' years'}</KvRow><KvRow label="Expected CTC">{x.ctc ? inr(x.ctc) : ''}</KvRow><KvRow label="Applied">{fmtDY(x.applied)}</KvRow><KvRow label="Hiring manager">{j.mgr}</KvRow></div>
      </div>
      <div className="mt-5"><SecLabel>Interviews</SecLabel>
        {x.interviews.length ? <ul className="divide-y divide-line">{x.interviews.map((v, i) => <li key={i} className="flex gap-3 py-2.5"><Tile icon={ivIcon(v.mode)} color="indigo" size="w-8 h-8" iconClass="w-4 h-4" /><div className={`flex-1 min-w-0 ${v.status === 'Cancelled' ? 'opacity-60' : ''}`}><div className="text-[12.5px] font-semibold">Round {v.round || i + 1} · {v.mode} with {v.by}</div><div className={`text-[11.5px] text-muted ${v.status === 'Cancelled' ? 'line-through' : ''}`}>{dowOf(v.date)} {fmtD(v.date)}, {fmt12(v.time)}</div>{v.rating ? <><div className="mt-1"><Stars n={v.rating} /></div><div className="text-[12px] mt-1">{v.fb}</div></> : null}
          {v.status === 'Cancelled' ? <div className="text-[11.5px] x-bad mt-1">{`Cancelled${v.cancelReason ? ': ' + v.cancelReason : ''}`}</div> : v.changes ? <div className="text-[11px] text-muted mt-0.5">{`Rescheduled ${v.changes} time${v.changes === 1 ? '' : 's'}`}</div> : null}
          </div>{/* HR-103: calendar invite, reschedule / cancel before feedback, feedback once the interview has started */}
          <div className="flex flex-wrap gap-1.5 justify-end items-start" data-iv-actions={v.id}>
          {v.status !== 'Cancelled' && (isHR() || v.mine) ? <Button kind="s !h-7" icon="calendar-plus" onClick={() => downloadInvite(v.id, `interview-${x.id}-round-${v.round || i + 1}.ics`)}>Add to calendar</Button> : null}
          {v.status !== 'Cancelled' && !v.rating && isHR() && !['Hired', 'Rejected'].includes(x.stage) ? <><Button kind="s !h-7" icon="calendar-clock" onClick={() => openModal(<RescheduleModal id={x.id} i={i} />)}>Reschedule</Button><Button kind="s !h-7" icon="calendar-x" onClick={() => openModal(<CancelIvModal id={x.id} i={i} />)}>Cancel</Button></> : null}
          {v.status !== 'Cancelled' && !v.rating && (isHR() || v.mine) && !['Hired', 'Rejected'].includes(x.stage) ? (`${v.date}T${v.time}` <= `${TODAY}T${new Date().toTimeString().slice(0, 5)}` ? <Button kind="s !h-7" icon="message-square" onClick={() => openModal(<FeedbackModal id={x.id} i={i} />)}>Add feedback</Button> : <span className="text-[11px] text-muted">Feedback after the interview</span>) : null}
          </div></li>)}</ul>
          : <p className="text-[12.5px] text-muted py-2">No interviews yet.</p>}
      </div>
      {x.offer ? <div className="mt-4"><SecLabel>Offer</SecLabel><div className="rounded-[10px] bg-[rgb(var(--fill))] p-3 flex flex-wrap items-center gap-4 text-[12.5px]">{x.offer.type && x.offer.type !== 'Full-time' ? <span><b className="font-semibold">{x.offer.terms}</b></span> : <span>CTC <b className="font-semibold num">{inr(x.offer.ctc)}</b></span>}<span>{x.offer.type === 'Intern' ? 'Starts' : 'Joining'} <b className="font-semibold">{fmtDY(x.offer.doj)}</b></span><Pill tone={x.offer.status === 'Accepted' ? 'good' : x.offer.status === 'Declined' ? 'bad' : 'warn'}>{x.offer.status}</Pill><span className="flex-1" /><Button kind="s !h-7" icon="file-down" onClick={() => offerLetter(x.id)}>Offer letter</Button>{x.offer.status === 'Sent' && x.stage === 'Offer' ? <Button kind="s !h-7" icon="mail" title={x.email ? `Email the offer letter and a new accept link to ${x.email}` : 'Add the candidate\'s email first'} disabled={!x.email} onClick={() => { if (window.confirm(`Email the offer to ${x.email}? It includes the offer letter and a new accept link; earlier links stop working.`)) act(() => recruitmentApi.emailOffer(x.id), { reload: ['recruitment'] }); }}>Email offer</Button> : null}</div></div> : null}
      <CandNotes x={x} />
      {x.stages && x.stages.length ? <div className="mt-5" data-cand-stages><SecLabel>Stage history</SecLabel><ol className="flex flex-col gap-1.5">{x.stages.map((g, i) => (
        <li key={i} className="flex gap-3 text-[12.5px]"><span className="mt-1.5 w-2 h-2 rounded-full bg-acc shrink-0" /><div className="flex-1"><b className="font-semibold">{g.from ? `${g.from} → ${g.to}` : g.to}</b></div><div className="text-[11px] text-muted">{g.at ? fmtDY(String(g.at).slice(0, 10)) : g.on ? fmtDY(g.on) : ''}{g.by ? ' · ' + g.by : ''}</div></li>
      ))}</ol></div> : null}
      {x.history && x.history.length ? <div className="mt-5"><SecLabel>Activity</SecLabel><ol className="flex flex-col gap-2">{x.history.slice().reverse().map((h, i) => (
        <li key={i} className="flex gap-3 text-[12.5px]"><span className="mt-1.5 w-2 h-2 rounded-full bg-acc shrink-0" /><div><div>{h.action}</div><div className="text-[11px] text-muted">{h.at ? fmtDY(String(h.at).slice(0, 10)) : ''}{h.by ? ' · ' + h.by : ''}</div></div></li>
      ))}</ol></div> : null}
    </>
  );
  return { x, body, footer };
}

// HR-099 (decided 17 Dec 2026): notes on a candidate. HR and Admin write; the opening's hiring manager reads (the server
// sends notes only to them). Nothing is deleted: the author can correct a note (earlier wording kept) or withdraw it.
function NoteEditModal({ x, n }) {
  return <Modal title="Correct note" sub="The earlier wording stays on record." submit="Save" onSubmit={d => submit(() => recruitmentApi.editNote(x.id, n.id, d.text.trim()), { reload: ['recruitment'] })}>
    <FieldGrid><Field name="text" label="Note" type="textarea" req span value={n.text} /></FieldGrid></Modal>;
}
function NoteWithdrawModal({ x, n }) {
  return <Modal title="Withdraw note" sub="It stays on record, marked as withdrawn." submit="Withdraw" danger onSubmit={d => submit(() => recruitmentApi.withdrawNote(x.id, n.id, (d.reason || '').trim()), { reload: ['recruitment'] })}>
    <FieldGrid><Field name="reason" label="Why (optional)" span /></FieldGrid></Modal>;
}
function CandNotes({ x }) {
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  if (!x.notes) return null; // not for interviewers or others
  const add = () => {
    const f = ref.current, text = f.value.trim();
    if (text.length < 3) return toast('Write the note (at least 3 characters)');
    setBusy(true);
    recruitmentApi.addNote(x.id, text).then(async r => { f.value = ''; await reload('recruitment'); toast((r && r.message) || 'Note added'); })
      .catch(err => toast(errorText(err))).finally(() => setBusy(false));
  };
  const notes = x.notes, when = d => (d ? fmtDY(String(d).slice(0, 10)) : '');
  return (
    <div className="mt-5" data-cand-notes><SecLabel>Notes</SecLabel>
      {notes.length ? <ul className="flex flex-col gap-2 mb-3">{notes.slice().reverse().map((n, i) => <li key={n.id || i} data-note={n.id} className={`rounded-[10px] t-neu p-3 text-[12.5px] ${n.withdrawn ? 'opacity-60' : ''}`}>
        <div className={`whitespace-pre-wrap ${n.withdrawn ? 'line-through' : ''}`}>{n.text}</div>
        <div className="text-[11px] text-muted mt-1 flex flex-wrap gap-x-2 items-center"><span>{when(n.at)}{n.by ? ' · ' + n.by : ''}</span>
          {n.editedAt ? <span title={n.versions.map(v => `${when(v.at)}: ${v.text}`).join('\n')}>{`edited ${when(n.editedAt)} (earlier wording kept)`}</span> : null}
          {n.withdrawn ? <span className="x-bad">{`withdrawn ${when(n.withdrawnAt)}${n.withdrawReason ? ': ' + n.withdrawReason : ''}`}</span> : null}
          {n.mine && !n.withdrawn ? <><button type="button" className="text-acc hover:underline" onClick={() => openModal(<NoteEditModal x={x} n={n} />)}>Correct</button><button type="button" className="text-acc hover:underline" onClick={() => openModal(<NoteWithdrawModal x={x} n={n} />)}>Withdraw</button></> : null}
        </div>
        {n.versions.length ? <details className="mt-1 text-[11px] text-muted"><summary>Earlier wording ({n.versions.length})</summary>{n.versions.map((v, k) => <div key={k} className="whitespace-pre-wrap mt-1">{`${when(v.at)}: ${v.text}`}</div>)}</details> : null}
      </li>)}</ul> : <p className="text-[12.5px] text-muted mb-2">No notes yet.</p>}
      {isHR() ? <div className="flex gap-2 items-start" role="group">
        <textarea ref={ref} rows={2} maxLength={2000} aria-label="New note" className="field !h-auto py-2 resize-none flex-1" placeholder={`Add a note about ${x.name.split(' ')[0]}`} />
        <button type="button" className="btn btn-s" disabled={busy} onClick={add}><Icon name="plus" />Add note</button>
      </div> : <p className="text-[11.5px] text-muted">Notes are written by HR.</p>}
    </div>
  );
}

export function CandViewModal({ id }) {
  const p = useCandidate(id);
  return p ? <Modal title={p.x.name} wide footer={p.footer}>{p.body}</Modal> : null;
}

export function InterviewModal({ id }) {
  const db = getDB(), x = db.cands.find(z => z.id === id), j = jobOf(x.job);
  const onSubmit = d => {
    if (d.date < TODAY) { toast('Pick today or a later date'); return false; }
    return submit(() => recruitmentApi.scheduleInterview(id, { date: d.date, time: d.time, interviewer: d.by, mode: d.mode }), { reload: ['recruitment'] });
  };
  return (
    <Modal title="Schedule interview" sub="Interviewers are managers, HR or Admin; they give their feedback here." submit="Schedule" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="date" label="Date" type="date" req value={addDays(TODAY, 2)} />
        <Field name="time" label="Time" type="time" req value="11:00" />
        <Field name="by" label="Interviewer" type="select" options={db.interviewers.map(p => [p.employeeId, `${p.name} · ${p.designation}`])} value={j.mgrId} />
        <Field name="mode" label="Mode" type="select" options={['In person', 'Video', 'Phone']} />
      </FieldGrid>
    </Modal>
  );
}

// HR-103: move or cancel a round before its feedback; the interviewer (and the candidate, by email) get an updated invite
export function RescheduleModal({ id, i }) {
  const db = getDB(), x = db.cands.find(z => z.id === id), v = x.interviews[i];
  const onSubmit = d => submit(() => recruitmentApi.rescheduleInterview(v.id, { date: d.date, time: d.time, interviewer: d.by, mode: d.mode, reason: d.reason.trim() }), { reload: ['recruitment'] });
  return (
    <Modal title={`Reschedule round ${v.round || i + 1}`} sub="The interviewer is told and gets an updated calendar invite." submit="Reschedule" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="date" label="Date" type="date" req value={v.date} />
        <Field name="time" label="Time" type="time" req value={v.time} />
        <Field name="by" label="Interviewer" type="select" options={db.interviewers.map(p => [p.employeeId, `${p.name} · ${p.designation}`])} value={v.byId} />
        <Field name="mode" label="Mode" type="select" options={['In person', 'Video', 'Phone']} value={v.mode} />
        <Field name="reason" label="Why is it moved?" req span />
      </FieldGrid>
    </Modal>
  );
}
export function CancelIvModal({ id, i }) {
  const x = getDB().cands.find(z => z.id === id), v = x.interviews[i];
  return (
    <Modal title={`Cancel round ${v.round || i + 1}`} sub="The round stays on record, marked cancelled; the interviewer is told." submit="Cancel interview" danger onSubmit={d => submit(() => recruitmentApi.cancelInterview(v.id, d.reason.trim()), { reload: ['recruitment'] })}>
      <FieldGrid><Field name="reason" label="Reason" req span /></FieldGrid>
    </Modal>
  );
}

export function FeedbackModal({ id, i }) {
  const x = getDB().cands.find(z => z.id === id), iv = x.interviews[i];
  const onSubmit = d => submit(() => recruitmentApi.feedback(iv.id, { rating: +d.rating, recommendation: d.next, feedback: d.fb }), { reload: ['recruitment'] });
  return (
    <Modal title="Interview feedback" sub={`${x.name} · round ${iv.round || i + 1}`} submit="Save feedback" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="rating" label="Rating" type="select" options={ratingOpts} value={3} />
        <Field name="next" label="Recommendation" type="select" options={[['next', 'Move forward'], ['hold', 'Hold'], ['reject', 'Reject']]} />
        <Field name="fb" label="Notes" type="textarea" req span ph="Strengths, gaps and anything HR should know" />
      </FieldGrid>
    </Modal>
  );
}

// the offer's type and pay (decided 26 Dec 2026): full-time = annual CTC; part-time = monthly salary and hours a week;
// intern = 3 or 6 months, monthly stipend and an optional monthly pay after confirmation. The letter follows the type.
const OFFER_TYPES = ['Full-time', 'Part-time', 'Intern'];
const termsBody = d => ({ type: d.otype, joiningDate: d.doj, ...(d.otype === 'Intern' ? { months: +d.months, stipend: +d.stipend, confirmedPay: d.confirmedPay === '' ? 0 : +d.confirmedPay } : d.otype === 'Part-time' ? { monthlyPay: +d.monthlyPay, hoursPerWeek: +d.hoursPerWeek } : { ctc: +d.ctc }) });
function OfferTerms({ type = 'Full-time', from, o = {}, ctc, doj }) {
  return <>
    <input type="hidden" name="otype" value={type} />
    <div className="sm:col-span-2 text-[12.5px]" data-offer-type={type}><span className="text-muted">Employment type: </span><b className="font-semibold">{type}</b><span className="text-muted"> ({from})</span></div>
    <Field name="doj" label={type === 'Intern' ? 'Internship starts on' : 'Joining date'} type="date" req value={doj} />
    {type === 'Intern' ? <>
      <Field name="months" label="Internship length" type="select" options={[['3', '3 months'], ['6', '6 months']]} value={String(o.months || 3)} />
      <Field name="stipend" label="Stipend per month (₹)" type="number" req min={1} step={1} value={o.stipend || ''} />
      <Field name="confirmedPay" label="Pay per month after confirmation (₹)" type="number" min={0} step={1} value={o.confirmedPay || ''} hint="Optional: stated in the letter if filled" />
    </> : type === 'Part-time' ? <>
      <Field name="monthlyPay" label="Salary per month (₹)" type="number" req min={1} step={1} value={o.monthlyPay || ''} />
      <Field name="hoursPerWeek" label="Hours per week" type="number" req min={1} max={40} step={1} value={o.hoursPerWeek || 20} />
    </> : <Field name="ctc" label="Annual CTC (₹)" type="number" req min={0} step={10000} value={ctc} />}
  </>;
}

export function OfferModal({ id }) {
  const x = getDB().cands.find(z => z.id === id);
  const onSubmit = d => submit(() => recruitmentApi.makeOffer(id, termsBody(d)), { reload: ['recruitment'] });
  return (
    <Modal title="Make an offer" sub="The offer letter follows the opening's employment type. Only HR and Admin see the pay." submit="Send offer" onSubmit={onSubmit}>
      <FieldGrid>
        <OfferTerms type={(recJobs().find(j => j.id === x.job) || {}).etype || 'Full-time'} from="from the opening" ctc={x.ctc} doj={addDays(TODAY, 14)} />
      </FieldGrid>
    </Modal>
  );
}

// HR-105 (decided 17 Dec 2026): change an open offer; earlier terms are kept and a new accept link replaces the old one
export function ReviseOfferModal({ id }) {
  const x = getDB().cands.find(z => z.id === id);
  const onSubmit = d => submit(() => recruitmentApi.reviseOffer(id, { ...termsBody(d), reason: d.reason.trim() }), { reload: ['recruitment'], ok: r => {
    if (r && r.token) { const url = `${location.origin}${location.pathname}#/offer/${r.token}`; navigator.clipboard.writeText(url).catch(() => window.prompt('Copy the new accept link', url)); }
    return (r && r.message ? r.message + ' The new link is copied.' : 'Offer revised');
  } });
  return (
    <Modal title="Revise offer" sub="The earlier terms are kept on record. The old accept link stops working; share the new one." submit="Revise offer" onSubmit={onSubmit}>
      <FieldGrid>
        <OfferTerms type={x.offer.type || 'Full-time'} from="as offered" o={x.offer} ctc={x.offer.ctc} doj={x.offer.doj < TODAY ? addDays(TODAY, 7) : x.offer.doj} />
        <Field name="reason" label="Why does it change?" req span />
      </FieldGrid>
    </Modal>
  );
}

// Manpower requisition: Admin approves it before the opening goes live
export function ReqModal() {
  const me = getUser().name;
  // HR-094 (decided 17 Dec 2026): band required; a replacement names who has left or is leaving
  const db = getDB(), leaving = new Set((db.exits || []).filter(x => ['Pending approval', 'Serving notice', 'Completed'].includes(x.status)).map(x => x.name));
  const leavers = db.emp.filter(e => e.st === 'Exited' || leaving.has(e.name)).map(e => [e.id, `${e.name} (${e.id})`]);
  const onSubmit = d => submit(() => recruitmentApi.raiseRequisition({ title: d.title, department: d.dep, location: d.loc, openings: +d.open || 1, employmentType: d.etype, kind: d.kind, band: d.band, hiringManager: d.mgr, justification: d.just, ...(d.kind === 'Replacement' ? { replaces: d.replaces } : {}) }), { reload: ['recruitment'] });
  return (
    <Modal title="Raise a manpower requisition" sub="Admin approves it before the opening goes live." submit="Send for approval" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="title" label="Role" req span />
        <Field name="dep" label="Department" type="select" options={depts()} value={(empByName(me) || {}).dep || 'Sales'} />
        <Field name="loc" label="Location" type="select" options={offices()} value={(empByName(me) || {}).loc} />
        <Field name="etype" label="Employment type" type="select" options={OFFER_TYPES} value="Full-time" hint="Offers and offer letters for this opening follow it" />
        <Field name="open" label="Openings" type="number" req min={1} value={1} />
        <Field name="kind" label="Requisition type" type="select" options={['New position', 'Replacement']} />
        <Field name="band" label="Salary band" req ph="e.g. ₹3–5 L" />
        <Field name="replaces" label="Replaces (for a replacement)" type="select" options={[['', '—'], ...leavers]} />
        <Field name="mgr" label="Hiring manager" type="select" options={people()} value={idOf(me)} />
        <Field name="just" label="Why is this needed?" type="textarea" req span />
      </FieldGrid>
    </Modal>
  );
}
