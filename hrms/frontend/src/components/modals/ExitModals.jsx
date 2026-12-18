import { useEffect, useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getDB, getUser, getRole } from '../../store/store.js';
import { empByName, salary } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { addDays, daysBetween, fmtD, inr } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';
import { exitActive, exitChecklist } from '../../utils/exit.js';
import { employeesApi, exitsApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';
import Button from '../common/Button.jsx';
import { errorText } from '../../api/client.js';
import { reload } from '../../store/sync.js';

// HR-042: approving a resignation also records whether the person can be rehired (an exit HR starts asks this on its form)
export function ApproveExitModal({ id }) {
  const x = getDB().exits.find(z => z.id === id) || {};
  // nothing is pre-selected: HR has to choose Yes or No (the server refuses an approval without it as well)
  const onSubmit = d => { if (!['Yes', 'No'].includes(d.rehire)) { toast('Choose whether they can be rehired'); return false; } return submit(() => exitsApi.action(id, 'approve', { rehire: d.rehire }), { reload: ['core'], ok: `${x.name}'s resignation approved` }); };
  return (
    <Modal title={`Approve ${x.name}'s resignation`} sub={x.lwd ? `Last working day ${fmtD(x.lwd)}. ${x.name} and their manager are told.` : ''} submit="Approve" onSubmit={onSubmit}>
      <Field name="rehire" label="Eligible for rehire" type="select" req options={[['', 'Choose Yes or No'], 'Yes', 'No']} value={x.rehire || ''} />
    </Modal>
  );
}

// employee resigns: POST /api/exits/resign. HR approves it; the manager is told.
export function ResignModal() {
  const me = getUser().name, e = empByName(me) || {}, notice = e.st === 'Probation' ? 15 : 30;
  const onSubmit = d => {
    if (d.lwd <= TODAY) { toast('Pick a date after today'); return false; }
    return submit(() => exitsApi.resign({ lwd: d.lwd, reason: d.reason, details: d.details }), { reload: ['core'] });
  };
  return (
    <Modal title="Submit resignation" sub={`Your notice period is ${notice} days. An earlier last day needs approval.`} submit="Submit resignation" danger onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="reason" label="Main reason" type="select" options={['Better opportunity', 'Higher studies', 'Relocation', 'Personal or family reasons', 'Health', 'Other']} />
        <Field name="lwd" label="Proposed last working day" type="date" req value={addDays(TODAY, notice)} />
        <Field name="details" label="Anything you want to add" type="textarea" span />
      </FieldGrid>
    </Modal>
  );
}

// HR starts an exit: POST /api/employees/:id/exit. A last working day of today or earlier completes it at once
// (status Exited, login disabled); a later one starts the notice period.
export function ExitNewModal({ empId }) {
  const db = getDB(), me = getUser().name;
  const people = db.emp.filter(e => e.st !== 'Exited' && e.name !== me && !db.exits.some(x => x.name === e.name && exitActive(x)));
  const onSubmit = d => submit(() => employeesApi.startExit(d.empId, { type: d.type, res: d.res, lwd: d.lwd, rehire: d.rehire, reason: d.reason }), { reload: ['core'] });
  return (
    <Modal title="Start an exit" sub="Saved to the employee's record. A last working day of today or earlier marks them as exited and disables their login." submit="Start exit" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="empId" label="Employee" type="select" span options={people.map(e => [e.id, `${e.name} · ${e.id}`])} value={empId || (people[0] && people[0].id) || ''} />
        <Field name="type" label="Type" type="select" options={['Resignation', 'Termination', 'Retirement', 'End of contract', 'Absconding']} />
        <Field name="rehire" label="Eligible for rehire" type="select" options={['Yes', 'No']} />
        <Field name="res" label="Resignation or notice date" type="date" req value={TODAY} />
        <Field name="lwd" label="Last working day" type="date" req value={addDays(TODAY, 30)} />
        <Field name="reason" label="Reason" req span />
      </FieldGrid>
    </Modal>
  );
}

// extend (or shorten) the notice: the scheduler disables the login only after this day has ended
export function LwdModal({ id }) {
  const x = getDB().exits.find(z => z.id === id);
  const onSubmit = d => submit(() => exitsApi.changeLwd(id, d.lwd, d.reason), { reload: ['core'] });
  return (
    <Modal title="Change last working day" sub={`${x.name} · now ${fmtD(x.lwd)}. The login is disabled automatically after the last working day ends.`} submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="lwd" label="New last working day" type="date" req value={x.lwd} />
        <Field name="reason" label="Reason" req span />
      </FieldGrid>
    </Modal>
  );
}

// full and final settlement: an estimate from payroll data, then HR enters the amount; only Admin marks it paid.
// HR-087: amount below zero = the employee owes the company; a reason is needed when the amount differs from the estimate;
// an unreturned asset can be recovered in the settlement (it then leaves the person and is retired).
export function FnfModal({ id }) {
  const x = getDB().exits.find(z => z.id === id);
  const [est, setEst] = useState(null), [note, setNote] = useState('');
  const load = () => exitsApi.fnfEstimate(id).then(r => setEst(r.estimate || { none: r.message })).catch(() => setEst({ none: 'No estimate available' }));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const recover = tag => exitsApi.recoverAsset(id, tag, note).then(r => { toast(r.message); setNote(''); load(); reload('core'); }).catch(err => toast(errorText(err)));
  const onSubmit = d => submit(() => exitsApi.fnf(id, +d.amt, d.status, d.reason), { reload: ['core'] });
  const held = est && est.assets ? est.assets.filter(a => !a.recovered) : [];
  return (
    <Modal title="Full and final settlement" sub="Salary of the last month, leave encashment, gratuity and recoveries. Only Admin can mark it paid." submit="Save" onSubmit={onSubmit}>
      {est ? est.none ? <p className="text-[12.5px] text-muted mb-3">{est.none}</p> : <div className="mb-3 text-[12.5px]" data-fnf-lines>{est.lines.map(([a, v]) => <div key={a} className="flex justify-between gap-3 py-0.5"><span className="text-muted">{a}</span><span className="num whitespace-nowrap">{inr(v)}</span></div>)}<div className="flex justify-between font-semibold border-t border-line mt-1 pt-1"><span>{est.total < 0 ? 'Estimate (employee owes)' : 'Estimate'}</span><span className="num">{inr(est.total)}</span></div>{(est.notes || [est.note]).map(n => <p key={n} className="text-[11px] text-muted mt-1">{n}</p>)}</div> : <p className="text-[12.5px] text-muted mb-3">Working out an estimate…</p>}
      {held.length ? <div className="mb-3 rounded-[10px] border border-line p-2.5 text-[12px]" data-fnf-assets><div className="font-medium mb-1">Not returned</div>{held.map(a => <div key={a.tag} className="flex items-center gap-2 py-0.5"><span className="flex-1">{a.tag} · {a.model} · {a.value ? inr(a.value) : 'value not set'}</span><Button kind="s !h-7" icon="hand-coins" disabled={!a.value || note.trim().length < 5} onClick={() => recover(a.tag)}>Recover in F&amp;F</Button></div>)}
        <input className="field !h-8 mt-1.5 text-[12px]" placeholder="Why it is recovered (e.g. lost, kept by the employee)" aria-label="Asset recovery reason" value={note} onChange={e => setNote(e.target.value)} /></div> : null}
      <FieldGrid>
        <Field name="amt" label="Net settlement (₹; below zero when the employee owes)" type="number" req value={(x.fnf && x.fnf.at ? x.fnf.amt : '') || (est && typeof est.total === 'number' ? est.total : '')} />
        <Field name="status" label="Status" type="select" options={getRole() === 'admin' ? ['Not started', 'In progress', 'Paid'] : ['Not started', 'In progress']} value={(x.fnf && x.fnf.status) || 'Not started'} />
        <Field name="reason" label="Reason, if the amount differs from the estimate (notice-period recovery, PF/PT/TDS…)" type="textarea" span value={(x.fnf && x.fnf.reason) || ''} />
      </FieldGrid>
    </Modal>
  );
}
