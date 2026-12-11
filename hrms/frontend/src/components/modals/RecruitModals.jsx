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
import { submit } from '../../utils/act.js';
import { DEPTS, LOCS, TODAY } from '../../data/constants.js';
import { addDays, dowOf, fmt12, fmtD, fmtDY, inr } from '../../utils/format.js';
import { closeModal, openModal, setUiKey, toast } from '../../utils/ui.js';
import { REC_TONE, jobOf, recJobs, ivIcon, candMove, candDecline, candAccept, offerLetter, downloadResume } from '../../utils/recruit.js';

const depts = () => { const m = getDB().masters; return m && m.departments && m.departments.length ? m.departments : DEPTS; };
const offices = () => { const m = getDB().masters; return m && m.offices && m.offices.length ? m.offices : LOCS; };
const people = () => getDB().emp.filter(e => e.st !== 'Exited').map(e => [e.id, e.name]);
const idOf = name => (getDB().emp.find(e => e.name === name) || {}).id;

// New or edit a job opening (HR)
export function JobModal({ id }) {
  const j = getDB().jobs.find(x => x.id === id) || {};
  const onSubmit = d => {
    const body = { title: d.title, department: d.dep, location: d.loc, openings: +d.open || 1, band: d.band, hiringManager: d.mgr, status: d.status, description: d.desc || '' };
    return submit(() => (id ? recruitmentApi.updateJob(id, body) : recruitmentApi.createJob(body)), { reload: ['recruitment'] });
  };
  return (
    <Modal title={id ? 'Edit opening' : 'New job opening'} submit={id ? 'Save' : 'Publish opening'} onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="title" label="Role" req span value={j.title} ph="e.g. Sales Executive · field sales" />
        <Field name="dep" label="Department" type="select" options={depts()} value={j.dep || 'Sales'} />
        <Field name="loc" label="Location" type="select" options={offices()} value={j.loc} />
        <Field name="open" label="Openings" type="number" req min={id ? 0 : 1} value={j.open ?? 1} />
        <Field name="band" label="Salary band" value={j.band} ph="e.g. ₹3–6 L" />
        <Field name="mgr" label="Hiring manager" type="select" options={people()} value={j.mgrId || idOf(getUser().name)} />
        <Field name="status" label="Status" type="select" options={id ? ['Open', 'On hold', 'Filled', 'Closed'] : ['Open', 'On hold']} value={j.status || 'Open'} />
        <Field name="desc" label="Job description (shown on the job post and careers page)" type="textarea" span value={j.desc || ''} ph="What the role does, who we are looking for, and how to apply" />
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
        <Field name="job" label="Opening" type="select" req span options={recJobs().filter(j => j.status === 'Open').map(j => [j.id, `${j.title} · ${j.loc}`])} />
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
      <div className="flex items-center gap-4 mb-4"><Avatar name={x.name} className="w-12 h-12 text-[14px]" /><div><div className="font-display text-[17px] font-semibold">{x.name}</div><div className="text-[12.5px] text-muted">{j.title} · {j.loc}</div><div className="mt-1.5"><Pill tone={REC_TONE[x.stage]}>{x.stage}</Pill></div></div></div>
      <div className="grid sm:grid-cols-2 gap-x-8">
        <div className="divide-y divide-line"><KvRow label="Phone">{x.phone}</KvRow><KvRow label="Email">{x.email}</KvRow><KvRow label="Source">{x.src}</KvRow><KvRow label="Resume">{x.resume ? <button type="button" className="text-acc hover:underline" onClick={() => downloadResume(x.id, x.resume)}>{x.resume}</button> : ''}</KvRow></div>
        <div className="divide-y divide-line"><KvRow label="Experience">{x.exp + ' years'}</KvRow><KvRow label="Expected CTC">{x.ctc ? inr(x.ctc) : ''}</KvRow><KvRow label="Applied">{fmtDY(x.applied)}</KvRow><KvRow label="Hiring manager">{j.mgr}</KvRow></div>
      </div>
      <div className="mt-5"><SecLabel>Interviews</SecLabel>
        {x.interviews.length ? <ul className="divide-y divide-line">{x.interviews.map((v, i) => <li key={i} className="flex gap-3 py-2.5"><Tile icon={ivIcon(v.mode)} color="indigo" size="w-8 h-8" iconClass="w-4 h-4" /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold">Round {i + 1} · {v.mode} with {v.by}</div><div className="text-[11.5px] text-muted">{dowOf(v.date)} {fmtD(v.date)}, {fmt12(v.time)}</div>{v.rating ? <><div className="mt-1"><Stars n={v.rating} /></div><div className="text-[12px] mt-1">{v.fb}</div></> : null}</div>
          {!v.rating && (isHR() || v.mine) && !['Hired', 'Rejected'].includes(x.stage) ? <Button kind="s !h-7" icon="message-square" onClick={() => openModal(<FeedbackModal id={x.id} i={i} />)}>Add feedback</Button> : null}</li>)}</ul>
          : <p className="text-[12.5px] text-muted py-2">No interviews yet.</p>}
      </div>
      {x.offer ? <div className="mt-4"><SecLabel>Offer</SecLabel><div className="rounded-[10px] bg-[rgb(var(--fill))] p-3 flex flex-wrap items-center gap-4 text-[12.5px]"><span>CTC <b className="font-semibold num">{inr(x.offer.ctc)}</b></span><span>Joining <b className="font-semibold">{fmtDY(x.offer.doj)}</b></span><Pill tone={x.offer.status === 'Accepted' ? 'good' : x.offer.status === 'Declined' ? 'bad' : 'warn'}>{x.offer.status}</Pill><span className="flex-1" /><Button kind="s !h-7" icon="file-down" onClick={() => offerLetter(x.id)}>Offer letter</Button></div></div> : null}
      <CandNotes x={x} />
      {x.history && x.history.length ? <div className="mt-5"><SecLabel>Stage history</SecLabel><ol className="flex flex-col gap-2">{x.history.slice().reverse().map((h, i) => (
        <li key={i} className="flex gap-3 text-[12.5px]"><span className="mt-1.5 w-2 h-2 rounded-full bg-acc shrink-0" /><div><div>{h.action}</div><div className="text-[11px] text-muted">{h.at ? fmtDY(String(h.at).slice(0, 10)) : ''}{h.by ? ' · ' + h.by : ''}</div></div></li>
      ))}</ol></div> : null}
    </>
  );
  return { x, body, footer };
}

// Notes on a candidate (HR, Admin, hiring manager). POST /api/recruitment/candidates/:id/notes is still to be added on the
// server: until then the form says so and nothing is lost silently.
function CandNotes({ x }) {
  const [busy, setBusy] = useState(false), [pending, setPending] = useState(false);
  const ref = useRef(null);
  const add = () => {
    const f = ref.current, text = f.value.trim();
    if (!text) return toast('Write a note first');
    setBusy(true);
    recruitmentApi.addNote(x.id, text).then(async r => { f.value = ''; await reload('recruitment'); toast((r && r.message) || 'Note added'); })
      .catch(err => { if (serverPending(err)) { setPending(true); toast(PENDING_TEXT); } else toast(errorText(err)); })
      .finally(() => setBusy(false));
  };
  const notes = x.notes || [];
  return (
    <div className="mt-5"><SecLabel>Notes</SecLabel>
      {notes.length ? <ul className="flex flex-col gap-2 mb-3">{notes.slice().reverse().map((n, i) => <li key={n.id || i} className="rounded-[10px] t-neu p-3 text-[12.5px]"><div className="whitespace-pre-wrap">{n.text}</div><div className="text-[11px] text-muted mt-1">{n.at ? fmtDY(String(n.at).slice(0, 10)) : ''}{n.by ? ' · ' + n.by : ''}</div></li>)}</ul> : <p className="text-[12.5px] text-muted mb-2">No notes yet.</p>}
      {pending ? <p className="text-[11.5px] x-warn mb-2">Saving notes needs the server update that is still being built.</p> : null}
      <div className="flex gap-2 items-start" role="group">
        <textarea ref={ref} rows={2} maxLength={2000} aria-label="New note" className="field !h-auto py-2 resize-none flex-1" placeholder={`Add a note about ${x.name.split(' ')[0]}`} />
        <button type="button" className="btn btn-s" disabled={busy} onClick={add}><Icon name="plus" />Add note</button>
      </div>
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

export function OfferModal({ id }) {
  const x = getDB().cands.find(z => z.id === id);
  const onSubmit = d => submit(() => recruitmentApi.makeOffer(id, { ctc: +d.ctc, joiningDate: d.doj }), { reload: ['recruitment'] });
  return (
    <Modal title="Make an offer" sub="The offer letter is generated from these details. Only HR and Admin see the CTC." submit="Send offer" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="ctc" label="Annual CTC (₹)" type="number" req min={0} step={10000} value={x.ctc} />
        <Field name="doj" label="Joining date" type="date" req value={addDays(TODAY, 14)} />
      </FieldGrid>
    </Modal>
  );
}

// Manpower requisition: Admin approves it before the opening goes live
export function ReqModal() {
  const me = getUser().name;
  const onSubmit = d => submit(() => recruitmentApi.raiseRequisition({ title: d.title, department: d.dep, location: d.loc, openings: +d.open || 1, kind: d.kind, band: d.band, hiringManager: d.mgr, justification: d.just }), { reload: ['recruitment'] });
  return (
    <Modal title="Raise a manpower requisition" sub="Admin approves it before the opening goes live." submit="Send for approval" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="title" label="Role" req span />
        <Field name="dep" label="Department" type="select" options={depts()} value={(empByName(me) || {}).dep || 'Sales'} />
        <Field name="loc" label="Location" type="select" options={offices()} value={(empByName(me) || {}).loc} />
        <Field name="open" label="Openings" type="number" req min={1} value={1} />
        <Field name="kind" label="Type" type="select" options={['New position', 'Replacement']} />
        <Field name="band" label="Salary band" ph="e.g. ₹3–5 L" />
        <Field name="mgr" label="Hiring manager" type="select" options={people()} value={idOf(me)} />
        <Field name="just" label="Why is this needed?" type="textarea" req span />
      </FieldGrid>
    </Modal>
  );
}
