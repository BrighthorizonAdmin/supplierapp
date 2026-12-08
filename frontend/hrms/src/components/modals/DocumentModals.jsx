import { useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getDB, getUser, update, audit, notify } from '../../store/store.js';
import { empNames, empByName, inScope } from '../../utils/hr.js';
import { OFFER_DEFAULTS, offerLetterHTML, openLetter, durationLabel } from '../../utils/letters.js';
import { ANN_CATS, DEPTS, DOC_CATS, TODAY } from '../../data/constants.js';
import { toast } from '../../utils/ui.js';
import { DOCFILES, RESTRICTED_CATS, sizeLabel } from '../../utils/docs.js';

export function UploadDocModal({ emp = 'Priya Sharma' }) {
  const onSubmit = d => {
    const f = d.file; if (!f || !f.name) { toast('Choose a file'); return false; }
    const title = (d.title || '').trim() || f.name, cat = d.emp === 'All' ? 'Company policies' : d.cat;
    update(db => {
      const id = 'D' + (++db.seq.doc); DOCFILES[id] = { url: URL.createObjectURL(f), name: f.name };
      db.docs.unshift({ id, emp: d.emp, cat, title, date: TODAY, by: getUser().name, size: sizeLabel(f.size), restricted: RESTRICTED_CATS.includes(cat), ...(d.expiry ? { expiry: d.expiry } : {}) });
      audit(db, 'Documents', `Uploaded "${title}" for ${d.emp === 'All' ? 'everyone' : d.emp}`, id);
    });
    return `${title} uploaded`;
  };
  return (
    <Modal title="Upload document" sub="Identity and tax documents are restricted to HR, Admin and the employee." submit="Upload" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="emp" label="Employee" type="select" req span options={[['All', 'Everyone (company policy)'], ...[...new Set([...empNames(), ...(emp === 'All' ? [] : [emp])])].map(n => [n, n])]} value={emp} />
        <Field name="cat" label="Category" type="select" options={DOC_CATS} />
        <Field name="title" label="Document name" ph="Leave blank to use the file name" />
        <Field name="file" label="File" type="file" req span hint="In this mockup the file stays downloadable until the page is reloaded" />
        <Field name="expiry" label="Expiry date" type="date" hint="Optional. HR and the employee are reminded 30 days before." />
      </FieldGrid>
    </Modal>
  );
}

export function DocVersionModal({ id }) {
  const doc = getDB().docs.find(x => x.id === id);
  const onSubmit = d => {
    if (!d.file || !d.file.size) { toast('Choose a file'); return false; }
    const ver = update(db => {
      const x = db.docs.find(z => z.id === id); x.ver = (x.ver || 1) + 1; x.date = TODAY; x.by = getUser().name;
      DOCFILES[x.id] = { url: URL.createObjectURL(d.file), name: d.file.name }; db.acks[x.id] = [];
      notify(db, 'book-open', `New version of ${x.title}. Please read and acknowledge.`); audit(db, 'Documents', `Published v${x.ver} of "${x.title}"${d.note ? ': ' + d.note : ''}`, x.id);
      return x.ver;
    });
    return `Version ${ver} published`;
  };
  return (
    <Modal title={`New version · ${doc.title}`} sub="Everyone is asked to acknowledge the new version." submit="Publish version" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="file" label="File" type="file" req span />
        <Field name="note" label="What changed" span />
      </FieldGrid>
    </Modal>
  );
}

export function AnnouncementModal() {
  const onSubmit = d => {
    const me = getUser().name;
    update(db => { const id = 'A' + (++db.seq.ann); db.ann.unshift({ id, title: d.title, cat: d.cat, aud: d.aud, body: d.body, by: me, date: TODAY, pinned: d.pinned === 'yes', reads: [me] }); notify(db, 'megaphone', `Announcement: ${d.title}`); audit(db, 'Announcements', `Published "${d.title}" to ${d.aud}`, id); });
    return 'Announcement published';
  };
  return (
    <Modal title="New announcement" sub="Everyone in the audience is notified in the app." submit="Publish" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="title" label="Title" req span />
        <Field name="cat" label="Category" type="select" options={Object.keys(ANN_CATS)} />
        <Field name="aud" label="Audience" type="select" options={['All company', ...DEPTS]} />
        <Field name="body" label="Message" type="textarea" req span />
        <Field name="pinned" label="Pin to the top" type="select" options={[['no', 'No'], ['yes', 'Yes']]} />
      </FieldGrid>
    </Modal>
  );
}

// Templates > Internship offer letter: name, start and end date are enough; the rest is prefilled and editable.
// When the name matches an employee the letter is also filed under their Offer & appointment documents.
export function OfferLetterModal({ name = '' }) {
  const [start, setStart] = useState(''), [end, setEnd] = useState('');
  const dur = start && end && end > start ? durationLabel(start, end) : '';
  const onSubmit = d => {
    const nm = (d.name || '').trim().replace(/\s+/g, ' ');
    if (!nm) { toast('Enter the candidate name'); return false; }
    if (!d.start || !d.end) { toast('Choose the start and end dates'); return false; }
    if (d.end <= d.start) { toast('The end date must be after the start date'); return false; }
    const now = new Date(), issued = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; // the real date, not the mockup's fixed TODAY
    const data = { ...OFFER_DEFAULTS, ...Object.fromEntries(Object.entries(d).filter(([, v]) => String(v).trim() !== '')), name: nm, issued };
    const html = offerLetterHTML(data), file = `Offer letter - ${nm}.html`;
    const url = openLetter(html, file);
    const emp = empByName(nm), filed = !!emp && inScope(nm);
    update(db => {
      if (filed) {
        const id = 'D' + (++db.seq.doc); DOCFILES[id] = { url, name: file };
        db.docs.unshift({ id, emp: nm, cat: 'Offer & appointment', title: `Offer letter · ${data.position}`, date: TODAY, by: getUser().name, size: sizeLabel(html.length), restricted: false });
        audit(db, 'Documents', `Generated offer letter for ${nm} (${data.start} to ${data.end})`, id);
      } else audit(db, 'Documents', `Generated offer letter for ${nm} (${data.start} to ${data.end})`);
    });
    return filed ? `Offer letter generated and saved to ${nm}'s documents` : 'Offer letter generated';
  };
  return (
    <Modal wide title="Generate offer letter" sub="Enter the name and internship dates. The letter opens in a new tab to print or save as PDF." submit="Generate letter" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Candidate name" req span value={name} ph="Full name, e.g. Deepika Reddi" hint="If this matches an employee, the letter is also saved to their documents." />
        <Field name="start" label="Start date" type="date" req onChange={e => setStart(e.target.value)} />
        <Field name="end" label="End date" type="date" req min={start || undefined} onChange={e => setEnd(e.target.value)} hint={dur ? `Internship duration: ${dur}` : start && end ? 'End date must be after the start date' : ''} />
      </FieldGrid>
      <details className="mt-4 group">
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
