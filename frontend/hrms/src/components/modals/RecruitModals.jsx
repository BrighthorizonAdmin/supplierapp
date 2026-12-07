import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import Button from '../common/Button.jsx';
import Pill from '../common/Pill.jsx';
import Tile from '../common/Tile.jsx';
import Avatar from '../common/Avatar.jsx';
import Icon from '../common/Icon.jsx';
import { KvRow, SecLabel, Stars, RATING, ratingOpts } from '../common/misc.jsx';
import { useStore, getDB, getUser, update, audit } from '../../store/store.js';
import { empByName, empNames, isHR } from '../../utils/hr.js';
import { DEPTS, LOCS, TODAY } from '../../data/constants.js';
import { addDays, dowOf, fmt12, fmtD, fmtDY, inr } from '../../utils/format.js';
import { closeModal, openModal, setUiKey, toast } from '../../utils/ui.js';
import { dlStored } from '../../utils/docs.js';
import { REC_TONE, RESUMES, jobOf, recJobs, ivIcon, candMove, candDecline, candAccept, offerLetter, nextJobId } from '../../utils/recruit.js';

// New or edit a job opening (HR)
export function JobModal({ id }) {
  const j = getDB().jobs.find(x => x.id === id) || {};
  const onSubmit = d => {
    const data = { title: d.title, dep: d.dep, loc: d.loc, open: +d.open || 1, band: d.band, mgr: d.mgr, status: d.status };
    return update(db => {
      const x = db.jobs.find(z => z.id === id);
      if (x) { Object.assign(x, data); audit(db, 'Recruitment', `Edited opening ${d.title}`, x.id); return `${d.title} updated`; }
      const nid = nextJobId(db); db.jobs.push({ id: nid, posted: TODAY, ...data }); audit(db, 'Recruitment', `Published opening ${d.title}`, nid); return `${d.title} published`;
    });
  };
  return (
    <Modal title={id ? 'Edit opening' : 'New job opening'} submit={id ? 'Save' : 'Publish opening'} onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="title" label="Role" req span value={j.title} ph="e.g. Sales Executive · field sales" />
        <Field name="dep" label="Department" type="select" options={DEPTS} value={j.dep || 'Sales'} />
        <Field name="loc" label="Location" type="select" options={LOCS} value={j.loc || 'Hyderabad'} />
        <Field name="open" label="Openings" type="number" req min={1} value={j.open || 1} />
        <Field name="band" label="Salary band" value={j.band} ph="e.g. ₹3–6 L" />
        <Field name="mgr" label="Hiring manager" type="select" options={empNames()} value={j.mgr || 'Sanjay Rao'} />
        <Field name="status" label="Status" type="select" options={['Open', 'On hold', 'Filled', 'Closed']} value={j.status || 'Open'} />
      </FieldGrid>
    </Modal>
  );
}

// Add a candidate to an open position
export function CandidateModal() {
  const onSubmit = d => {
    if (!d.job) { toast('There is no open position to add a candidate to'); return false; }
    const f = d.cv && d.cv.size ? d.cv : null;
    update(db => {
      const id = 'C' + (++db.seq.cand); if (f) RESUMES[id] = { url: URL.createObjectURL(f), name: f.name };
      db.cands.push({ id, job: d.job, name: d.name, phone: d.phone, email: d.email, src: d.src, stage: 'Applied', exp: +d.exp || 0, ctc: +d.ctc || 0, applied: TODAY, resume: f ? f.name : '', interviews: [], offer: null });
      audit(db, 'Recruitment', `Added candidate ${d.name} for ${jobOf(d.job).title}`, id);
    });
    setUiKey('rec-job', 'All');
    return `${d.name} added to Applied`;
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
        <Field name="cv" label="Resume" type="file" span />
      </FieldGrid>
    </Modal>
  );
}

const Danger = ({ icon, onClick, children }) => <button type="button" className="btn btn-g !text-[rgb(var(--bad-ink))] mr-auto" onClick={onClick}><Icon name={icon} />{children}</button>;

// Candidate card: details, interview rounds, offer and the next step
export function CandViewModal({ id }) {
  const { db, user } = useStore();
  const x = db.cands.find(z => z.id === id);
  if (!x) return null;
  const j = jobOf(x.job);
  const iv = () => openModal(<InterviewModal id={x.id} />);
  let footer;
  if (x.stage === 'Rejected') footer = isHR() ? <Button icon="rotate-ccw" onClick={() => candMove(x.id, 'Screening')}>Move back to screening</Button> : null;
  else if (x.stage === 'Hired') footer = <a href="#/hr-onboard" className="btn btn-s" onClick={closeModal}><Icon name="clipboard-check" />Go to onboarding</a>;
  else footer = <>
    <Danger icon="x" onClick={() => candMove(x.id, 'Rejected')}>Reject</Danger>
    {{
      Applied: <Button kind="p" icon="arrow-right" onClick={() => candMove(x.id, 'Screening')}>Move to screening</Button>,
      Screening: <Button kind="p" icon="calendar-plus" onClick={iv}>Schedule interview</Button>,
      Interview: <><Button icon="calendar-plus" onClick={iv}>Another round</Button>{isHR() ? <Button kind="p" icon="file-signature" onClick={() => openModal(<OfferModal id={x.id} />)}>Make offer</Button> : null}</>,
      Offer: isHR() ? <><Button icon="x" onClick={() => candDecline(x.id)}>Declined</Button><Button kind="p" icon="check" onClick={() => candAccept(x.id)}>Offer accepted</Button></> : null
    }[x.stage]}
  </>;
  return (
    <Modal title={x.name} wide footer={footer}>
      <div className="flex items-center gap-4 mb-4"><Avatar name={x.name} className="w-12 h-12 text-[14px]" /><div><div className="font-display text-[17px] font-semibold">{x.name}</div><div className="text-[12.5px] text-muted">{j.title} · {j.loc}</div><div className="mt-1.5"><Pill tone={REC_TONE[x.stage]}>{x.stage}</Pill></div></div></div>
      <div className="grid sm:grid-cols-2 gap-x-8">
        <div className="divide-y divide-line"><KvRow label="Phone">{x.phone}</KvRow><KvRow label="Email">{x.email}</KvRow><KvRow label="Source">{x.src}</KvRow><KvRow label="Resume">{x.resume ? <button type="button" className="text-acc hover:underline" onClick={() => dlStored(RESUMES[x.id], toast)}>{x.resume}</button> : ''}</KvRow></div>
        <div className="divide-y divide-line"><KvRow label="Experience">{x.exp + ' years'}</KvRow><KvRow label="Expected CTC">{x.ctc ? inr(x.ctc) : ''}</KvRow><KvRow label="Applied">{fmtDY(x.applied)}</KvRow><KvRow label="Hiring manager">{j.mgr}</KvRow></div>
      </div>
      <div className="mt-5"><SecLabel>Interviews</SecLabel>
        {x.interviews.length ? <ul className="divide-y divide-line">{x.interviews.map((v, i) => <li key={i} className="flex gap-3 py-2.5"><Tile icon={ivIcon(v.mode)} color="indigo" size="w-8 h-8" iconClass="w-4 h-4" /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold">Round {i + 1} · {v.mode} with {v.by}</div><div className="text-[11.5px] text-muted">{dowOf(v.date)} {fmtD(v.date)}, {fmt12(v.time)}</div>{v.rating ? <><div className="mt-1"><Stars n={v.rating} /></div><div className="text-[12px] mt-1">{v.fb}</div></> : null}</div>
          {!v.rating && (isHR() || v.by === user.name) && !['Hired', 'Rejected'].includes(x.stage) ? <Button kind="s !h-7" icon="message-square" onClick={() => openModal(<FeedbackModal id={x.id} i={i} />)}>Add feedback</Button> : null}</li>)}</ul>
          : <p className="text-[12.5px] text-muted py-2">No interviews yet.</p>}
      </div>
      {x.offer ? <div className="mt-4"><SecLabel>Offer</SecLabel><div className="rounded-[10px] bg-[rgb(var(--fill))] p-3 flex flex-wrap items-center gap-4 text-[12.5px]"><span>CTC <b className="font-semibold num">{inr(x.offer.ctc)}</b></span><span>Joining <b className="font-semibold">{fmtDY(x.offer.doj)}</b></span><Pill tone={x.offer.status === 'Accepted' ? 'good' : x.offer.status === 'Declined' ? 'bad' : 'warn'}>{x.offer.status}</Pill><span className="flex-1" /><Button kind="s !h-7" icon="file-down" onClick={() => offerLetter(x.id)}>Offer letter</Button></div></div> : null}
    </Modal>
  );
}

export function InterviewModal({ id }) {
  const x = getDB().cands.find(z => z.id === id);
  const onSubmit = d => {
    if (d.date < TODAY) { toast('Pick today or a later date'); return false; }
    update(db => { const c = db.cands.find(z => z.id === id); c.interviews.push({ date: d.date, time: d.time, by: d.by, mode: d.mode, fb: '', rating: 0 }); if (['Applied', 'Screening'].includes(c.stage)) c.stage = 'Interview'; audit(db, 'Recruitment', `Scheduled interview for ${c.name} with ${d.by} on ${fmtD(d.date)}`, id); });
    return `Interview set for ${fmtD(d.date)}, ${fmt12(d.time)}`;
  };
  return (
    <Modal title="Schedule interview" sub="The interviewer gets a calendar invite and the candidate an SMS." submit="Schedule" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="date" label="Date" type="date" req value={addDays(TODAY, 2)} />
        <Field name="time" label="Time" type="time" req value="11:00" />
        <Field name="by" label="Interviewer" type="select" options={empNames()} value={jobOf(x.job).mgr} />
        <Field name="mode" label="Mode" type="select" options={['In person', 'Video', 'Phone']} />
      </FieldGrid>
    </Modal>
  );
}

export function FeedbackModal({ id, i }) {
  const onSubmit = d => update(db => {
    const x = db.cands.find(z => z.id === id), iv = x.interviews[i]; iv.rating = +d.rating; iv.fb = d.fb; if (d.next === 'reject') x.stage = 'Rejected';
    audit(db, 'Recruitment', `Feedback for ${x.name}: ${RATING[iv.rating]}`, x.id);
    return d.next === 'reject' ? `${x.name} rejected` : d.next === 'next' ? 'Feedback saved; HR can now make an offer or set another round' : 'Feedback saved';
  });
  return (
    <Modal title="Interview feedback" submit="Save feedback" onSubmit={onSubmit}>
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
  const onSubmit = d => update(db => { const c = db.cands.find(z => z.id === id); c.offer = { ctc: +d.ctc, doj: d.doj, status: 'Sent' }; c.stage = 'Offer'; audit(db, 'Recruitment', `Offer sent to ${c.name}: ${inr(+d.ctc)}, joining ${fmtD(d.doj)}`, id); return `Offer sent to ${c.name}`; });
  return (
    <Modal title="Make an offer" sub="The offer letter is generated from these details." submit="Send offer" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="ctc" label="Annual CTC (₹)" type="number" req min={0} step={10000} value={x.ctc} />
        <Field name="doj" label="Joining date" type="date" req value={addDays(TODAY, 14)} />
      </FieldGrid>
    </Modal>
  );
}

// Manpower requisition: management approves before the opening goes live
export function ReqModal() {
  const me = getUser().name;
  const onSubmit = d => { update(db => { const id = nextJobId(db); db.jobs.push({ id, title: d.title, dep: d.dep, loc: d.loc, open: +d.open || 1, band: d.band, mgr: d.mgr, status: 'Pending approval', posted: TODAY, reqBy: me, kind: d.kind, just: d.just }); audit(db, 'Recruitment', `Raised requisition ${d.title} (${d.open})`, id); }); return 'Requisition sent for approval'; };
  return (
    <Modal title="Raise a manpower requisition" sub="Management approves it before the opening goes live." submit="Send for approval" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="title" label="Role" req span />
        <Field name="dep" label="Department" type="select" options={DEPTS} value={(empByName(me) || {}).dep || 'Sales'} />
        <Field name="loc" label="Location" type="select" options={LOCS} />
        <Field name="open" label="Openings" type="number" req min={1} value={1} />
        <Field name="kind" label="Type" type="select" options={['New position', 'Replacement']} />
        <Field name="band" label="Salary band" ph="e.g. ₹3–5 L" />
        <Field name="mgr" label="Hiring manager" type="select" options={empNames()} value={me} />
        <Field name="just" label="Why is this needed?" type="textarea" req span />
      </FieldGrid>
    </Modal>
  );
}
