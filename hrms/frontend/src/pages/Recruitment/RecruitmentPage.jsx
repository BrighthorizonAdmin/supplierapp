import { Fragment } from 'react';
import { useStore } from '../../store/store.js';
import { isHR } from '../../utils/hr.js';
import { ST_TONE, TODAY } from '../../data/constants.js';
import { dowOf, fmt12, fmtD } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import { REC_STAGES, REC_TONE, jobOf, recJobs, nextIv, lk, ivIcon, reqAct } from '../../utils/recruit.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Tile from '../../components/common/Tile.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import { RejNote, StatRow } from '../../components/common/misc.jsx';
import { CandViewModal, CandidateModal, JobModal, ReqModal } from '../../components/modals/RecruitModals.jsx';

const view = id => openModal(<CandViewModal id={id} />);

function CandCard({ c }) {
  const iv = nextIv(c);
  return (
    <button type="button" className="w-full text-left panel !rounded-[10px] p-3 hover:ring-2 hover:ring-acc/40" onClick={() => view(c.id)}>
      <div className="flex items-center gap-2"><Avatar name={c.name} className="w-7 h-7 text-[10px]" /><div className="min-w-0"><div className="text-[12.5px] font-semibold truncate">{c.name}</div><div className="text-[11px] text-muted truncate">{jobOf(c.job).title}</div></div></div>
      <div className="flex items-center justify-between gap-2 mt-2 text-[11px] text-muted"><span>{c.exp} yrs · {lk(c.ctc)}</span>{iv ? <span className={`${iv.date < TODAY ? 'x-bad' : 'x-warn'} font-medium`}>{iv.date < TODAY ? 'Feedback due' : fmtD(iv.date)}</span> : <span>{c.src}</span>}</div>
    </button>
  );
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
  const rq = db.jobs.filter(j => j.reqBy).sort((a, b) => (a.status !== 'Pending approval') - (b.status !== 'Pending approval') || String(b.posted).localeCompare(String(a.posted)));
  const st = db.recStats || {};

  return (
    <>
      <PageHead title="Recruitment" sub={isHR() ? 'Job openings, candidates, interviews and offers. Hired candidates are then added under Employees.' : 'Openings where you are the hiring manager. Add interview feedback from the candidate card.'}>
        {isHR() ? <Button icon="briefcase" onClick={() => openModal(<JobModal />)}>New opening</Button> : null}
        {isHR() ? <Button kind="p" icon="user-plus" onClick={() => openModal(<CandidateModal />)}>Add candidate</Button> : null}
      </PageHead>
      <StatRow items={[
        ['Open positions', st.openPositions ?? open.reduce((a, j) => a + j.open, 0), `${st.openings ?? open.length} openings`],
        ['Candidates in process', st.inProcess ?? 0, `${st.newCandidates ?? 0} new`],
        ['Interviews scheduled', st.interviewsScheduled ?? 0, `${st.awaitingFeedback ?? 0} awaiting feedback`, st.awaitingFeedback ? 'warn' : ''],
        isHR() ? ['Offers out', st.offersOut ?? 0, `${st.hiredThisMonth ?? 0} hired this month`] : ['Hired this month', st.hiredThisMonth ?? 0, 'For your openings']
      ]} />
      <Card title="Candidate pipeline" flush>
        <div className="px-4 pb-3"><Seg uiKey="rec-job" options={[['All openings', 'All'], ...jobs.map(j => [j.title.split(' ·')[0].split(' (')[0], j.id])]} value={jf} onChange={setJob} /></div>
        <div className="px-4 pb-4">
          <div className="flex gap-3 overflow-x-auto scroll-thin pb-2">
            {REC_STAGES.map(s => { const cs = cands.filter(c => c.stage === s); return (
              <div key={s} className="w-[230px] shrink-0">
                <div className="flex items-center justify-between px-1 mb-2"><span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full bg-${REC_TONE[s]}`} /><span className="font-display font-semibold text-[13px]">{s}</span></span><span className="text-[11.5px] text-muted">{cs.length}</span></div>
                <div className="flex flex-col gap-2 p-2 rounded-[12px] bg-ink/[.035] min-h-[150px]">{cs.length ? cs.map(c => <CandCard key={c.id} c={c} />) : <div className="text-[11.5px] text-muted text-center py-6">None</div>}</div>
              </div>); })}
          </div>
          {rej.length ? <div className="mt-2 text-[12px] text-muted flex flex-wrap items-center gap-1.5">Rejected: {rej.map((c, i) => <Fragment key={c.id}>{i ? ', ' : ''}<button type="button" className="underline hover:text-ink" onClick={() => view(c.id)}>{c.name}</button></Fragment>)}</div> : null}
        </div>
      </Card>
      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-3 mt-3 items-start">
        <Card title="Openings" flush>
          {jobs.length ? <Table cols={['Role', { t: 'Openings' }, { t: 'In process' }, 'Hiring manager', 'Posted', 'Status', '']}>
            {jobs.map(j => { const n = j.inProcess ?? db.cands.filter(c => c.job === j.id && !['Hired', 'Rejected'].includes(c.stage)).length; return (
              <tr key={j.id}>
                <Td><div className="font-semibold">{j.title}</div><div className="text-[11.5px] text-muted">{j.dep} · {j.loc} · {j.band}</div></Td>
                <Td className="num text-center">{j.open}</Td><Td className="num text-center">{n}</Td>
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
              <Td className="num text-center">{j.open}</Td><Td>{j.kind || 'New position'}</Td><Td><PersonCell name={j.reqBy} /></Td>
              <Td><span className="text-muted">{j.just || ''}</span></Td>
              <Td><Pill tone={ST_TONE[j.status] || 'neu'}>{j.status}</Pill><RejNote reason={j.rejReason} /></Td>
              <Td>{j.status === 'Pending approval' && role === 'admin' ? <div className="flex gap-1.5"><Button kind="s !h-7" icon="check" onClick={() => reqAct(j.id, 'approve')}>Approve</Button><IconButton icon="x" label="Reject" onClick={() => reqAct(j.id, 'reject')} /></div> : j.status === 'Pending approval' ? <span className="text-[11px] text-muted">Waiting for Admin</span> : null}</Td>
            </tr>)}
          </Table> : <EmptyRow>No requisitions.</EmptyRow>}
        </Card>
      </div>
    </>
  );
}
