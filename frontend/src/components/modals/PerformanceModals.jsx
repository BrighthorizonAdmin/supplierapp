import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { SecLabel, Stars, RATING, ratingOpts } from '../common/misc.jsx';
import { getDB, getUser } from '../../store/store.js';
import { canApproveFor } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { addDays } from '../../utils/format.js';
import { setUiKey, toast } from '../../utils/ui.js';
import { managerApi, performanceApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';

const mineOrTeam = () => getDB().emp.filter(e => e.st !== 'Exited' && (e.name === getUser().name || canApproveFor(e.name))).map(e => e.name);
// a review row; `r` may be passed directly for a cycle that has no record on the server yet
const rev = (id, r) => r || getDB().reviews.find(x => x.id === id);
const empIdOf = n => (getDB().emp.find(e => e.name === n) || {}).id;

export function GoalModal({ name }) {
  // POST /api/manager/performance/goals: managers set goals for their team, HR and Admin for anyone.
  // your own goal: POST /api/performance/goals
  const onSubmit = d => {
    if (d.name === getUser().name) return submit(() => performanceApi.addGoal({ title: d.title, kpi: d.kpi, target: d.target, weight: +d.weight || 0, due: d.due }), { reload: ['performance'] }).then(m => { setUiKey('perf-tab', 'Goals'); return m; });
    return submit(() => managerApi.createGoal({ employeeId: empIdOf(d.name), title: d.title, kpi: d.kpi, target: d.target, weight: +d.weight || 0, due: d.due }), { reload: ['performance'] })
      .then(msg => { setUiKey('perf-tab', 'Goals'); return msg || 'Goal added'; });
  };
  return (
    <Modal title="Add goal" sub="Weights for one person should add up to 100%." submit="Add goal" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" span options={mineOrTeam()} value={name || getUser().name} />
        <Field name="title" label="Goal" req span ph="e.g. Close ₹10 L of new business this quarter" />
        <Field name="kpi" label="KPI" req ph="e.g. Won value" />
        <Field name="target" label="Target" req ph="e.g. ₹10,00,000" />
        <Field name="weight" label="Weight (%)" type="number" req min={5} step={5} value={25} />
        <Field name="due" label="Due" type="date" req value={`${TODAY.slice(0, 4)}-12-31`} />
      </FieldGrid>
    </Modal>
  );
}

// PUT /api/performance/self-review
export function SelfReviewModal({ id, r: row }) {
  const r = rev(id, row);
  const onSubmit = d => submit(() => performanceApi.selfReview(r.cycle, +d.rating, d.text), { reload: ['performance'], ok: 'Self-assessment sent to your manager' });
  return (
    <Modal title={`Self-assessment · ${r.cycle}`} sub="Your manager sees this before writing their review." submit="Submit" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="rating" label="How did the quarter go?" type="select" options={ratingOpts} value={3} />
        <Field name="text" label="Highlights, misses and support you need" type="textarea" req span />
      </FieldGrid>
    </Modal>
  );
}

// PUT /api/manager/performance/reviews (the reporting manager, or HR / Admin, never for themselves)
export function MgrReviewModal({ id, r: row }) {
  const r = rev(id, row);
  const onSubmit = d => submit(() => managerApi.saveReview({ employeeId: r.empId || empIdOf(r.name), cycle: r.cycle, rating: +d.rating, feedback: d.text }), { reload: ['performance'], ok: `${r.name}’s review completed` });
  return (
    <Modal title={`Review ${r.name} · ${r.cycle}`} wide sub={r.selfT ? `Self rating: ${RATING[r.selfR] || '—'}. “${r.selfT}”` : 'No self-assessment submitted yet.'} submit="Complete review" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="rating" label="Your rating" type="select" options={ratingOpts} value={3} />
        <Field name="text" label="Feedback for the employee" type="textarea" req span />
      </FieldGrid>
    </Modal>
  );
}

export function ReviewViewModal({ id, r: row }) {
  const r = rev(id, row);
  return (
    <Modal title={`${r.name} · ${r.cycle}`}>
      <div className="flex flex-col gap-4">
        <div><SecLabel>Self-assessment</SecLabel><div className="mb-1"><Stars n={r.selfR} /></div><p className="text-[12.5px]">{r.selfT || '—'}</p></div>
        <div><SecLabel>Manager review</SecLabel><div className="mb-1"><Stars n={r.mgrR} /></div><p className="text-[12.5px]">{r.mgrT || <span className="text-muted">Not written yet</span>}</p></div>
      </div>
    </Modal>
  );
}

export function CycleModal() {
  const onSubmit = d => submit(() => performanceApi.startCycle(d.name.trim()), { reload: ['performance'] }).then(m => { setUiKey('perf-tab', 'Reviews'); return m; });
  return (
    <Modal title="Start a review cycle" sub="Creates a self-assessment for every active employee outside Management." submit="Start cycle" onSubmit={onSubmit}>
      <FieldGrid><Field name="name" label="Cycle name" req span value={`Q${Math.floor((+TODAY.slice(5, 7) - 1) / 3) + 1} ${TODAY.slice(0, 4)}`} /></FieldGrid>
    </Modal>
  );
}

export function PipModal() {
  const onSubmit = d => submit(() => performanceApi.addPlan({ employeeId: empIdOf(d.name), reason: d.reason, actions: d.actions, start: d.start, end: d.end }), { reload: ['performance'] });
  return (
    <Modal title="Start a performance improvement plan" sub="Visible only to the employee, their managers and HR." submit="Start plan" wide onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" span options={getDB().emp.filter(e => e.st !== 'Exited' && canApproveFor(e.name)).map(e => e.name)} />
        <Field name="reason" label="What needs to improve" type="textarea" req span />
        <Field name="actions" label="Agreed actions (one per line)" type="textarea" req span />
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
    <Modal title="Close the plan" submit="Save outcome" onSubmit={onSubmit}>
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
