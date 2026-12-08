import { useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import Avatar from '../common/Avatar.jsx';
import Button from '../common/Button.jsx';
import { SecLabel } from '../common/misc.jsx';
import { getDB, update, audit } from '../../store/store.js';
import { histAdd, salary, probEnd, addMonthsMY, mgrOptions, empNames, shiftOf, reportsUnder } from '../../utils/hr.js';
import { DEPTS, LOCS, EMP_TYPES, GRADE_LIST, TODAY } from '../../data/constants.js';
import { fmtMY, inr } from '../../utils/format.js';
import { closeModal, toast } from '../../utils/ui.js';

export const PC_FIELDS = [['bank', 'Bank account'], ['ifsc', 'IFSC'], ['pan', 'PAN'], ['uan', 'UAN (PF)'], ['dob', 'Date of birth']];
const empOf = id => getDB().emp.find(x => x.id === id);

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
    update(db => {
      const x = db.emp.find(z => z.id === id);
      Object.keys(L).forEach(k => { if (d[k] && d[k] !== x[k]) x[k] = d[k]; });
      if (newGross) { db.salRev = db.salRev.filter(r => !(r.emp === x.name && r.from === ym)); db.salRev.push({ id: 'SR' + (++db.seq.hist), emp: x.name, from: ym, gross: +d.gross, note: d.note }); }
      histAdd(db, x.id, d.kind, ch.join('; ') + (d.note ? ` (${d.note})` : ''), d.eff); audit(db, 'People', `${d.kind} for ${x.name}: ${ch.join('; ')}`, x.id);
    });
    return `${d.kind} recorded for ${e.name}`;
  };
  return (
    <Modal title={`Change employment · ${e.name}`} sub="Recorded in the employment history and the audit log. A salary revision applies to payroll from the effective month." submit="Save change" wide onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="kind" label="Type of change" type="select" options={['Promotion', 'Transfer', 'Reporting change', 'Salary revision', 'Employment type']} />
        <Field name="eff" label="Effective date" type="date" req value="2026-12-01" />
        <Field name="des" label="Designation" req value={e.des} />
        <Field name="grade" label="Grade" type="select" options={GRADE_LIST} value={e.grade} />
        <Field name="dep" label="Department" type="select" options={DEPTS} value={e.dep} />
        <Field name="loc" label="Location" type="select" options={LOCS} value={e.loc} />
        <Field name="mgr" label="Reports to" type="select" options={['—', ...mgrOptions(e)]} value={e.mgr} />
        <Field name="type" label="Employment type" type="select" options={EMP_TYPES} value={e.type} />
        <Field name="gross" label="Monthly gross (₹)" type="number" min={0} step={500} value={salary(e.name).g} />
        <Field name="note" label="Reason or approval reference" ph="e.g. Approved by Meera Iyer, 18 Nov" />
      </FieldGrid>
    </Modal>
  );
}

export function ProbationModal({ id }) {
  const e = empOf(id);
  const onSubmit = d => {
    update(db => {
      const x = db.emp.find(z => z.id === id);
      if (d.dec.startsWith('Confirm')) { x.st = 'Active'; histAdd(db, x.id, 'Confirmation', 'Employment confirmed after probation. ' + d.note); }
      else if (d.dec.startsWith('Extend')) { x.probEnd = addMonthsMY(probEnd(x), 3); histAdd(db, x.id, 'Probation extended', `Extended to ${x.probEnd}. ${d.note}`); }
      else histAdd(db, x.id, 'Probation', 'Not confirmed. HR to start the separation. ' + d.note);
      audit(db, 'People', `Probation review for ${x.name}: ${d.dec}`, x.id);
    });
    return d.dec.startsWith('Do not') ? 'Recorded. Start the separation under Exit.' : `${e.name}: ${d.dec.toLowerCase()}`;
  };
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
    update(db => { const rid = 'PC' + (++db.seq.pc); db.corrReqs.unshift({ id: rid, name: e.name, field: d.field, label: PC_FIELDS.find(p => p[0] === d.field)[1], old: e[d.field] || '', val: d.val.trim(), reason: d.reason, file: f ? f.name : '', status: 'Pending', date: TODAY }); audit(db, 'People', `Requested a correction to ${d.field}`, rid); });
    return 'Correction request sent to HR';
  };
  return (
    <Modal title="Request a correction to my records" sub="HR checks the proof and updates the record. You can follow the request under My workspace." submit="Send to HR" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="field" label="What needs to change" type="select" span options={PC_FIELDS} />
        <Field name="val" label="Correct value" req span />
        <Field name="reason" label="Reason" type="textarea" req span />
        <Field name="proof" label="Proof" type="file" span hint="Required for bank account and PAN, e.g. a cancelled cheque or PAN card" />
      </FieldGrid>
    </Modal>
  );
}

// square-crop an uploaded photo to 160 px, like setPhoto() in the original
function setPhoto(id, file) {
  const rd = new FileReader();
  rd.onload = () => { const img = new Image(); img.onload = () => { const S = 160, c = document.createElement('canvas'); c.width = c.height = S; const k = Math.max(S / img.width, S / img.height), w = img.width * k, h = img.height * k; c.getContext('2d').drawImage(img, (S - w) / 2, (S - h) / 2, w, h); update(db => { db.emp.find(z => z.id === id).photo = c.toDataURL('image/jpeg', .85); }); toast('Profile photo updated'); }; img.src = rd.result; };
  rd.readAsDataURL(file);
}

export function MyDetailsModal({ id }) {
  const e = empOf(id);
  const onSubmit = d => {
    const ph = d.photo && d.photo.size ? d.photo : null;
    if (ph && !/^image\//.test(ph.type)) { toast('Choose an image file for the photo'); return false; }
    update(db => { const x = db.emp.find(z => z.id === id); Object.assign(x, { phone: d.phone, pemail: d.pemail, addr: d.addr, ec: d.ec, ecPhone: d.ecPhone }); audit(db, 'People', 'Updated own contact and emergency details', x.id); });
    if (ph) setPhoto(id, ph);
    return 'Your details are saved';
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
  const db = getDB(), people = db.emp.filter(e => e.st !== 'Resigned');
  const [field, setField] = useState('loc'), [sel, setSel] = useState([]);
  const opts = { loc: LOCS, dep: DEPTS, mgr: empNames(), shift: db.shifts.map(s => [s.id, s.name]), type: EMP_TYPES, grade: GRADE_LIST }[field];
  const toggle = id => setSel(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  const apply = () => {
    const v = document.getElementById('bkVal').value, eff = document.getElementById('bkEff').value || TODAY;
    if (!sel.length) { toast('Select at least one person'); return; }
    const label = field === 'shift' ? db.shifts.find(s => s.id === v).name : v;
    let n = 0, loops = 0;
    update(d => {
      sel.forEach(id => {
        const e = d.emp.find(x => x.id === id); if (!e || (field === 'mgr' && e.name === v)) return;
        if (field === 'mgr' && reportsUnder(e.name).includes(v)) { loops++; return; }
        const old = field === 'shift' ? shiftOf(e).name : e[field]; if (old === label) return;
        e[field] = v; n++; histAdd(d, e.id, 'Bulk update', `${BULK_LABEL[field]} ${old} → ${label}`, eff);
      });
      audit(d, 'People', `Bulk update: ${BULK_LABEL[field]} → ${label} for ${n} people`);
    });
    closeModal(); toast(`${BULK_LABEL[field]} updated for ${n} ${n === 1 ? 'person' : 'people'}${loops ? ` · ${loops} skipped (would create a reporting loop)` : ''}`);
  };
  return (
    <Modal title="Bulk update" sub="Change one field for several people at once. Each change goes into their employment history." wide footer={<><button type="button" className="btn btn-s" onClick={closeModal}>Cancel</button><Button kind="p" icon="check" onClick={apply}>Apply to selected</Button></>}>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="text-[12px]"><span className="block font-medium mb-1">Field</span><select id="bkField" className="field !h-9" value={field} onChange={ev => setField(ev.target.value)}>{Object.entries({ loc: 'Location', dep: 'Department', mgr: 'Reports to', shift: 'Shift', type: 'Employment type', grade: 'Grade' }).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="text-[12px]"><span className="block font-medium mb-1">New value</span><select key={field} id="bkVal" className="field !h-9">{opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}</select></label>
        <label className="text-[12px]"><span className="block font-medium mb-1">Effective</span><input id="bkEff" type="date" className="field !h-9" defaultValue={TODAY} /></label>
      </div>
      <div className="mt-4 flex items-center justify-between"><SecLabel>Who</SecLabel><label className="text-[12px] flex items-center gap-2"><input type="checkbox" className="w-4 h-4" checked={sel.length === people.length} onChange={ev => setSel(ev.target.checked ? people.map(e => e.id) : [])} />Select all</label></div>
      <div className="grid sm:grid-cols-2 gap-x-6 max-h-64 overflow-y-auto scroll-thin">
        {people.map(e => <label key={e.id} className="flex items-center gap-2.5 py-1.5 text-[12.5px]"><input type="checkbox" className="w-4 h-4 accent-[rgb(var(--acc))]" data-bk={e.id} checked={sel.includes(e.id)} onChange={() => toggle(e.id)} /><Avatar name={e.name} className="w-6 h-6 text-[9px]" /><span className="flex-1">{e.name}</span><span className="text-[11px] text-muted">{e.dep}</span></label>)}
      </div>
    </Modal>
  );
}
