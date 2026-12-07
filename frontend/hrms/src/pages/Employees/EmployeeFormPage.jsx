import { useParams, useNavigate, Link } from 'react-router-dom';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Field from '../../components/common/Field.jsx';
import Icon from '../../components/common/Icon.jsx';
import { useStore, update, audit, getUser } from '../../store/store.js';
import { DEPTS, LOCS, EMP_STATUS, EMP_TYPES, GRADE_LIST, DOC_CATS, TODAY } from '../../data/constants.js';
import { isHR, mgrOptions, reportsUnder, normEmp, defaultShift, histAdd, empDocs } from '../../utils/hr.js';
import { fmtDY } from '../../utils/format.js';
import { DOCFILES, RESTRICTED_CATS, sizeLabel } from '../../utils/docs.js';
import { toast } from '../../utils/ui.js';

const ID_RE = /^[A-Z]{2,4}-\d{3,6}$/;

// Full-page Add employee / Edit employee. Same fields and rules as the original "employee" popup,
// plus Employee ID and Documents.
export default function EmployeeFormPage() {
  const { id } = useParams();
  const { db } = useStore();
  const nav = useNavigate();
  const e = id ? db.emp.find(x => x.id === id) : null;
  if (id && !e) return <><PageHead title="Employee not found" /><Card><p className="text-[12.5px] text-muted pt-4">No employee has the ID {id}. <Link to="/hr-employees" className="text-acc hover:underline">Back to employees</Link></p></Card></>;
  if (!isHR()) return <><PageHead title={e ? 'Edit employee' : 'Add employee'} /><Card><p className="text-[12.5px] text-muted pt-4">Only HR or Admin can change employee records.</p></Card></>;
  const v = e || {};
  const nextId = 'BV-' + (db.seq.emp + 1);
  const docs = e ? empDocs(e) : [];

  const submit = ev => {
    ev.preventDefault();
    const f = ev.target, d = Object.fromEntries(new FormData(f).entries());
    const files = [...(f.elements.docs.files || [])];
    const name = d.name.trim(), empId = e ? e.id : d.empId.trim().toUpperCase();
    if (!e && !ID_RE.test(empId)) { toast('Employee ID looks like BV-1054'); f.elements.empId.focus(); return; }
    if (!e && db.emp.some(x => x.id === empId)) { toast(`Employee ID ${empId} is already used`); f.elements.empId.focus(); return; }
    if (db.emp.some(x => x !== e && x.name.toLowerCase() === name.toLowerCase())) { toast(`An employee named ${name} already exists`); return; }
    if (e && d.mgr !== '—' && (d.mgr === e.name || reportsUnder(e.name).includes(d.mgr))) { toast(`${d.mgr} reports to ${e.name}, so cannot be their manager`); return; }
    const data = normEmp({ name, des: d.des.trim(), dep: d.dep, mgr: d.mgr, loc: d.loc, doj: d.doj, st: d.st, email: d.email, phone: d.phone, ctc: +d.ctc || 0, shift: d.shift, ec: d.ec, ecPhone: d.ecPhone, bank: d.bank, ifsc: d.ifsc, pan: d.pan, uan: d.uan, type: d.etype, grade: d.grade });
    let msg;
    update(db => {
      if (e) {
        const x = db.emp.find(z => z.id === e.id), old = x.name, oldMgr = x.mgr;
        if (old !== name) { db.docs.forEach(z => { if (z.emp === old) z.emp = name; }); db.emp.forEach(z => { if (z.mgr === old) z.mgr = name; }); }
        Object.assign(x, data);
        if (oldMgr !== x.mgr) histAdd(db, x.id, 'Reporting change', `Now reports to ${x.mgr === '—' ? 'nobody (top of the org)' : x.mgr}`);
        audit(db, 'People', `Updated employee record of ${name}${old !== name ? ` (was ${old})` : ''}`, x.id);
        msg = `${name} updated`;
      } else {
        if (empId === nextId) db.seq.emp++;
        db.emp.push({ id: empId, ...data });
        histAdd(db, empId, 'Joined', `${data.des} · ${data.dep} · ${data.loc}`, data.doj || TODAY);
        audit(db, 'People', `Added employee ${name}`, empId);
        msg = `${name} added as ${empId}`;
      }
      files.forEach(file => {
        const did = 'D' + (++db.seq.doc);
        DOCFILES[did] = { url: URL.createObjectURL(file), name: file.name };
        db.docs.unshift({ id: did, emp: name, cat: d.docCat, title: file.name.replace(/\.[^.]+$/, ''), date: TODAY, by: getUser().name, size: sizeLabel(file.size), restricted: RESTRICTED_CATS.includes(d.docCat) });
      });
      if (files.length) audit(db, 'Documents', `Uploaded ${files.length} document${files.length > 1 ? 's' : ''} for ${name}`, e ? e.id : empId);
    });
    toast(msg); nav(e ? `/hr-employees/${e.id}` : '/hr-employees');
  };

  return (
    <form onSubmit={submit}>
      <Link to={e ? `/hr-employees/${e.id}` : '/hr-employees'} className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-ink mb-2"><Icon name="chevron-left" className="w-3.5 h-3.5" />{e ? e.name : 'All employees'}</Link>
      <PageHead title={e ? `Edit employee · ${e.name}` : 'Add employee'} sub={e ? `${e.id} · joined ${fmtDY(e.doj)}` : 'Creates the HR record. A login can be sent from Users & access.'}>
        <Link to={e ? `/hr-employees/${e.id}` : '/hr-employees'} className="btn btn-s">Cancel</Link>
        <button type="submit" className="btn btn-p"><Icon name={e ? 'check' : 'user-plus'} />{e ? 'Save changes' : 'Add employee'}</button>
      </PageHead>
      <div className="grid xl:grid-cols-[1fr_340px] gap-3 items-start">
        <div className="flex flex-col gap-3 min-w-0">
          <Card title="Job">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field name="name" label="Full name" req value={v.name} />
              {e ? <Field name="empIdShow" label="Employee ID" value={e.id} readOnly hint="The ID cannot change after the record is created" /> : <Field name="empId" label="Employee ID" req value={nextId} ph="BV-1054" hint="Suggested next free ID" />}
              <Field name="des" label="Role" req value={v.des} ph="e.g. Sales Executive" />
              <Field name="dep" label="Department" type="select" req options={DEPTS} value={v.dep || 'Sales'} />
              <Field name="mgr" label="Reports to" type="select" options={['—', ...mgrOptions(e)]} value={v.mgr || 'Sanjay Rao'} hint="People who report to this employee are not offered, so the hierarchy cannot loop" />
              <Field name="loc" label="Location" type="select" options={LOCS} value={v.loc || 'Hyderabad'} />
              <Field name="doj" label="Joining date" type="date" req value={v.doj || TODAY} />
              <Field name="st" label="Status" type="select" options={EMP_STATUS} value={v.st || 'Probation'} />
              <Field name="etype" label="Employment type" type="select" options={EMP_TYPES} value={v.type || 'Full-time'} />
              <Field name="grade" label="Grade" type="select" options={GRADE_LIST} value={v.grade || 'E2'} />
              <Field name="shift" label="Shift" type="select" options={db.shifts.map(s => [s.id, `${s.name} · ${s.start}–${s.end}`])} value={v.shift || defaultShift(v)} />
              <Field name="ctc" label="Annual CTC (₹)" type="number" min={0} step={1000} value={v.ctc || ''} hint="Used to build the salary structure for payroll" />
            </div>
          </Card>
          <Card title="Contact and emergency">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field name="email" label="Work email" type="email" value={v.email} ph="name@yourcompany.in" />
              <Field name="phone" label="Mobile" type="tel" value={v.phone} ph="+91 " />
              <Field name="ec" label="Emergency contact" value={v.ec} ph="Name and relation" />
              <Field name="ecPhone" label="Emergency phone" type="tel" value={v.ecPhone} ph="+91 " />
            </div>
          </Card>
          <Card title="Bank and statutory · restricted" sub="Visible to HR, Admin and the employee only">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field name="bank" label="Bank account" value={v.bank} />
              <Field name="ifsc" label="IFSC" value={v.ifsc} />
              <Field name="pan" label="PAN" value={v.pan} />
              <Field name="uan" label="UAN (PF)" value={v.uan} />
            </div>
          </Card>
        </div>
        <Card title="Documents" sub={e ? `${docs.length} on file` : 'Offer letter, ID proof, certificates'}>
          {docs.length ? <ul className="divide-y divide-line -mt-1 mb-3">{docs.map(x => <li key={x.id} className="flex items-center gap-2.5 py-2"><Icon name={x.restricted ? 'file-lock' : 'file-text'} className="w-4 h-4 text-muted" /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold truncate">{x.title}</div><div className="text-[11px] text-muted">{x.cat} · {fmtDY(x.date)}</div></div></li>)}</ul> : null}
          <div className="flex flex-col gap-3">
            <Field name="docCat" label="Category" type="select" options={DOC_CATS.filter(c => c !== 'Company policies')} value="Offer & appointment" />
            <div><label htmlFor="m-docs" className="block text-[12px] font-medium mb-1">Add files</label><input id="m-docs" name="docs" type="file" multiple className="field !h-9" /><p className="text-[11px] text-muted mt-1">Identity and payslip documents are restricted to HR, Admin and the employee</p></div>
          </div>
        </Card>
      </div>
    </form>
  );
}
