import { useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import Avatar from '../common/Avatar.jsx';
import Button from '../common/Button.jsx';
import { SecLabel } from '../common/misc.jsx';
import { getDB } from '../../store/store.js';
import { reload } from '../../store/sync.js';
import { employeesApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { submit } from '../../utils/act.js';
import { salary, probEnd, mgrOptions, empNames, reportsUnder } from '../../utils/hr.js';
import { DEPTS, LOCS, EMP_TYPES, GRADE_LIST, TODAY } from '../../data/constants.js';
import { fmtMY, inr } from '../../utils/format.js';
import { closeModal, toast } from '../../utils/ui.js';

export const PC_FIELDS = [['bank', 'Bank account'], ['ifsc', 'IFSC'], ['pan', 'PAN'], ['uan', 'UAN (PF)'], ['dob', 'Date of birth']];
const empOf = id => getDB().emp.find(x => x.id === id);
// option lists from the server's masters (falls back to the built-in lists), always including the current value
const opts = (key, fallback, cur) => { const m = getDB().masters, l = m && m[key] && m[key].length ? m[key] : fallback; return cur && !l.includes(cur) ? [cur, ...l] : l; };

// Promotion, transfer, reporting change, salary revision or employment type change
export function EmpChangeModal({ id }) {
  const e = empOf(id);
  const onSubmit = d => {
    const L = { des: 'Designation', grade: 'Grade', dep: 'Department', loc: 'Location', mgr: 'Reports to', type: 'Employment type' };
    if (d.mgr !== '—' && reportsUnder(e.name).includes(d.mgr)) { toast(`${d.mgr} reports to ${e.name}, so this would create a reporting loop`); return false; }
    const ym = d.eff.slice(0, 7), g0 = salary(e.name, ym).g, ch = Object.keys(L).filter(k => d[k] && d[k] !== e[k]).map(k => `${L[k]} ${e[k]} → ${d[k]}`);
    const newGross = +d.gross && +d.gross !== g0;
    if (newGross) ch.push(`Monthly gross ${inr(g0)} → ${inr(+d.gross)} from ${fmtMY(ym)}`);
    if (!ch.length) { toast('Nothing has changed'); return false; }
    // POST /api/employees/:id/changes: only the fields that changed; the server records history, audit and salary revision
    const body = { kind: d.kind, eff: d.eff, note: d.note };
    Object.keys(L).forEach(k => { if (d[k] && d[k] !== e[k]) body[k] = d[k] === '—' && k === 'mgr' ? '—' : d[k]; });
    if (newGross) { body.gross = +d.gross; body.prevGross = g0 || undefined; }
    return submit(() => employeesApi.change(id, body), { reload: ['core'], ok: `${d.kind} recorded for ${e.name}` });
  };
  return (
    <Modal title={`Change employment · ${e.name}`} sub="Recorded in the employment history and the audit log. A salary revision applies to payroll from the effective month." submit="Save change" wide onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="kind" label="Type of change" type="select" options={['Promotion', 'Transfer', 'Reporting change', 'Salary revision', 'Employment type']} />
        <Field name="eff" label="Effective date" type="date" req value={TODAY} />
        <Field name="des" label="Designation" type="select" req options={opts('designations', [], e.des)} value={e.des} />
        <Field name="grade" label="Grade" type="select" options={GRADE_LIST} value={e.grade} />
        <Field name="dep" label="Department" type="select" options={opts('departments', DEPTS, e.dep)} value={e.dep} />
        <Field name="loc" label="Location" type="select" options={opts('offices', LOCS, e.loc)} value={e.loc} />
        <Field name="mgr" label="Reports to" type="select" options={['—', ...mgrOptions(e)]} value={e.mgr} />
        <Field name="type" label="Employment type" type="select" options={EMP_TYPES} value={e.type} />
        <Field name="gross" label="Monthly gross (₹)" type="number" min={0} step={500} value={salary(e.name).g || ''} hint="Leave as is unless this is a salary revision" />
        <Field name="note" label="Reason or approval reference" ph="e.g. Approved by Meera Iyer, 18 Nov" />
      </FieldGrid>
    </Modal>
  );
}

export function ProbationModal({ id }) {
  const e = empOf(id);
  // POST /api/employees/:id/probation (HR, Admin or the person's manager)
  const onSubmit = d => submit(() => employeesApi.probation(id, d.dec, d.note), { reload: ['core'], ok: r => (d.dec.startsWith('Do not') ? 'Recorded. Start the separation under Exit.' : r.message || `${e.name}: ${d.dec.toLowerCase()}`) });
  return (
    <Modal title={`Probation review · ${e.name}`} sub={`Probation ends ${probEnd(e)}.`} submit="Save decision" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="dec" label="Decision" type="select" span options={['Confirm employment', 'Extend by 3 months', 'Do not confirm']} />
        <Field name="note" label="Assessment" type="textarea" req span ph="Performance, conduct and attendance during probation" />
      </FieldGrid>
    </Modal>
  );
}

// An employee asks HR to change a restricted field; HR approves it on the Employees page
export function CorrectionRequestModal({ id }) {
  const e = empOf(id);
  const onSubmit = d => {
    const f = d.proof && d.proof.size ? d.proof : null;
    if (['bank', 'pan'].includes(d.field) && !f) { toast('Attach proof for this change'); return false; }
    // POST /api/employees/:id/corrections (multipart, proof file optional except for bank and PAN)
    const fd = new FormData(); fd.append('field', d.field); fd.append('val', d.val.trim()); fd.append('reason', d.reason); if (f) fd.append('proof', f);
    return submit(() => employeesApi.requestCorrection(id, fd), { reload: ['core'], ok: 'Correction request sent to HR' });
  };
  return (
    <Modal title="Request a correction to my records" sub="HR checks the proof and updates the record. You can follow the request under My workspace." submit="Send to HR" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="field" label="What needs to change" type="select" span options={PC_FIELDS} />
        <Field name="val" label="Correct value" req span />
        <Field name="reason" label="Reason" type="textarea" req span />
        <Field name="proof" label="Proof" type="file" span hint="Required for bank account and PAN, e.g. a cancelled cheque or PAN card. PDF, JPG or PNG." />
      </FieldGrid>
    </Modal>
  );
}

// square-crop an uploaded photo to 160 px, like setPhoto() in the original; resolves to a JPEG data URL
function cropPhoto(file) {
  return new Promise((resolve, reject) => {
    const rd = new FileReader();
    rd.onerror = () => reject(new Error('Could not read the photo'));
    rd.onload = () => { const img = new Image(); img.onerror = () => reject(new Error('That file is not an image we can read')); img.onload = () => { const S = 160, c = document.createElement('canvas'); c.width = c.height = S; const k = Math.max(S / img.width, S / img.height), w = img.width * k, h = img.height * k; c.getContext('2d').drawImage(img, (S - w) / 2, (S - h) / 2, w, h); resolve(c.toDataURL('image/jpeg', .85)); }; img.src = rd.result; };
    rd.readAsDataURL(file);
  });
}

export function MyDetailsModal({ id }) {
  const e = empOf(id);
  const onSubmit = d => {
    const ph = d.photo && d.photo.size ? d.photo : null;
    if (ph && !/^image\//.test(ph.type)) { toast('Choose an image file for the photo'); return false; }
    // PATCH /api/employees/:id/self (only these fields), then PUT /api/employees/:id/photo
    return submit(async () => {
      const r = await employeesApi.selfUpdate(id, { phone: d.phone, pemail: d.pemail, addr: d.addr, ec: d.ec, ecPhone: d.ecPhone });
      if (ph) await employeesApi.setPhoto(id, await cropPhoto(ph));
      return r;
    }, { reload: ['core'], ok: 'Your details are saved' });
  };
  return (
    <Modal title="Edit my details" sub="You can change your contact details, emergency contact and photo. HR updates everything else." submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="photo" label="Profile photo" type="file" span hint="JPG or PNG. It is cropped to a square." />
        <Field name="phone" label="Mobile" type="tel" value={e.phone} ph="+91 " />
        <Field name="pemail" label="Personal email" type="email" value={e.pemail} />
        <Field name="addr" label="Current address" type="textarea" span value={e.addr} />
        <Field name="ec" label="Emergency contact" value={e.ec} ph="Name and relation" />
        <Field name="ecPhone" label="Emergency phone" type="tel" value={e.ecPhone} ph="+91 " />
      </FieldGrid>
    </Modal>
  );
}

const BULK_LABEL = { loc: 'Location', dep: 'Department', mgr: 'Reports to', shift: 'Shift', type: 'Employment type', grade: 'Grade' };

// Change one field for several people at once
export function BulkUpdateModal() {
  const db = getDB(), people = db.emp.filter(e => e.st !== 'Exited');
  const [field, setField] = useState('loc'), [sel, setSel] = useState([]);
  const [busy, setBusy] = useState(false), [results, setResults] = useState(null);
  const choices = { loc: opts('offices', LOCS), dep: opts('departments', DEPTS), mgr: empNames(), shift: db.shifts.map(s => [s.id, s.name]), type: EMP_TYPES, grade: GRADE_LIST }[field];
  const toggle = id => setSel(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  const apply = async () => {
    const v = document.getElementById('bkVal').value, eff = document.getElementById('bkEff').value || TODAY;
    if (!sel.length) { toast('Select at least one person'); return; }
    // POST /api/employees/bulk: the server checks each person and reports per person
    setBusy(true);
    try {
      const r = await employeesApi.bulk({ field, value: v, ids: sel, effective: eff });
      await reload('core');
      toast(r.message);
      if (r.failed) setResults(r.results.filter(x => !x.ok)); else closeModal();
    } catch (err) { toast(errorText(err)); }
    finally { setBusy(false); }
  };
  return (
    <Modal title="Bulk update" sub="Change one field for several people at once. Each change goes into their employment history." wide footer={<><button type="button" className="btn btn-s" onClick={closeModal}>Cancel</button><Button kind="p" icon="check" disabled={busy} onClick={apply}>{busy ? 'Saving…' : 'Apply to selected'}</Button></>}>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="text-[12px]"><span className="block font-medium mb-1">Field</span><select id="bkField" className="field !h-9" value={field} onChange={ev => setField(ev.target.value)}>{Object.entries({ loc: 'Location', dep: 'Department', mgr: 'Reports to', shift: 'Shift', type: 'Employment type', grade: 'Grade' }).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="text-[12px]"><span className="block font-medium mb-1">New value</span><select key={field} id="bkVal" className="field !h-9">{choices.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}</select></label>
        <label className="text-[12px]"><span className="block font-medium mb-1">Effective</span><input id="bkEff" key={field === 'shift' ? 's' : 'o'} type="date" className="field !h-9" defaultValue={TODAY} max={field === 'shift' ? undefined : TODAY} title={field === 'shift' ? 'The new shift starts on this date' : 'This change applies at once: today or an earlier date'} /></label>
      </div>
      {results ? <div className="mt-3 rounded-[10px] t-warn p-3 text-[12px]"><b>Not changed:</b><ul className="mt-1">{results.map(x => <li key={x.id}>{`${x.name || x.id}: ${x.message}`}</li>)}</ul></div> : null}
      <div className="mt-4 flex items-center justify-between"><SecLabel>Who</SecLabel><label className="text-[12px] flex items-center gap-2"><input type="checkbox" className="w-4 h-4" checked={sel.length === people.length} onChange={ev => setSel(ev.target.checked ? people.map(e => e.id) : [])} />Select all</label></div>
      <div className="grid sm:grid-cols-2 gap-x-6 max-h-64 overflow-y-auto scroll-thin">
        {people.map(e => <label key={e.id} className="flex items-center gap-2.5 py-1.5 text-[12.5px]"><input type="checkbox" className="w-4 h-4 accent-[rgb(var(--acc))]" data-bk={e.id} checked={sel.includes(e.id)} onChange={() => toggle(e.id)} /><Avatar name={e.name} className="w-6 h-6 text-[9px]" /><span className="flex-1">{e.name}</span><span className="text-[11px] text-muted">{e.dep}</span></label>)}
      </div>
    </Modal>
  );
}
