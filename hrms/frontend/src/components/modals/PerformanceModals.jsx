import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { SecLabel, Stars, RATING, ratingOpts } from '../common/misc.jsx';
import { getDB, getUser } from '../../store/store.js';
import { canApproveFor } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { addDays, fmtD } from '../../utils/format.js';
import { setUiKey } from '../../utils/ui.js';
import { managerApi, performanceApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';

// Performance popups (HR-037 goals, HR-038 reviews, HR-039 plans and development). Every one saves through the server.
const mineOrTeam = () => getDB().emp.filter(e => e.st !== 'Exited' && (e.name === getUser().name || canApproveFor(e.name))).map(e => e.name);
const empIdOf = n => (getDB().emp.find(e => e.name === n) || {}).id;
const rev = id => getDB().reviews.find(x => x.id === id);
export const quarterOf = iso => `Q${Math.floor((+iso.slice(5, 7) - 1) / 3) + 1} ${iso.slice(0, 4)}`;
/** This quarter and the next three, e.g. Q4 2026 … Q3 2027 */
export const quarterOpts = () => {
  const out = []; let y = +TODAY.slice(0, 4), q = Math.floor((+TODAY.slice(5, 7) - 1) / 3) + 1;
  for (let i = 0; i < 4; i++) { out.push(`Q${q} ${y}`); q++; if (q > 4) { q = 1; y++; } }
  return out;
};
const quarterEnd = qs => { const [q, y] = qs.slice(1).split(' '); return `${y}-${['03-31', '06-30', '09-30', '12-31'][+q - 1]}`; };

// Goal for yourself (POST /api/performance/goals) or for a team member (POST /api/manager/performance/goals)
export function GoalModal({ name, quarter }) {
  const onSubmit = d => {
    const body = { title: d.title, kpi: d.kpi, target: d.target, weight: +d.weight || 0, quarter: d.quarter, due: d.due || quarterEnd(d.quarter) };
    const call = d.name === getUser().name ? () => performanceApi.addGoal(body) : () => managerApi.createGoal({ employeeId: empIdOf(d.name), ...body });
    return submit(call, { reload: ['performance'] }).then(m => { setUiKey('perf-tab', 'Goals'); return m || 'Goal added'; });
  };
  const q = quarter || quarterOpts()[0];
  return (
    <Modal title="Add goal" sub="One person's goal weights for a quarter can total at most 100%." submit="Add goal" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" span options={mineOrTeam()} value={name || getUser().name} />
        <Field name="title" label="Goal" req span ph="e.g. Close ₹10 L of new business this quarter" />
        <Field name="kpi" label="KPI" req ph="e.g. Won value" />
        <Field name="target" label="Target" req ph="e.g. ₹10,00,000" />
        <Field name="quarter" label="Quarter" type="select" options={quarterOpts()} value={q} />
        <Field name="weight" label="Weight (%)" type="number" req min={0} max={100} step={5} value={25} />
        <Field name="due" label="Due" type="date" value={quarterEnd(q)} />
      </FieldGrid>
    </Modal>
  );
}

// Edit a goal: own goal (PATCH /api/performance/goals/:id) or a team member's (PATCH /api/manager/performance/goals/:id)
export function GoalEditModal({ id }) {
  const g = getDB().goals.find(x => x.id === id);
  const own = g.name === getUser().name;
  const onSubmit = d => {
    const body = { title: d.title, kpi: d.kpi, target: d.target, weight: +d.weight || 0, quarter: d.quarter, due: d.due, progress: +d.prog };
    return submit(() => (own ? performanceApi.updateGoal(id, body) : managerApi.updateGoal(id, body)), { reload: ['performance'] });
  };
  const qs = quarterOpts().includes(g.quarter) ? quarterOpts() : [g.quarter, ...quarterOpts()];
  return (
    <Modal title="Edit goal" sub={`${g.name} · ${g.quarter}`} submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="title" label="Goal" req span value={g.title} />
        <Field name="kpi" label="KPI" value={g.kpi} />
        <Field name="target" label="Target" value={g.target} />
        <Field name="quarter" label="Quarter" type="select" options={qs} value={g.quarter} />
        <Field name="weight" label="Weight (%)" type="number" req min={0} max={100} step={5} value={g.weight} />
        <Field name="prog" label="Progress (%)" type="number" req min={0} max={100} step={5} value={g.prog} />
        <Field name="due" label="Due" type="date" value={g.due} />
      </FieldGrid>
      {g.history && g.history.length ? <div className="mt-3"><SecLabel>History</SecLabel><ul className="text-[11.5px] text-muted flex flex-col gap-0.5">{g.history.slice().reverse().map((h, i) => <li key={i}>{`${fmtD(String(h.at).slice(0, 10))} · ${h.by}: ${h.action}`}</li>)}</ul></div> : null}
    </Modal>
  );
}

// PUT /api/performance/self-review
export function SelfReviewModal({ id }) {
  const r = rev(id);
  const onSubmit = d => submit(() => performanceApi.selfReview(r.cycle, +d.rating, d.text), { reload: ['performance'], ok: 'Self-assessment sent to your manager' });
  return (
    <Modal title={`Self-assessment · ${r.cycle}`} sub={`${r.reviewer ? r.reviewer : 'HR'} reviews it next.`} submit="Submit" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="rating" label="How did the period go?" type="select" options={ratingOpts} value={3} />
        <Field name="text" label="Highlights, misses and support you need" type="textarea" req span />
      </FieldGrid>
    </Modal>
  );
}

// HR-038: PUT /api/performance/reviews/:id/reviewer (HR, Admin) – who reviews someone with no manager above them (the server checks
// the reviewer has an active manager, HR or Admin login and is not the person reviewed)
export function AssignReviewerModal({ id }) {
  const r = rev(id), people = getDB().emp.filter(e => e.st !== 'Exited' && e.isActive !== false && e.name !== r.name).map(e => e.name).sort();
  const onSubmit = d => submit(() => performanceApi.assignReviewer(r.id, empIdOf(d.who)), { reload: ['performance'], ok: `Reviewer set for ${r.name}` });
  return (
    <Modal title={`Reviewer for ${r.name} · ${r.cycle}`} sub="Nobody above them can review them, so HR reviews unless you choose someone." submit="Save reviewer" onSubmit={onSubmit}>
      <Field name="who" label="Reviewer" type="select" options={people} req />
    </Modal>
  );
}

// PUT /api/manager/performance/reviews (the reviewer, or HR / Admin, never for themselves), after the self-assessment
export function MgrReviewModal({ id }) {
  const r = rev(id);
  const onSubmit = d => submit(() => managerApi.saveReview({ employeeId: r.empId || empIdOf(r.name), cycle: r.cycle, rating: +d.rating, feedback: d.text }), { reload: ['performance'], ok: `${r.name}’s review completed` });
  return (
    <Modal title={`Review ${r.name} · ${r.cycle}`} wide sub={r.selfT ? `Self rating: ${RATING[r.selfR] || '—'}. “${r.selfT}”` : 'No self-assessment submitted yet.'} submit="Complete review" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="rating" label="Your rating" type="select" options={ratingOpts} value={3} />
        <Field name="text" label="Comment for the employee" type="textarea" req span />
      </FieldGrid>
    </Modal>
  );
}

export function ReviewViewModal({ id }) {
  const r = rev(id);
  return (
    <Modal title={`${r.name} · ${r.cycle}`} sub={`${r.status}${r.reviewer ? ` · reviewer ${r.reviewer}` : ''}`}>
      <div className="flex flex-col gap-4">
        <div><SecLabel>Self-assessment</SecLabel><div className="mb-1"><Stars n={r.selfR} /></div><p className="text-[12.5px]">{r.selfT || <span className="text-muted">Not submitted yet</span>}</p></div>
        <div><SecLabel>Manager review{r.reviewedBy ? ` · ${r.reviewedBy}` : ''}</SecLabel><div className="mb-1"><Stars n={r.mgrR} /></div><p className="text-[12.5px]">{r.mgrT || <span className="text-muted">Not written yet</span>}</p></div>
        {r.history && r.history.length ? <div><SecLabel>History</SecLabel><ul className="text-[11.5px] text-muted flex flex-col gap-0.5" data-review-history="">{r.history.map((h, i) => <li key={i}>{`${fmtD(String(h.at).slice(0, 10))} · ${h.by}: ${h.action}`}</li>)}</ul></div> : null}
      </div>
    </Modal>
  );
}

export function CycleModal() {
  const onSubmit = d => submit(() => performanceApi.startCycle(d.name.trim()), { reload: ['performance'] }).then(m => { setUiKey('perf-tab', 'Reviews'); return m; });
  return (
    <Modal title="Start a review cycle" sub="Creates a review for every active employee outside Management, with their reporting manager as reviewer." submit="Start cycle" onSubmit={onSubmit}>
      <FieldGrid><Field name="name" label="Cycle name (Q1 2027, H1 2027 or 2027)" req span value={quarterOf(TODAY)} /></FieldGrid>
    </Modal>
  );
}

export function PipModal() {
  const onSubmit = d => submit(() => performanceApi.addPlan({ employeeId: empIdOf(d.name), reason: d.reason, actions: d.actions, start: d.start, end: d.end }), { reload: ['performance'] });
  const people = getDB().emp.filter(e => e.st !== 'Exited' && canApproveFor(e.name)).map(e => e.name);
  return (
    <Modal title="Start a performance improvement plan" sub="Visible only to the employee, their managers and HR." submit="Start plan" wide onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" span options={people} />
        <Field name="reason" label="What needs to improve" type="textarea" req span />
        <Field name="actions" label="Agreed actions and who does them (one per line)" type="textarea" req span />
        <Field name="start" label="Start" type="date" req value={TODAY} />
        <Field name="end" label="Review date" type="date" req value={addDays(TODAY, 60)} />
      </FieldGrid>
    </Modal>
  );
}

export function PipCheckinModal({ id }) {
  const onSubmit = d => submit(() => performanceApi.planCheckin(id, d.note), { reload: ['performance'] });
  return <Modal title="Add a check-in" submit="Save" onSubmit={onSubmit}><FieldGrid><Field name="note" label="Progress since the last check-in" type="textarea" req span /></FieldGrid></Modal>;
}

export function PipCloseModal({ id }) {
  const onSubmit = d => submit(() => performanceApi.planOutcome(id, d.out, d.note), { reload: ['performance'] });
  return (
    <Modal title="Record the outcome" sub="Extended moves the review date 30 days on; the other outcomes close the plan." submit="Save outcome" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="out" label="Outcome" type="select" span options={['Completed', 'Extended', 'Not met']} />
        <Field name="note" label="Summary" type="textarea" req span />
      </FieldGrid>
    </Modal>
  );
}

export function DevModal() {
  const onSubmit = d => submit(() => performanceApi.addDevelopment({ employeeId: empIdOf(d.name), kind: d.kind, action: d.action, due: d.due }), { reload: ['performance'] });
  return (
    <Modal title="Add a development action" submit="Add" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" span options={mineOrTeam()} value={getUser().name} />
        <Field name="kind" label="Type" type="select" options={['Training', 'Certification', 'Mentoring', 'Stretch assignment']} />
        <Field name="due" label="Due" type="date" req value={addDays(TODAY, 45)} />
        <Field name="action" label="Action" req span />
      </FieldGrid>
    </Modal>
  );
}
