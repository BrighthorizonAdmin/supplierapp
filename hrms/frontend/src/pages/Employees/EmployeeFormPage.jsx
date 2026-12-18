import { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Field from '../../components/common/Field.jsx';
import Icon from '../../components/common/Icon.jsx';
import { useStore } from '../../store/store.js';
import { reload } from '../../store/sync.js';
import { employeesApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { DEPTS, LOCS, EMP_STATUS, EMP_TYPES, GRADE_LIST, DOC_CATS, TODAY } from '../../data/constants.js';
import { isHR, mgrOptions, reportsUnder, empDocs } from '../../utils/hr.js';
import { fmtDY } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';

// HR-021: education, previous employment and family as editable rows; the list goes to the form as JSON in a hidden field.
const ROW_DEFS = {
  edu: { title: 'Education', cols: [['deg', 'Qualification'], ['inst', 'Institution'], ['year', 'Year'], ['score', 'Score']], max: 10 },
  exp: { title: 'Previous employment', cols: [['co', 'Company'], ['role', 'Role'], ['from', 'From', 'month'], ['to', 'To', 'month']], max: 15 },
  family: { title: 'Family members', cols: [['name', 'Name'], ['rel', 'Relation'], ['dob', 'Date of birth', 'date'], ['phone', 'Phone', 'tel']], max: 10 },
};
function RowsEditor({ k, initial }) {
  const def = ROW_DEFS[k];
  const [rows, setRows] = useState(() => (initial || []).map(r => ({ ...r })));
  const set = (i, c, val) => setRows(x => x.map((r, j) => (j === i ? { ...r, [c]: val } : r)));
  return (
    <div className="mb-4" data-rows={k}>
      <div className="text-[12px] font-semibold mb-1.5">{def.title}</div>
      {rows.map((r, i) => <div key={i} className="grid grid-cols-[repeat(4,minmax(0,1fr))_32px] gap-2 mb-2">
        {def.cols.map(([c, label, type]) => <input key={c} type={type || 'text'} aria-label={`${def.title} ${i + 1} ${label}`} placeholder={label} className="field !h-8 text-[12.5px]" value={r[c] || ''} onChange={ev => set(i, c, ev.target.value)} />)}
        <button type="button" className="icon-btn" aria-label={`Remove ${def.title.toLowerCase()} ${i + 1}`} onClick={() => setRows(x => x.filter((_, j) => j !== i))}><Icon name="x" /></button>
      </div>)}
      {rows.length < def.max ? <button type="button" className="btn btn-g !h-8 text-[12px]" onClick={() => setRows(x => [...x, {}])}><Icon name="plus" />{`Add ${def.title.toLowerCase().replace(/s$/, '')}`}</button> : null}
      <input type="hidden" name={`rows:${k}`} value={JSON.stringify(rows.filter(r => def.cols.some(([c]) => String(r[c] || '').trim())))} />
    </div>
  );
}

// Full-page Add employee / Edit employee. Saves through POST /api/employees or PUT /api/employees/:id;
// the server assigns the employee ID and checks every field (designation, department and office come from its masters).
export default function EmployeeFormPage() {
  const { id } = useParams();
  const { db } = useStore();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const e = id ? db.emp.find(x => x.id === id) : null;
  if (id && !e) return <><PageHead title="Employee not found" /><Card><p className="text-[12.5px] text-muted pt-4">No employee has the ID {id}. <Link to="/hr-employees" className="text-acc hover:underline">Back to employees</Link></p></Card></>;
  if (!isHR()) return <><PageHead title={e ? 'Edit employee' : 'Add employee'} /><Card><p className="text-[12.5px] text-muted pt-4">Only HR or Admin can change employee records.</p></Card></>;
  const v = e || {};
  const docs = e ? empDocs(e) : [];
  const m = db.masters || {};
  const withCur = (list, cur) => (cur && !list.includes(cur) ? [cur, ...list] : list);
  const desOpts = withCur(m.designations && m.designations.length ? m.designations : [], v.des);
  const depOpts = withCur(m.departments && m.departments.length ? m.departments : DEPTS, v.dep);
  const locOpts = withCur(m.offices && m.offices.length ? m.offices : LOCS, v.loc);
  const stOpts = e && e.st === 'Exited' ? ['Exited'] : EMP_STATUS.filter(s => s !== 'Exited');

  const submit = async ev => {
    ev.preventDefault();
    if (busy) return;
    const f = ev.target, d = Object.fromEntries(new FormData(f).entries());
    const files = [...(f.elements.docs.files || [])];
    const name = d.name.trim();
    if (e && d.mgr !== '—' && (d.mgr === e.name || reportsUnder(e.name).includes(d.mgr))) { toast(`${d.mgr} reports to ${e.name}, so cannot be their manager`); return; }
    const body = { name, des: d.des, dep: d.dep, mgr: d.mgr === '—' ? '' : d.mgr, loc: d.loc, doj: d.doj, email: d.email.trim(), phone: d.phone.trim(), shift: d.shift, ec: d.ec, ecPhone: d.ecPhone, type: d.etype, grade: d.grade, accHolder: d.accHolder.trim(), ifsc: d.ifsc };
    // PAN, UAN, PF, ESI, Aadhaar and insurance numbers arrive masked (••••1234); like the account number they are sent only when typed or changed
    for (const k of ['pan', 'uan', 'pfNo', 'esi', 'aadhaar', 'ins']) if (d[k] !== undefined && (!e || d[k] !== (e[k] || ''))) body[k] = d[k];
    if (d.ctc !== '') body.ctc = +d.ctc;
    if (!e) body.createLogin = d.createLogin === 'on'; // HR-019
    // HR-021: personal details and the row lists
    for (const k of ['dob', 'gender', 'blood', 'marital', 'pemail', 'alt', 'addr', 'paddr']) if (d[k] !== undefined && (!e || d[k] !== (e[k] || ''))) body[k] = d[k];
    for (const k of Object.keys(ROW_DEFS)) { const rows = JSON.parse(d[`rows:${k}`] || '[]'); if (!e || JSON.stringify(rows) !== JSON.stringify(e[k] || [])) body[k] = rows; }
    if (!e || d.st !== e.st) body.st = d.st;
    // the account number is sent only when typed or changed, so a masked value is never written back
    if (!e || d.bank !== (e.bank || '')) body.bank = d.bank;
    setBusy(true);
    try {
      const r = e ? await employeesApi.update(e.id, body) : await employeesApi.create(body);
      const empId = e ? e.id : r.employee && r.employee.id;
      const failed = [];
      for (const file of files) {
        const fd = new FormData(); fd.append('file', file); fd.append('cat', d.docCat);
        try { await employeesApi.uploadDocument(empId, fd); } catch (err) { failed.push(`${file.name}: ${errorText(err)}`); }
      }
      await reload('core');
      toast(failed.length ? `${r.message || 'Saved'}. Not uploaded: ${failed.join('; ')}` : r.message || 'Saved');
      nav('/hr-employees');
    } catch (err) { toast(errorText(err)); }
    finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit}>
      <Link to="/hr-employees" className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-ink mb-2"><Icon name="chevron-left" className="w-3.5 h-3.5" />All employees</Link>
      <PageHead title={e ? `Edit employee · ${e.name}` : 'Add employee'} sub={e ? `${e.id} · joined ${fmtDY(e.doj)}` : 'Creates the HR record and, with a work email, a login for the employee.'}>
        <Link to="/hr-employees" className="btn btn-s">Cancel</Link>
        <button type="submit" disabled={busy} aria-busy={busy} className={`btn btn-p ${busy ? 'opacity-60 cursor-wait' : ''}`}><Icon name={e ? 'check' : 'user-plus'} />{busy ? 'Saving…' : e ? 'Save changes' : 'Add employee'}</button>
      </PageHead>
      <div className="grid xl:grid-cols-[1fr_340px] gap-3 items-start">
        <div className="flex flex-col gap-3 min-w-0">
          <Card title="Job">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field name="name" label="Full name" req value={v.name} />
              {e ? <Field name="empIdShow" label="Employee ID" value={e.id} readOnly hint="The ID cannot change after the record is created" /> : <Field name="empIdShow" label="Employee ID" value="" ph="Assigned when saved" readOnly hint="The server gives the next free ID, e.g. BV-1054" />}
              {desOpts.length ? <Field name="des" label="Role" type="select" req options={desOpts} value={v.des || desOpts[0]} /> : <Field name="des" label="Role" req value={v.des} ph="e.g. Sales Executive" />}
              <Field name="dep" label="Department" type="select" req options={depOpts} value={v.dep || depOpts[0]} />
              <Field name="mgr" label="Reports to" type="select" options={['—', ...mgrOptions(e)]} value={v.mgr || '—'} hint="People who report to this employee are not offered, so the hierarchy cannot loop" />
              <Field name="loc" label="Location" type="select" options={locOpts} value={v.loc || locOpts[0]} />
              <Field name="doj" label="Joining date" type="date" req value={v.doj || TODAY} />
              <Field name="st" label="Status" type="select" options={stOpts} value={v.st || 'Probation'} />
              <Field name="etype" label="Employment type" type="select" options={EMP_TYPES} value={v.type || 'Full-time'} />
              <Field name="grade" label="Grade" type="select" options={GRADE_LIST} value={v.grade || 'E2'} />
              <Field name="shift" label="Shift" type="select" options={db.shifts.map(s => [s.id, s.start ? `${s.name} · ${s.start}–${s.end}` : s.name])} value={v.shift || db.defaultShift || ''} />
              <Field name="ctc" label="Annual CTC (₹)" type="number" min={0} step={1000} value={v.ctc || ''} hint="Used to build the salary structure for payroll" />
            </div>
          </Card>
          <Card title="Contact and emergency">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field name="email" label="Work email" type="email" value={v.email} ph="name@yourcompany.in" />
              <Field name="phone" label="Mobile" type="tel" value={v.phone} ph="+91 " />
              {e ? null : <label className="sm:col-span-2 flex items-start gap-2 text-[12.5px]"><input type="checkbox" name="createLogin" defaultChecked className="mt-0.5" />Create a login with the work email (role Employee). They set their own password with “Forgot password”.</label>}
              <Field name="ec" label="Emergency contact" value={v.ec} ph="Name and relation" />
              <Field name="ecPhone" label="Emergency phone" type="tel" value={v.ecPhone} ph="+91 " />
            </div>
          </Card>
          <Card title="Personal" sub="Visible to HR, Admin and the employee only">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field name="dob" label="Date of birth" type="date" value={v.dob || ''} />
              <Field name="gender" label="Gender" type="select" options={[['', '—'], 'Female', 'Male', 'Other', 'Prefer not to say']} value={v.gender || ''} />
              <Field name="blood" label="Blood group" type="select" options={[['', '—'], 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']} value={v.blood || ''} />
              <Field name="marital" label="Marital status" type="select" options={[['', '—'], 'Single', 'Married', 'Divorced', 'Widowed']} value={v.marital || ''} />
              <Field name="pemail" label="Personal email" type="email" value={v.pemail || ''} />
              <Field name="alt" label="Alternate mobile" type="tel" value={v.alt || ''} ph="+91 " />
              <Field name="addr" label="Current address" type="textarea" span value={v.addr || ''} />
              <Field name="paddr" label="Permanent address" type="textarea" span value={v.paddr || ''} />
            </div>
          </Card>
          <Card title="Education, family and previous employment">
            <RowsEditor k="edu" initial={v.edu} />
            <RowsEditor k="exp" initial={v.exp} />
            <RowsEditor k="family" initial={v.family} />
          </Card>
          <Card title="Bank and statutory · restricted" sub="Visible to HR, Admin and the employee only">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field name="accHolder" label="Account holder" value={v.accHolder} hint="Required when an account number is given" />
              <Field name="bank" label="Bank account" value={v.bank} />
              <Field name="ifsc" label="IFSC" value={v.ifsc} />
              <Field name="pan" label="PAN" value={v.pan} />
              <Field name="uan" label="UAN (PF)" value={v.uan} />
              <Field name="pfNo" label="PF number" value={v.pfNo} />
              <Field name="esi" label="ESI number" value={v.esi} />
              <Field name="aadhaar" label="Aadhaar" value={v.aadhaar} hint="12 digits" />
              <Field name="ins" label="Health insurance number" value={v.ins} />
            </div>
          </Card>
        </div>
        <Card title="Documents" sub={e ? `${docs.length} on file` : 'Offer letter, ID proof, certificates'}>
          {docs.length ? <ul className="divide-y divide-line -mt-1 mb-3">{docs.map(x => <li key={x.id} className="flex items-center gap-2.5 py-2"><Icon name={x.restricted ? 'file-lock' : 'file-text'} className="w-4 h-4 text-muted" /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold truncate">{x.title}</div><div className="text-[11px] text-muted">{x.cat} · {fmtDY(x.date)}</div></div></li>)}</ul> : null}
          <div className="flex flex-col gap-3">
            <Field name="docCat" label="Category" type="select" options={DOC_CATS.filter(c => c !== 'Company policies')} hint="PDF, JPG or PNG. Uploaded after the record is saved." value="Offer & appointment" />
            <div><label htmlFor="m-docs" className="block text-[12px] font-medium mb-1">Add files</label><input id="m-docs" name="docs" type="file" multiple className="field !h-9" /><p className="text-[11px] text-muted mt-1">Identity and payslip documents are restricted to HR, Admin and the employee</p></div>
          </div>
        </Card>
      </div>
    </form>
  );
}
