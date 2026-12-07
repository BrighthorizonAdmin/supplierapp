import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { SecLabel, Stars, RATING, ratingOpts } from '../common/misc.jsx';
import { getDB, getUser, update, audit, notify } from '../../store/store.js';
import { canApproveFor } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { addDays } from '../../utils/format.js';
import { setUiKey, toast } from '../../utils/ui.js';

const mineOrTeam = () => getDB().emp.filter(e => e.st !== 'Resigned' && (e.name === getUser().name || canApproveFor(e.name))).map(e => e.name);
const rev = id => getDB().reviews.find(r => r.id === id);

export function GoalModal({ name }) {
  const onSubmit = d => { update(db => { const id = 'G' + (++db.seq.goal); db.goals.push({ id, name: d.name, title: d.title, kpi: d.kpi, target: d.target, prog: 0, due: d.due, weight: +d.weight || 0 }); audit(db, 'Performance', `Added goal for ${d.name}: ${d.title}`, id); }); setUiKey('perf-tab', 'Goals'); return 'Goal added'; };
  return (
    <Modal title="Add goal" sub="Weights for one person should add up to 100%." submit="Add goal" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" span options={mineOrTeam()} value={name || getUser().name} />
        <Field name="title" label="Goal" req span ph="e.g. Close ₹10 L of new business this quarter" />
        <Field name="kpi" label="KPI" req ph="e.g. Won value" />
        <Field name="target" label="Target" req ph="e.g. ₹10,00,000" />
        <Field name="weight" label="Weight (%)" type="number" req min={5} step={5} value={25} />
        <Field name="due" label="Due" type="date" req value="2026-12-31" />
      </FieldGrid>
    </Modal>
  );
}

export function SelfReviewModal({ id }) {
  const onSubmit = d => { update(db => { const r = db.reviews.find(x => x.id === id); r.selfR = +d.rating; r.selfT = d.text; r.status = 'Manager review'; audit(db, 'Performance', `Submitted self-assessment for ${r.cycle}`, r.id); }); return 'Self-assessment sent to your manager'; };
  return (
    <Modal title={`Self-assessment · ${rev(id).cycle}`} sub="Your manager sees this before writing their review." submit="Submit" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="rating" label="How did the quarter go?" type="select" options={ratingOpts} value={3} />
        <Field name="text" label="Highlights, misses and support you need" type="textarea" req span />
      </FieldGrid>
    </Modal>
  );
}

export function MgrReviewModal({ id }) {
  const r = rev(id);
  const onSubmit = d => update(db => { const x = db.reviews.find(z => z.id === id); x.mgrR = +d.rating; x.mgrT = d.text; x.status = 'Completed'; audit(db, 'Performance', `Completed ${x.cycle} review for ${x.name}`, x.id); return `${x.name}’s review completed`; });
  return (
    <Modal title={`Review ${r.name} · ${r.cycle}`} wide sub={`Self rating: ${RATING[r.selfR] || '—'}. “${r.selfT}”`} submit="Complete review" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="rating" label="Your rating" type="select" options={ratingOpts} value={3} />
        <Field name="text" label="Feedback for the employee" type="textarea" req span />
      </FieldGrid>
    </Modal>
  );
}

export function ReviewViewModal({ id }) {
  const r = rev(id);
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
  const onSubmit = d => {
    if (getDB().reviews.some(r => r.cycle === d.name)) { toast('A cycle with this name already exists'); return false; }
    const n = update(db => {
      const list = db.emp.filter(e => e.st !== 'Resigned' && e.dep !== 'Management');
      list.forEach(e => db.reviews.push({ id: 'R' + (++db.seq.rev), name: e.name, cycle: d.name, status: 'Self-assessment', selfR: 0, selfT: '', mgrR: 0, mgrT: '' }));
      db.settings.cycle = d.name; notify(db, 'target', `Review cycle ${d.name} started. Self-assessments are open.`);
      audit(db, 'Performance', `Started review cycle ${d.name} for ${list.length} people`, d.name); return list.length;
    });
    setUiKey('perf-tab', 'Reviews');
    return `${d.name} started for ${n} people`;
  };
  return (
    <Modal title="Start a review cycle" sub="Creates a self-assessment for every active employee outside Management." submit="Start cycle" onSubmit={onSubmit}>
      <FieldGrid><Field name="name" label="Cycle name" req span value="Q4 2026" /></FieldGrid>
    </Modal>
  );
}

export function PipModal() {
  const onSubmit = d => { update(db => { const id = 'PIP' + (++db.seq.pip); db.pips.unshift({ id, name: d.name, start: d.start, end: d.end, reason: d.reason, actions: d.actions.split('\n').map(s => s.trim()).filter(Boolean), status: 'Active', checkins: [] }); audit(db, 'Performance', `Started an improvement plan for ${d.name}`, id); }); return 'Improvement plan started'; };
  return (
    <Modal title="Start a performance improvement plan" sub="Visible only to the employee, their managers and HR." submit="Start plan" wide onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Employee" type="select" span options={getDB().emp.filter(e => e.st !== 'Resigned' && canApproveFor(e.name)).map(e => e.name)} />
        <Field name="reason" label="What needs to improve" type="textarea" req span />
        <Field name="actions" label="Agreed actions (one per line)" type="textarea" req span />
        <Field name="start" label="Start" type="date" req value={TODAY} />
        <Field name="end" label="Review date" type="date" req value={addDays(TODAY, 60)} />
      </FieldGrid>
    </Modal>
  );
}

export function PipCheckinModal({ id }) {
  const onSubmit = d => { update(db => { const p = db.pips.find(z => z.id === id); p.checkins.push({ date: TODAY, by: getUser().name, note: d.note }); audit(db, 'Performance', `Check-in on ${p.name}'s plan`, p.id); }); return 'Check-in saved'; };
  return <Modal title="Add a check-in" submit="Save" onSubmit={onSubmit}><FieldGrid><Field name="note" label="Progress since the last check-in" type="textarea" req span /></FieldGrid></Modal>;
}

export function PipCloseModal({ id }) {
  const onSubmit = d => { update(db => { const p = db.pips.find(z => z.id === id); p.status = d.out; p.checkins.push({ date: TODAY, by: getUser().name, note: `${d.out}: ${d.note}` }); if (d.out === 'Extended') { p.end = addDays(p.end, 30); p.status = 'Active'; } audit(db, 'Performance', `${p.name}'s plan: ${d.out}`, p.id); }); return `Plan ${d.out.toLowerCase()}`; };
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
  const onSubmit = d => { update(db => { const id = 'DV' + (++db.seq.dev); db.devs.push({ id, name: d.name, kind: d.kind, action: d.action, due: d.due, status: 'Planned' }); audit(db, 'Performance', `Development action for ${d.name}: ${d.action}`, id); }); return 'Development action added'; };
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
