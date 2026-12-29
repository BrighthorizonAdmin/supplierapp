import { Fragment, useState } from 'react';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import { useSearchParams } from 'react-router-dom';
import { useStore, getDB } from '../../store/store.js';
import { isHR } from '../../utils/hr.js';
import { ST_TONE, TODAY } from '../../data/constants.js';
import { dowOf, fmt12, fmtD } from '../../utils/format.js';
import { openModal, toast, useUiKey, touchScreen } from '../../utils/ui.js';
import { REC_STAGES, REC_TONE, jobOf, recJobs, nextIv, lk, ivIcon, reqAct, candMove, candAccept, candDecline, offerLetter } from '../../utils/recruit.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Tile from '../../components/common/Tile.jsx';
import Icon from '../../components/common/Icon.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import { RejNote, StatRow } from '../../components/common/misc.jsx';
import { CandidateModal, JobModal, ReqModal, InterviewModal, OfferModal, ReviseOfferModal } from '../../components/modals/RecruitModals.jsx';
import { navigate } from '../../utils/nav.js';
import { act, submit } from '../../utils/act.js';
import { recruitmentApi } from '../../api/services.js';
import RejectModal from '../../components/modals/RejectModal.jsx';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';
import { reload } from '../../store/sync.js';
import { inr } from '../../utils/format.js';

const view = id => navigate(`/hr-recruit/candidates/${id}`);

function CandCard({ c }) {
  const iv = nextIv(c);
  return (
    <button type="button" draggable={isHR()} onDragStart={ev => { ev.dataTransfer.setData('text/cand', c.id); ev.dataTransfer.effectAllowed = 'move'; }} data-cand={c.id}
      className={`w-full text-left panel !rounded-[10px] p-3 hover:ring-2 hover:ring-acc/40 ${isHR() ? 'cursor-grab active:cursor-grabbing' : ''}`} onClick={() => view(c.id)}>
      <div className="flex items-center gap-2"><Avatar name={c.name} className="w-7 h-7 text-[10px]" /><div className="min-w-0"><div className="text-[12.5px] font-semibold truncate">{c.name}</div><div className="text-[11px] text-muted truncate">{jobOf(c.job).title}</div></div></div>
      <div className="flex items-center justify-between gap-2 mt-2 text-[11px] text-muted"><span>{c.exp} yrs · {lk(c.ctc)}</span>{c.ready && c.stage === 'Interview' ? <span className="x-good font-medium">Ready for offer</span> : iv ? <span className={`${iv.date < TODAY ? 'x-bad' : 'x-warn'} font-medium`}>{iv.date < TODAY ? 'Feedback due' : fmtD(iv.date)}</span> : <span>{c.src}</span>}</div>
    </button>
  );
}

// Dragging a card to another column runs that column's step: screening moves straight away, Interview opens the
// schedule form, Offer opens the offer form, Hired records the accepted offer, Rejected asks for a reason.
const DROP = {
  Screening: { from: ['Applied', 'Rejected'], run: c => candMove(c.id, 'Screening') },
  Interview: { from: ['Screening', 'Interview'], run: c => openModal(<InterviewModal id={c.id} />) },
  Offer: { from: ['Interview'], run: c => openModal(<OfferModal id={c.id} />) },
  Hired: { from: ['Offer'], run: c => candAccept(c.id) },
  Rejected: { from: ['Applied', 'Screening', 'Interview', 'Offer'], run: c => candMove(c.id, 'Rejected') },
};
function dropOn(stage, ev) {
  ev.preventDefault();
  const c = getDB().cands.find(z => z.id === ev.dataTransfer.getData('text/cand'));
  if (!c || c.stage === stage && stage !== 'Interview') return;
  const d = DROP[stage];
  if (!d || !d.from.includes(c.stage)) return toast(stage === 'Applied' ? 'A candidate cannot go back to Applied' : `${c.name} is in ${c.stage}: they cannot move to ${stage} from there`);
  d.run(c);
}

export default function RecruitmentPage() {
  const { db, role, loading } = useStore();
  const jobs = recJobs();
  const [pick, setJob] = useUiKey('rec-job', 'All');
  const jf = jobs.some(j => j.id === pick) ? pick : 'All';
  const all = db.cands.filter(c => jobs.some(j => j.id === c.job));
  const cands = all.filter(c => jf === 'All' || c.job === jf);
  const ivs = all.flatMap(c => c.interviews.filter(i => !i.rating).map(i => ({ ...i, c }))).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const rej = cands.filter(c => c.stage === 'Rejected');
  const open = jobs.filter(j => j.status === 'Open');
  // 5.x layer: manpower requisitions
  // requisitions this person may see (the server sends a manager only theirs), waiting ones first
  const moreOpen = db.jobs.filter(j => j.openChange); // HR-094: increases in openings waiting for Admin
  const rq = db.jobs.filter(j => j.reqBy).sort((a, b) => (a.status !== 'Pending approval') - (b.status !== 'Pending approval') || String(b.posted).localeCompare(String(a.posted)));
  const st = db.recStats || {};
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') === 'candidates' || (isHR() && ['offers', 'posts'].includes(sp.get('tab'))) ? sp.get('tab') : 'pipeline';
  const [over, setOver] = useState('');
  const dz = s => isHR() ? { onDragOver: ev => { ev.preventDefault(); if (over !== s) setOver(s); }, onDragLeave: () => setOver(''), onDrop: ev => { setOver(''); dropOn(s, ev); } } : {};
  const offers = db.cands.filter(c => c.offer);

  return (
    <>
      <PageHead title="Recruitment" sub={isHR() ? 'Job openings, candidates, interviews and offers. Hired candidates are then added under Employees.' : 'Openings where you are the hiring manager. Add interview feedback from the candidate card.'}>
        {isHR() ? <Button icon="briefcase" onClick={() => openModal(<ReqModal />)}>New opening (requisition)</Button> : null}
        {isHR() ? <Button kind="p" icon="user-plus" onClick={() => openModal(<CandidateModal />)}>Add candidate</Button> : null}
      </PageHead>
      <StatRow items={[
        ['Open positions', st.openPositions ?? open.reduce((a, j) => a + j.open, 0), `${st.openings ?? open.length} openings`],
        ['Candidates in process', st.inProcess ?? 0, `${st.newCandidates ?? 0} new`],
        ['Interviews scheduled', st.interviewsScheduled ?? 0, `${st.awaitingFeedback ?? 0} awaiting feedback`, st.awaitingFeedback ? 'warn' : ''],
        isHR() ? ['Offers out', st.offersOut ?? 0, `${st.hiredThisMonth ?? 0} hired this month`] : ['Hired this month', st.hiredThisMonth ?? 0, 'For your openings']
      ]} />
      <nav className="tabs-x flex gap-1 mb-3 border-b border-line" aria-label="Recruitment views">
        {[['pipeline', 'Pipeline'], ['candidates', 'Candidates', all.length], ...(isHR() ? [['offers', 'Offers', offers.filter(c => c.offer.status === 'Sent').length], ['posts', 'Job posts', open.length]] : [])].map(([k, label, n]) => (
          <button key={k} type="button" onClick={() => setSp(k === 'pipeline' ? {} : { tab: k }, { replace: true })} className={`px-3 py-2 text-[13px] font-medium whitespace-nowrap border-b-2 -mb-px ${tab === k ? 'border-acc text-ink' : 'border-transparent text-muted hover:text-ink'}`}>{label}{n !== undefined ? <span className="text-[11px] text-muted"> {n}</span> : null}</button>
        ))}
      </nav>
      {tab === 'candidates' ? <CandidatesTab list={all} jobs={jobs} /> : tab === 'offers' ? <OffersTab offers={offers} ready={all.filter(c => c.stage === 'Interview')} /> : tab === 'posts' ? <JobPostsTab jobs={jobs} /> : <>
      <Card title="Candidate pipeline" sub={isHR() ? (touchScreen() ? 'Tap a card to open the candidate and move them with its buttons' : 'Drag a card to another column to move the candidate') : undefined} flush>
        <div className="px-4 pb-3"><Seg uiKey="rec-job" options={[['All openings', 'All'], ...jobs.map(j => [j.title.split(' ·')[0].split(' (')[0], j.id])]} value={jf} onChange={setJob} /></div>
        <div className="px-4 pb-4">
          <div className="flex gap-3 overflow-x-auto scroll-thin pb-2">
            {REC_STAGES.map(s => { const cs = cands.filter(c => c.stage === s); return (
              <div key={s} className="w-[230px] shrink-0">
                <div className="flex items-center justify-between px-1 mb-2"><span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full bg-${REC_TONE[s]}`} /><span className="font-display font-semibold text-[13px]">{s}</span></span><span className="text-[11.5px] text-muted">{cs.length}</span></div>
                <div {...dz(s)} data-stage={s} className={`flex flex-col gap-2 p-2 rounded-[12px] min-h-[150px] ${over === s ? 'bg-acc/10 ring-2 ring-acc/40' : 'bg-ink/[.035]'}`}>{cs.length ? cs.map(c => <CandCard key={c.id} c={c} />) : <div className="text-[11.5px] text-muted text-center py-6">None</div>}</div>
              </div>); })}
          </div>
          {isHR() ? <div {...dz('Rejected')} data-stage="Rejected" className={`mt-2 rounded-[10px] border border-dashed p-2 text-center text-[11.5px] ${over === 'Rejected' ? 'border-[rgb(var(--bad-ink))] x-bad' : 'border-line text-muted'}`}><Icon name="x" className="w-3.5 h-3.5 inline -mt-0.5" /> Drop here to reject</div> : null}
          {rej.length ? <div className="mt-2 text-[12px] text-muted flex flex-wrap items-center gap-1.5">Rejected: {rej.map((c, i) => <Fragment key={c.id}>{i ? ', ' : ''}<button type="button" className="underline hover:text-ink" onClick={() => view(c.id)}>{c.name}</button></Fragment>)}</div> : null}
        </div>
      </Card>
      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-3 mt-3 items-start">
        <Card title="Openings" flush>
          {jobs.length ? <Table cols={['Role', { t: 'Openings' }, { t: 'In process' }, { t: 'By stage' }, 'Hiring manager', 'Posted', 'Status', '']}>
            {jobs.map(j => { const n = j.inProcess ?? db.cands.filter(c => c.job === j.id && !['Hired', 'Rejected'].includes(c.stage)).length; return (
              <tr key={j.id} data-opening={j.id}>
                <Td><div className="font-semibold">{j.title}</div><div className="text-[11.5px] text-muted">{j.dep} · {j.loc} · {j.band}</div></Td>
                <Td className="num text-center">{j.open}</Td><Td className="num text-center">{n}</Td>
                {/* HR-101: candidates per stage for this opening (server counts) */}
                <Td className="whitespace-nowrap">{j.stages ? <span className="inline-flex gap-1" data-opening-stages>{[...REC_STAGES, 'Rejected'].map(s => <span key={s} title={`${s}: ${j.stages[s] || 0}`} className={`num text-[11px] px-1.5 py-0.5 rounded-[6px] ${j.stages[s] ? `t-${REC_TONE[s] || 'neu'}` : 'text-muted'}`}>{`${s.slice(0, 3)} ${j.stages[s] || 0}`}</span>)}</span> : ''}</Td>
                <Td><PersonCell name={j.mgr} /></Td><Td className="num text-muted whitespace-nowrap">{fmtD(j.posted)}</Td>
                <Td><Pill tone={j.status === 'Open' ? 'good' : j.status === 'On hold' ? 'warn' : 'neu'}>{j.status}</Pill></Td>
                <Td>{isHR() ? <IconButton icon="pencil" label={'Edit ' + j.title} onClick={() => openModal(<JobModal id={j.id} />)} /> : null}</Td>
              </tr>); })}
          </Table> : <EmptyRow>{!db.recLoaded && loading ? 'Loading openings…' : isHR() ? 'No openings yet.' : 'No openings where you are the hiring manager.'}</EmptyRow>}
        </Card>
        <Card title="Interviews" sub="Scheduled and waiting for feedback">
          {ivs.length ? <ul className="divide-y divide-line -my-1">{ivs.map((i, k) => (
            <li key={k} className="flex items-center gap-3 py-2 cursor-pointer" onClick={() => view(i.c.id)}>
              <Tile icon={ivIcon(i.mode)} color={i.date < TODAY ? 'red' : 'indigo'} size="w-8 h-8" iconClass="w-4 h-4" />
              <div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold truncate">{i.c.name}</div><div className="text-[11.5px] text-muted truncate">{i.by} · {i.mode}</div></div>
              <div className={`text-right text-[11.5px] num ${i.date < TODAY ? 'x-bad font-semibold' : ''}`}>{i.date < TODAY ? 'Feedback due' : <>{dowOf(i.date)} {fmtD(i.date)}<br />{fmt12(i.time)}</>}</div>
            </li>))}</ul> : <div className="text-[12.5px] text-muted">No interviews scheduled.</div>}
        </Card>
      </div>
      <div className="mt-3">
        <Card title="Manpower requisitions" flush sub="A new opening needs Admin approval before candidates can be added" action={<Button icon="plus" onClick={() => openModal(<ReqModal />)}>Raise requisition</Button>}>
          {rq.length ? <Table cols={['Role', { t: 'Openings' }, 'Type', 'Raised by', 'Justification', 'Status', '']}>
            {rq.map(j => <tr key={j.id}>
              <Td><div className="font-semibold">{j.title}</div><div className="text-[11.5px] text-muted">{j.dep} · {j.loc} · {j.band || ''}</div></Td>
              <Td className="num text-center">{j.open}</Td><Td>{j.kind || 'New position'}{j.replaces ? <div className="text-[11px] text-muted" data-replaces>for {j.replaces.name} ({j.replaces.employeeId})</div> : null}</Td><Td><PersonCell name={j.reqBy} /></Td>
              <Td><span className="text-muted">{j.just || ''}</span></Td>
              <Td><Pill tone={ST_TONE[j.status] || 'neu'}>{j.status}</Pill>{j.selfApproved ? <div className="text-[11px] x-warn" data-self-approved>Self-approved by {j.decidedBy}</div> : null}<RejNote reason={j.rejReason} /></Td>
              <Td>{j.status === 'Pending approval' && role === 'admin' ? <div className="flex gap-1.5"><Button kind="s !h-7" icon="check" onClick={() => reqAct(j.id, 'approve')}>Approve</Button><IconButton icon="x" label="Reject" onClick={() => reqAct(j.id, 'reject')} /></div> : j.status === 'Pending approval' ? <span className="text-[11px] text-muted">Waiting for Admin</span> : null}</Td>
            </tr>)}
          </Table> : <EmptyRow>No requisitions.</EmptyRow>}
          {moreOpen.length ? <div className="border-t border-line px-4 py-3" data-openings-changes><div className="text-[12.5px] font-semibold mb-1.5">More openings waiting for Admin</div>{moreOpen.map(j => <div key={j.id} className="flex flex-wrap items-center gap-2 py-1 text-[12.5px]" data-openings-change={j.id}><span className="flex-1"><b>{j.title}</b>: {j.openChange.from} → {j.openChange.to} openings · {j.openChange.reason} <span className="text-muted">({j.openChange.by})</span></span>
            {role === 'admin' ? <><Button kind="s !h-7" icon="check" onClick={() => act(() => recruitmentApi.decideOpenings(j.id, 'approve'), { reload: ['recruitment'] })}>Approve</Button><IconButton icon="x" label={`Reject more openings for ${j.title}`} onClick={() => openModal(<RejectModal title={`Keep ${j.title} at ${j.openChange.from} openings`} submit="Reject increase" onReject={note => recruitmentApi.decideOpenings(j.id, 'reject', note).then(async r => { await reload('recruitment'); return r.message; })} />)} /></> : <span className="text-[11px] text-muted">Waiting for Admin</span>}</div>)}</div> : null}
        </Card>
      </div>
      </>}
    </>
  );
}

// Offers: every offer made, its status and letter; candidates past interviews who are ready for one
function OffersTab({ offers, ready }) {
  const TONE = { Sent: 'warn', Accepted: 'good', Declined: 'bad' };
  const list = offers.slice().sort((a, b) => (a.offer.status !== 'Sent') - (b.offer.status !== 'Sent') || String(b.offer.doj).localeCompare(String(a.offer.doj)));
  const sum = s => offers.filter(c => c.offer.status === s).length;
  return (
    <>
      <StatRow items={[['Waiting for an answer', sum('Sent')], ['Accepted', sum('Accepted')], ['Declined', sum('Declined')], ['Ready for an offer', ready.filter(c => c.ready).length, `${ready.length} in the interview stage`]]} />
      <Card title="Offers" flush>
        {list.length ? <Table cols={['Candidate', 'Role', { t: 'Annual CTC', r: 1 }, 'Joining', 'Status', '']}>{list.map(c => { const j = jobOf(c.job); return (
          <tr key={c.id} className="hover:bg-ink/[.02] cursor-pointer" onClick={() => view(c.id)}>
            <Td><PersonCell name={c.name} /></Td><Td><div>{j.title}</div><div className="text-[11.5px] text-muted">{j.dep} · {j.loc}</div></Td>
            <Td className="num text-right">{inr(c.offer.ctc)}{c.offer.revisions && c.offer.revisions.length ? <div className="text-[11px] text-muted" title={c.offer.revisions.map(v => `${inr(v.ctc)}, ${v.joiningDate}: ${v.reason}`).join('\n')}>{`revised ${c.offer.revisions.length}×`}</div> : null}</Td><Td className={`num whitespace-nowrap ${c.offer.status === 'Sent' && c.offer.doj < TODAY ? 'x-bad' : ''}`}>{fmtD(c.offer.doj)}{c.offer.status === 'Sent' && c.offer.doj < TODAY ? <div className="text-[11px]">date passed: revise</div> : null}</Td>
            <Td><Pill tone={TONE[c.offer.status] || 'neu'}>{c.offer.status}</Pill></Td>
            <Td className="text-right whitespace-nowrap" onClick={ev => ev.stopPropagation()}><span className="inline-flex gap-1.5">
              <Button kind="s !h-7" icon="file-text" onClick={() => offerLetter(c.id)}>Letter</Button>
              {c.offer.status === 'Sent' && c.stage === 'Offer' ? <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<ReviseOfferModal id={c.id} />)}>Revise</Button> : null}
              {c.offer.status === 'Sent' && c.stage === 'Offer' ? <Button kind="s !h-7" icon="link" onClick={() => act(() => recruitmentApi.offerLink(c.id)).then(r => { if (r && r.token) { const url = `${location.origin}${location.pathname}#/offer/${r.token}`; navigator.clipboard.writeText(url).then(() => toast(`Accept link copied. Valid until ${fmtD(r.expires)}; earlier links stop working.`)).catch(() => window.prompt('Copy the accept link', url)); } })}>Accept link</Button> : null}
              {c.onboardingId ? <Button kind="s !h-7" icon="user-plus" onClick={() => navigate('/hr-onboard')}>{c.onboardingId}</Button> : null}
              {c.offer.status === 'Sent' && c.stage === 'Offer' ? <><Button kind="s !h-7" icon="x" onClick={() => candDecline(c.id)}>Declined</Button><Button kind="p !h-7" icon="check" onClick={() => candAccept(c.id)}>Accepted</Button></> : null}
            </span></Td>
          </tr>); })}</Table> : <EmptyRow>No offers made yet.</EmptyRow>}
      </Card>
      <div className="mt-3"><Card title="Ready for an offer" sub="Candidates in the interview stage; those an interviewer cleared ('move forward') first" flush>
        {ready.length ? <Table cols={['Candidate', 'Role', 'Interviews', { t: 'Expected CTC', r: 1 }, '']}>{ready.slice().sort((a, b) => b.ready - a.ready).map(c => (
          <tr key={c.id} data-ready-row={c.id}><Td><PersonCell name={c.name} />{c.ready ? <div className="mt-0.5"><Pill tone="good">{`Ready for offer${c.readyBy ? ' · ' + c.readyBy : ''}`}</Pill></div> : null}</Td><Td>{jobOf(c.job).title}</Td>
            <Td>{c.interviews.filter(i => i.rating).length} of {c.interviews.filter(i => i.status !== 'Cancelled').length} with feedback</Td><Td className="num text-right">{c.ctc ? inr(c.ctc) : '—'}</Td>
            <Td className="text-right"><Button kind="p !h-7" icon="file-pen-line" onClick={() => openModal(<OfferModal id={c.id} />)}>Make offer</Button></Td></tr>
        ))}</Table> : <EmptyRow>Nobody in the interview stage.</EmptyRow>}
      </Card></div>
    </>
  );
}

// Job posts: the text to share for each opening, and opening or closing the post
const CHANNELS = ['Careers page', 'LinkedIn', 'Naukri', 'Indeed', 'Referral', 'Campus'];
// the company's public careers page (the website); VITE_CAREERS_URL can point elsewhere, e.g. for a test site
const CAREERS_URL = import.meta.env.VITE_CAREERS_URL || 'https://buvvas.com/career';
const postText = j => [`We're hiring: ${j.title}`, `${j.dep} · ${j.loc}`, `${j.open} opening${j.open === 1 ? '' : 's'}`, ...(j.desc ? ['', j.desc] : []), '', j.onCareers ? `Apply online: ${CAREERS_URL}` : 'Interested? Send your resume to our HR team with the role in the subject line.'].join('\n');
function JobPostsTab({ jobs }) {
  const copy = j => navigator.clipboard.writeText(postText(j)).then(() => toast('Job post copied')).catch(() => toast('Could not copy: select the text and copy it'));
  const setStatus = (j, status) => act(() => recruitmentApi.updateJob(j.id, { status }), { reload: ['recruitment'] });
  const setPost = (j, body) => act(() => recruitmentApi.updatePost(j.id, body), { reload: ['recruitment'] });
  // HR-096: the careers page is published here; other channels are recorded with their date and link
  const toggleCareers = j => setPost(j, { published: !(j.post.channels || []).includes('Careers page') });
  const head = <div className="flex flex-wrap items-center gap-2 mb-3 rounded-[10px] t-info p-3 text-[12.5px]"><Icon name="globe" className="w-4 h-4" /><span className="flex-1">Open roles show on the public careers page, where people can apply without signing in.</span>
    <Button kind="s !h-7" icon="copy" onClick={() => navigator.clipboard.writeText(CAREERS_URL).then(() => toast('Careers page link copied'))}>Copy link</Button><a className="btn btn-s !h-7" href={CAREERS_URL} target="_blank" rel="noopener"><Icon name="external-link" />Open careers page</a></div>;
  return jobs.length ? <>{head}<div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">{jobs.map(j => (
    <Card key={j.id} title={j.title} sub={`${j.dep} · ${j.loc}`} action={<Pill tone={j.status === 'Open' ? 'good' : j.status === 'On hold' ? 'warn' : 'neu'}>{j.status}</Pill>}>
      <pre className="whitespace-pre-wrap font-body text-[12.5px] rounded-[10px] bg-[rgb(var(--fill))] p-3" data-post={j.id}>{postText(j)}</pre>
      <div className="text-[11.5px] text-muted mt-2">Posted {fmtD(j.posted)} · hiring manager {j.mgr} · {j.onCareers ? <span className="x-good font-semibold">on the careers page</span> : 'not on the careers page'}</div>
      <label className="inline-flex items-center gap-1.5 text-[12px] mt-2"><input type="checkbox" checked={(j.post.channels || []).includes('Careers page')} onChange={() => toggleCareers(j)} data-channel="Careers page" />Published on the careers page{j.desc ? null : <span className="text-muted">(add a description first)</span>}</label>
      <ul className="mt-2 text-[11.5px] flex flex-col gap-1" data-channel-log={j.id}>{(j.post.channelLog || []).map((x, i) => <li key={i} className="flex flex-wrap items-center gap-1.5"><b>{x.channel}</b><span className="text-muted">posted {fmtD(x.postedOn)} by {x.by}</span>{/^https:/.test(x.link) ? <a className="text-acc underline" href={x.link} target="_blank" rel="noopener noreferrer">link</a> : <span className="text-muted">{x.link}</span>}{x.removedOn ? <Pill tone="neu">taken down {fmtD(x.removedOn)}</Pill> : <><Pill tone={j.status === 'Open' ? 'good' : 'warn'}>{j.status === 'Open' ? 'live' : 'still live'}</Pill><button type="button" className="text-acc underline" onClick={() => openModal(<ChannelDownModal j={j} channel={x.channel} posted={x.postedOn} />)}>Taken down</button></>}</li>)}</ul>
      {['Open', 'On hold'].includes(j.status) ? <button type="button" className="text-[11.5px] text-acc underline mt-1" onClick={() => openModal(<ChannelPostModal j={j} />)}>Record posting (LinkedIn, Naukri, …)</button> : null}
      <div className="flex flex-wrap gap-1.5 mt-3">
        <Button kind="s !h-7" icon="copy" onClick={() => copy(j)}>Copy post</Button>
        <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<JobModal id={j.id} />)}>Edit</Button>
        {j.status === 'Open' ? <Button kind="s !h-7" icon="pause" onClick={() => setStatus(j, 'On hold')}>Put on hold</Button> : null}
        {j.status === 'On hold' ? <Button kind="s !h-7" icon="play" onClick={() => setStatus(j, 'Open')}>Reopen</Button> : null}
        {['Open', 'On hold'].includes(j.status) ? <Button kind="s !h-7" icon="circle-x" onClick={() => setStatus(j, 'Closed')}>Close</Button> : null}
      </div>
    </Card>
  ))}</div></> : <Card><EmptyRow>No openings yet. Add one with “New opening”.</EmptyRow></Card>;
}

// HR-096: a posting on another channel, recorded by HR (no automatic posting)
function ChannelPostModal({ j }) {
  const live = new Set((j.post.channelLog || []).filter(x => !x.removedOn).map(x => x.channel)), opts = CHANNELS.filter(c => c !== 'Careers page' && !live.has(c));
  const onSubmit = d => submit(() => recruitmentApi.recordChannel(j.id, { channel: d.channel, postedOn: d.postedOn, link: d.link }), { reload: ['recruitment'] });
  return (
    <Modal title={`Record a posting · ${j.title}`} sub="Where the job was posted, when, and the link to the post (or its reference)." submit="Record posting" onSubmit={onSubmit}>
      <FieldGrid><Field name="channel" label="Channel" type="select" options={opts} /><Field name="postedOn" label="Posted on" type="date" req value={TODAY} /><Field name="link" label="Link to the post (https://…) or reference" req span /></FieldGrid>
    </Modal>
  );
}
function ChannelDownModal({ j, channel, posted }) {
  const onSubmit = d => submit(() => recruitmentApi.removeChannel(j.id, channel, { removedOn: d.removedOn, note: d.note }), { reload: ['recruitment'] });
  return (
    <Modal title={`Taken down from ${channel} · ${j.title}`} sub={`Posted on ${fmtD(posted)}.`} submit="Record" onSubmit={onSubmit}>
      <FieldGrid><Field name="removedOn" label="Taken down on" type="date" req value={TODAY} /><Field name="note" label="Note (optional)" span /></FieldGrid>
    </Modal>
  );
}

// Candidates: everyone who applied, searchable, by opening and stage
function CandidatesTab({ list, jobs }) {
  const [q, setQ] = useState(''), [stage, setStage] = useState(''), [job, setJob] = useState('');
  const rows = list.filter(c => (!stage || c.stage === stage) && (!job || c.job === job) && matches(q, [c.name, c.phone, c.email, c.src, jobOf(c.job).title].join(' ')))
    .sort((a, b) => String(b.applied).localeCompare(String(a.applied)));
  return (
    <Card flush>
      <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line">
        <SearchBox placeholder="Search by name, phone, email or source" id="candSearch" value={q} onChange={setQ} />
        <select aria-label="Filter by stage" className="field !h-8 !w-auto text-[12.5px]" value={stage} onChange={ev => setStage(ev.target.value)}><option value="">All stages</option>{[...REC_STAGES, 'Rejected'].map(s => <option key={s}>{s}</option>)}</select>
        <select aria-label="Filter by opening" className="field !h-8 !w-auto text-[12.5px]" value={job} onChange={ev => setJob(ev.target.value)}><option value="">All openings</option>{jobs.map(j => <option key={j.id} value={j.id}>{j.title}</option>)}</select>
        <span className="flex-1" />
        {isHR() ? <Button kind="p" icon="user-plus" onClick={() => openModal(<CandidateModal />)}>Add candidate</Button> : null}
      </div>
      {rows.length ? <Table cols={['Candidate', 'Opening', 'Source', { t: 'Experience', r: 1 }, { t: 'Expected CTC', r: 1 }, 'Applied', 'Stage']}>{rows.map(c => (
        <tr key={c.id} className="hover:bg-ink/[.02] cursor-pointer" data-cand-row={c.id} onClick={() => view(c.id)}>
          <Td><PersonCell name={c.name} /><div className="text-[11px] text-muted">{c.phone}{c.email ? ' · ' + c.email : ''}</div></Td>
          <Td>{jobOf(c.job).title}</Td><Td>{c.src}</Td><Td className="num text-right">{c.exp} yrs</Td><Td className="num text-right">{c.ctc ? lk(c.ctc) : '—'}</Td>
          <Td className="num whitespace-nowrap text-muted">{fmtD(c.applied)}</Td><Td><Pill tone={REC_TONE[c.stage]}>{c.stage}</Pill></Td>
        </tr>
      ))}</Table> : <EmptyRow>{list.length ? 'No candidates match.' : 'No candidates yet.'}</EmptyRow>}
    </Card>
  );
}
