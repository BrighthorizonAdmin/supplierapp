import { useEffect, useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getDB, getUser, getRole } from '../../store/store.js';
import { employeesApi, announcementsApi, policiesApi, documentsApi, docRequestsApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { fmtD } from '../../utils/format.js';
import { submit } from '../../utils/act.js';
import { ANN_CATS, DEPTS, DOC_CATS, TODAY } from '../../data/constants.js';
import { toast } from '../../utils/ui.js';
import { OFFER_DEFAULTS, offerLetterHTML, openLetter, durationLabel } from '../../utils/letters.js';

// POST /api/employees/:id/documents (multipart: file, cat, title, expiry). HR and Admin for anyone, an employee for themselves.
// "Everyone" publishes a company policy (POST /api/policies): everyone is asked to acknowledge it.
// HR-032: HR asks one employee for a document; they are notified and upload it against the request
export function DocRequestModal({ onDone }) {
  const people = getDB().emp.filter(e => e.st !== 'Exited');
  const onSubmit = d => submit(() => docRequestsApi.create(d.emp, { cat: d.cat, title: (d.title || '').trim(), due: d.due || '', note: (d.note || '').trim() })).then(m => { if (onDone) onDone(); return m; });
  return (
    <Modal title="Request a document" sub="The employee is notified and uploads it from Documents. Overdue requests are reminded daily." submit="Send request" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="emp" label="Employee" type="select" req span options={people.map(e => [e.id, `${e.name} (${e.id})`])} />
        <Field name="cat" label="Category" type="select" options={DOC_CATS.filter(c => c !== 'Company policies')} />
        <Field name="title" label="Document needed" req ph="e.g. Updated PAN card" />
        <Field name="due" label="Due by" type="date" min={TODAY} />
        <Field name="note" label="Note for the employee" type="textarea" span />
      </FieldGrid>
    </Modal>
  );
}

export function UploadDocModal({ emp, req: dr, onDone }) {
  const db = getDB(), me = getUser().name, hr = getRole() === 'admin' || getRole() === 'hr';
  if (dr) {
    // uploading against a document request: employee, category and name come from the request
    const onSub = d => {
      const f = d.file; if (!f || !f.name) { toast('Choose a file'); return false; }
      const fd = new FormData(); fd.append('file', f); fd.append('requestId', dr.id); if (d.expiry) fd.append('expiry', d.expiry);
      return submit(() => employeesApi.uploadDocument(dr.employeeId, fd), { reload: ['core'] }).then(m => { if (onDone) onDone(); return m; });
    };
    return (
      <Modal title={`Upload: ${dr.title}`} sub={`Requested by ${dr.by}${dr.due ? ` · due ${fmtD(dr.due)}` : ''} · ${dr.cat}`} submit="Upload" onSubmit={onSub}>
        <FieldGrid>
          {dr.note ? <div className="col-span-2 text-[12.5px] rounded-[10px] t-neu p-3">{dr.note}</div> : null}
          <Field name="file" label="File" type="file" req span hint="PDF, JPG or PNG. Stored on the server." />
          <Field name="expiry" label="Expiry date" type="date" hint="Optional" />
        </FieldGrid>
      </Modal>
    );
  }
  const people = hr ? db.emp.filter(e => e.st !== 'Exited') : db.emp.filter(e => e.name === me);
  const onSubmit = d => {
    const f = d.file; if (!f || !f.name) { toast('Choose a file'); return false; }
    if (d.emp === 'All') { const fd = new FormData(); fd.append('file', f); fd.append('title', (d.title || '').trim() || f.name.replace(/\.[^.]+$/, '')); return submit(() => policiesApi.create(fd), { reload: ['policies'] }); }
    if (d.cat === 'Company policies') { toast('Company policies are for everyone: choose “Everyone” as the employee.'); return false; }
    const fd = new FormData(); fd.append('file', f); fd.append('cat', d.cat); if ((d.title || '').trim()) fd.append('title', d.title.trim()); if (d.expiry) fd.append('expiry', d.expiry);
    return submit(() => employeesApi.uploadDocument(d.emp, fd), { reload: ['core'] });
  };
  const empId = (people.find(e => e.name === emp) || people[0] || {}).id || '';
  return (
    <Modal title="Upload document" sub="Identity and tax documents are restricted to HR, Admin and the employee." submit="Upload" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="emp" label="Employee" type="select" req span options={[...(hr ? [['All', 'Everyone (company policy)']] : []), ...people.map(e => [e.id, e.name])]} value={empId} />
        <Field name="cat" label="Category" type="select" options={DOC_CATS.filter(c => c !== 'Company policies')} hint="For “Everyone” it is filed as a company policy" />
        <Field name="title" label="Document name" ph="Leave blank to use the file name" />
        <Field name="file" label="File" type="file" req span hint="PDF, JPG or PNG. Stored on the server." />
        <Field name="expiry" label="Expiry date" type="date" hint="Optional. HR sees it 30 days before and can send a reminder." />
      </FieldGrid>
    </Modal>
  );
}

export function DocVersionModal({ id }) {
  const doc = [...getDB().docs, ...getDB().policyDocs].find(x => x.id === id);
  const onSubmit = d => {
    if (!d.file || !d.file.size) { toast('Choose a file'); return false; }
    const fd = new FormData(); fd.append('file', d.file); if (d.note) fd.append('note', d.note);
    // a policy: everyone acknowledges again; a personal document: the old file is kept as a version
    return doc.policy ? submit(() => policiesApi.newVersion(id, fd), { reload: ['policies'] }) : submit(() => documentsApi.replace(id, fd), { reload: ['core'] });
  };
  return (
    <Modal title={`New version · ${doc.title}`} sub={doc.policy ? "Everyone is asked to acknowledge the new version." : "The current file is kept as an older version."} submit="Publish version" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="file" label="File" type="file" req span />
        <Field name="note" label="What changed" span />
      </FieldGrid>
    </Modal>
  );
}

export function AnnouncementModal({ id }) {
  const db = getDB(), x = db.ann.find(z => z.id === id) || {};
  const deps = db.masters && db.masters.departments && db.masters.departments.length ? db.masters.departments : DEPTS;
  const onSubmit = d => {
    const body = { title: d.title, category: d.cat, audience: d.aud, body: d.body };
    if (id) return submit(() => announcementsApi.update(id, body), { reload: ['announcements'] });
    return submit(() => announcementsApi.create({ ...body, pinned: d.pinned === 'yes', notify: d.notify === 'yes' }), { reload: ['announcements'] });
  };
  return (
    <Modal title={id ? 'Edit announcement' : 'New announcement'} sub={id ? 'People who already read it are not notified again.' : 'Everyone in the audience sees it in the app.'} submit={id ? 'Save' : 'Publish'} onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="title" label="Title" req span value={x.title} />
        <Field name="cat" label="Category" type="select" options={Object.keys(ANN_CATS)} value={x.cat || 'General'} />
        <Field name="aud" label="Audience" type="select" options={['All company', ...deps, ...((getDB().masters && getDB().masters.offices) || []).map(o => [`Office: ${o}`, `Office: ${o}`])]} value={x.aud || 'All company'} />
        <Field name="body" label="Message" type="textarea" req span value={x.body} />
        {id ? null : <><Field name="pinned" label="Pin to the top" type="select" options={[['no', 'No'], ['yes', 'Yes']]} />
          <Field name="notify" label="Also email the audience" type="select" options={[['no', 'No'], ['yes', 'Yes']]} hint="Only when email is switched on for the server" /></>}
      </FieldGrid>
    </Modal>
  );
}

// Who in the audience has read an announcement (HR, Admin)
export function AnnReadsModal({ id, title }) {
  const [d, setD] = useState({ loading: true });
  useEffect(() => { announcementsApi.reads(id).then(setD).catch(err => setD({ error: errorText(err) })); }, [id]);
  const L = ({ rows, empty }) => rows.length ? <ul className="flex flex-col gap-1 text-[12.5px] max-h-56 overflow-y-auto scroll-thin">{rows.map(r => <li key={r.employeeId} className="flex justify-between gap-3"><span>{r.name} <span className="text-muted">· {r.department}</span></span>{r.readAt ? <span className="text-muted num">{fmtD(String(r.readAt).slice(0, 10))}</span> : null}</li>)}</ul> : <p className="text-[12.5px] text-muted">{empty}</p>;
  return (
    <Modal title={`Seen by · ${title}`}>
      {d.loading ? <p className="text-[12.5px] text-muted">Loading…</p> : d.error ? <p className="text-[12.5px] x-bad">{d.error}</p> : <>
        <p className="text-[12.5px] mb-3"><b className="font-semibold">{d.seenBy}</b> of {d.audienceSize} people in {d.audience === 'All company' ? 'the company' : d.audience} have read it.</p>
        <div className="grid sm:grid-cols-2 gap-4"><div><div className="text-[11px] font-semibold uppercase tracking-[.06em] text-muted mb-1">Read</div><L rows={d.read} empty="Nobody yet." /></div><div><div className="text-[11px] font-semibold uppercase tracking-[.06em] text-muted mb-1">Not yet</div><L rows={d.notRead} empty="Everyone has read it." /></div></div>
      </>}
    </Modal>
  );
}

// Employees > Documents > Templates > Internship offer letter (Admin, HR, managers).
// Name, start and end date are enough; the rest is prefilled from the standard letter and can be changed.
// The letter opens in a new tab to print or save as PDF (the server stores only PDF, JPG and PNG uploads).
export function OfferLetterModal({ name = '' }) {
  const [start, setStart] = useState(''), [end, setEnd] = useState('');
  const dur = start && end && end > start ? durationLabel(start, end) : '';
  const onSubmit = d => {
    const nm = (d.name || '').trim().replace(/\s+/g, ' ');
    if (!nm) { toast('Enter the candidate name'); return false; }
    if (!d.start || !d.end) { toast('Choose the start and end dates'); return false; }
    if (d.end <= d.start) { toast('The end date must be after the start date'); return false; }
    const now = new Date(), issued = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const data = { ...OFFER_DEFAULTS, ...Object.fromEntries(Object.entries(d).filter(([, v]) => String(v).trim() !== '')), name: nm, issued };
    openLetter(offerLetterHTML(data), `Offer letter - ${nm}.html`);
    return `Offer letter for ${nm} generated`;
  };
  return (
    <Modal wide title="Generate offer letter" sub="Enter the name and internship dates. The letter opens in a new tab to print or save as PDF." submit="Generate letter" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Candidate name" req span value={name} ph="Full name, e.g. Deepika Reddi" />
        <Field name="start" label="Start date" type="date" req onChange={e => setStart(e.target.value)} />
        <Field name="end" label="End date" type="date" req min={start || undefined} onChange={e => setEnd(e.target.value)} hint={dur ? `Internship duration: ${dur}` : start && end ? 'End date must be after the start date' : ''} />
      </FieldGrid>
      <details className="mt-4">
        <summary className="cursor-pointer text-[12.5px] font-medium text-muted hover:text-ink">Letter details (prefilled)</summary>
        <div className="mt-3"><FieldGrid>
          <Field name="position" label="Position" value={OFFER_DEFAULTS.position} />
          <Field name="dept" label="Department" value={OFFER_DEFAULTS.dept} />
          <Field name="reportTo" label="Reporting to" value={OFFER_DEFAULTS.reportTo} />
          <Field name="location" label="Location" value={OFFER_DEFAULTS.location} />
          <Field name="stipend" label="Stipend per month (₹)" type="number" min="0" value={OFFER_DEFAULTS.stipend} />
          <Field name="confirmed" label="Salary after confirmation (₹)" type="number" min="0" value={OFFER_DEFAULTS.confirmed} />
        </FieldGrid></div>
      </details>
    </Modal>
  );
}
