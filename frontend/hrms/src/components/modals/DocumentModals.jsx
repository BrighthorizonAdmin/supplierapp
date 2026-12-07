import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { getDB, getUser, update, audit, notify } from '../../store/store.js';
import { empNames } from '../../utils/hr.js';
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
