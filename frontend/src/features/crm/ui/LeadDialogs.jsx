// Buvvas CRM — lead dialogs, ported from the CRM mockup (odSchedDlg, odLostDlg, odMailDlg, odSmsDlg, odImport, odProspectDlg, odContactDlg).
import { useEffect, useState } from 'react';
import { Dlg, OB, Ofr, I, TODAY, Person } from './kit';
import { crmApi, errMsg, isQuietError, phoneOk, emailOk, phoneChars, PHONE_HINT, EMAIL_HINT } from '../crmApi';
import { useCrm } from '../store/CrmStore';

const TPLM = [
  ['Missed call follow-up', 'Sorry we missed your call', 'Hello,\n\nGreetings from Buvvas.\n\nWe tried reaching you about your enquiry. Please reply with a good day and time to talk.\n\nWarm regards,\nBuvvas Sales Team'],
  ['POS catalogue with GST prices', 'Buvvas POS catalogue', 'Hello,\n\nThank you for your enquiry. Our catalogue with GST-inclusive prices is attached.\n\nWarm regards,\nBuvvas Sales Team'],
  ['Demo confirmation', 'Your Buvvas demo is confirmed', 'Hello,\n\nThis confirms the product demo at your store. Our executive will reach on time.\n\nWarm regards,\nBuvvas Sales Team'],
];
export { TPLM };

/* Schedule Activity: Schedule / Schedule & Mark as Done / Done & Schedule Next */
export const SchedDlg = ({ lead, type, edit, onClose, onSave }) => {
  const { M, users } = useCrm();
  const spId = (lead.salesperson && (lead.salesperson._id || lead.salesperson)) || '';
  const [f, setF] = useState({
    type: edit ? edit.type : (type || 'Call'),
    summary: edit ? edit.summary : '',
    due: edit ? String(edit.due).slice(0, 10) : TODAY(),
    assignedTo: edit ? ((edit.assignedTo && (edit.assignedTo._id || edit.assignedTo)) || spId) : spId,
    note: '',
  });
  const s = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const go = (mode) => onSave({ ...f, mode, due: new Date(`${f.due}T09:00:00`).toISOString() }, mode);
  const types = M('Activity Type');
  return (
    <Dlg title="Schedule Activity" onClose={onClose} foot={<>
      <OB t="Schedule" cls="p" onClick={() => go('plan')} />
      <OB t="Schedule & Mark as Done" onClick={() => go('done')} />
      <OB t="Done & Schedule Next" onClick={() => go('next')} />
      <OB t="Cancel" onClick={onClose} />
    </>}>
      <div className="ogrid">
        <div>
          <Ofr label="Activity Type" id="at"><select className="oin" id="od-at" value={f.type} onChange={s('type')}>{[...new Set([...types, f.type])].map((x) => <option key={x}>{x}</option>)}</select></Ofr>
          <Ofr label="Summary" id="as"><input className="oin" id="od-as" value={f.summary} onChange={s('summary')} placeholder="e.g. Discuss proposal" /></Ofr>
        </div>
        <div>
          <Ofr label="Due Date" id="ad"><input className="oin" type="date" id="od-ad" value={f.due} onChange={s('due')} /></Ofr>
          <Ofr label="Assigned to" id="au"><select className="oin" id="od-au" value={f.assignedTo} onChange={s('assignedTo')}><option value="" />{users.map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}</select></Ofr>
        </div>
      </div>
      <textarea className="oin" id="od-an" rows={4} placeholder="Log a note..." style={{ marginTop: 10 }} value={f.note} onChange={s('note')} />
    </Dlg>
  );
};

/* Mark Lost */
export const LostDlg = ({ onClose, onSave, toast }) => {
  const { M } = useCrm();
  const [r, setR] = useState(''); const [m, setM] = useState(''); const [c, setC] = useState(''); const [more, setMore] = useState(false);
  return (
    <Dlg title="Mark Lost" size="sm" onClose={onClose} foot={<>
      <OB t="Mark as Lost" cls="p" onClick={() => (r ? onSave({ reason: r, remarks: m, closingNote: c }) : toast('Lost Reason is required'))} />
      <OB t="Cancel" onClick={onClose} />
    </>}>
      <Ofr label="Lost Reason" id="lr"><select className="oin" id="od-lr" value={r} onChange={(e) => (e.target.value === '__more' ? setMore(true) : setR(e.target.value))}><option value="" />{M('Lost Reasons').map((x) => <option key={x}>{x}</option>)}<option value="__more">Search More...</option></select></Ofr>
      <Ofr label="Remarks" id="lrm"><input className="oin" id="od-lrm" value={m} onChange={(e) => setM(e.target.value)} /></Ofr>
      <div style={{ height: 10 }} />
      {more && <LostReasonSearch onClose={() => setMore(false)} onPick={(x) => { setR(x); setMore(false); }} />}
      <Ofr label="Closing Note" id="lcn"><textarea className="oin" id="od-lcn" rows={4} placeholder="What went wrong?" value={c} onChange={(e) => setC(e.target.value)} /></Ofr>
    </Dlg>
  );
};

/* Convert: a lead is moved to Interested first, then converted */
export const InterestedFirstDlg = ({ stage, onClose, onMove }) => (
  <Dlg title="Move to Interested first" size="sm" nofocus onClose={onClose} foot={<><OB t="Move to Interested & Convert" cls="p" onClick={onMove} /><OB t="Cancel" onClick={onClose} /></>}>
    <p style={{ margin: '0 0 8px' }}>This lead is in <b>{stage}</b>. Only an <b>Interested</b> lead is converted to an opportunity: the customer&apos;s business, decision maker, actual need and timeline are known.</p>
    <p className="ohint" style={{ margin: 0 }}>Move it to Interested and continue to the conversion?</p>
  </Dlg>
);
/* Convert to opportunity (mockup odConvertDlg): convert, or merge with an existing opportunity */
export const ConvertDlg = ({ lead, onClose, onDone, toast }) => {
  const { people, masters } = useCrm();
  const [rows, setRows] = useState(null);
  const [mode, setMode] = useState('convert');
  const [target, setTarget] = useState('');
  const [sp, setSp] = useState((lead.salesperson && (lead.salesperson._id || lead.salesperson)) || '');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    crmApi.convertCandidates(lead._id).then((c) => {
      const r = [...c.opps.map((o) => ({ id: o._id, t: 'Opportunity', code: o.oppCode, created: o.createdAt, name: o.name, contact: o.contactName, email: o.email, stage: o.stage, sp: o.salesperson?.name || '', team: o.salesTeam })),
        ...c.leads.map((x) => ({ id: x._id, t: 'Lead', code: x.leadCode, created: x.createdAt, name: x.name, contact: x.contactName, email: x.email, stage: x.stage, sp: x.salesperson?.name || '', team: '' }))];
      setRows(r);
      const firstOpp = r.find((x) => x.t === 'Opportunity');
      setTarget(firstOpp ? firstOpp.id : ''); setMode(firstOpp ? 'merge' : 'convert');
    }).catch(() => setRows([]));
  }, [lead._id]);
  const team = (masters.salespersonTeams || {})[sp] || '';
  const oppRows = (rows || []).filter((r) => r.t === 'Opportunity');
  const leadRows = (rows || []).filter((r) => r.t === 'Lead');
  const tgt = oppRows.find((r) => r.id === target);
  const merging = mode === 'merge' && !!tgt;
  const go = async () => {
    setBusy(true);
    try {
      const body = { mode: merging ? 'merge' : 'convert', salesperson: sp, mergeInto: merging ? tgt.id : undefined, mergeLeads: mode === 'merge' ? leadRows.map((r) => r.id) : [] };
      const r = await crmApi.convert(lead._id, body);
      onDone(r.opportunity, merging);
    } catch (e) { setBusy(false); if (!isQuietError(e)) toast(errMsg(e)); }
  };
  return (
    <Dlg title="Convert to opportunity" size="lg" nofocus onClose={onClose} foot={<><OB t={merging ? `Merge into ${tgt.code}` : 'Create Opportunity'} cls="p" disabled={busy || !rows} onClick={go} /><OB t="Cancel" onClick={onClose} /></>}>
      <div className="ofr"><label>Conversion Action</label><div className="oradio" style={{ flexDirection: 'column', gap: 4, paddingTop: 5 }}>
        <label><input type="radio" name="od-cvm" checked={mode === 'convert'} onChange={() => setMode('convert')} /> Convert to a new opportunity</label>
        <label><input type="radio" name="od-cvm" checked={mode === 'merge'} disabled={!rows || !rows.length} onChange={() => setMode('merge')} /> Merge with existing opportunities</label>
      </div></div>
      {mode === 'merge' && (
        <p id="od-cvwhat" className="ohint" style={{ margin: '4px 0 8px' }}>
          {tgt ? <>This lead is merged into <b>{tgt.code} · {tgt.name}</b> (pick another below). You will be taken to that opportunity; the lead is listed there under <b>More Info → Merged leads</b>.</> : <>No open opportunity for this customer: a new opportunity is created.</>}
          {leadRows.length > 0 && <> The {leadRows.length} other lead{leadRows.length > 1 ? 's' : ''} below {leadRows.length > 1 ? 'are' : 'is'} archived and linked to it too (click × to leave one out).</>}
        </p>
      )}
      <div className="osec">Assign this opportunity to</div>
      <Ofr label="Salesperson" id="cvsp"><select className="oin" id="od-cvsp" value={sp} disabled={merging} onChange={(e) => setSp(e.target.value)}><option value="" />{people('salesperson', sp).map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}</select></Ofr>
      <Ofr label="Sales Team"><span className="oro" id="od-cvteam">{merging ? `${tgt.team || ''} (kept from ${tgt.code})` : team}</span></Ofr>
      <div className="osec">Opportunities</div>
      <div className="olist" style={{ border: 0 }}><table>
        <thead><tr>{mode === 'merge' && oppRows.length > 0 && <th>Merge into</th>}<th>Created on</th><th>Opportunity</th><th>Type</th><th>Contact Name</th><th>Email</th><th>Stage</th><th>Salesperson</th><th>Sales Team</th><th /></tr></thead>
        <tbody>{rows === null ? <tr><td colSpan={10} className="muted">Loading…</td></tr> : rows.length ? rows.map((r) => (
          <tr key={r.id} style={{ cursor: 'default' }}>
            {mode === 'merge' && oppRows.length > 0 && <td>{r.t === 'Opportunity' && <input type="radio" name="od-cvt" aria-label={`Merge into ${r.code}`} checked={target === r.id} onChange={() => setTarget(r.id)} />}</td>}
            <td>{new Date(r.created).toLocaleDateString('en-GB')}</td><td>{r.name}<div className="mono sm muted">{r.code}</div></td><td>{r.t}</td><td>{r.contact}</td><td>{r.email}</td><td>{r.stage}</td><td>{r.sp ? <Person n={r.sp} /> : ''}</td><td>{r.team || (masters.salespersonTeams || {})[r.sp] || ''}</td>
            <td><button type="button" className="oib" title="Leave out of the merge" aria-label={`Remove ${r.name}`} onClick={() => { setRows((x) => x.filter((y) => y.id !== r.id)); if (target === r.id) setTarget((oppRows.find((y) => y.id !== r.id) || {}).id || ''); }}><I n="x" /></button></td></tr>
        )) : <tr><td colSpan={10} className="muted">No existing leads or opportunities for this customer.</td></tr>}</tbody>
      </table></div>
    </Dlg>
  );
};

/* Compose Email / Send SMS Text Message (saved to the lead's timeline) */
export const MailDlg = ({ lead, onClose, onSend, toast }) => {
  const [sub, setSub] = useState('Your enquiry with Buvvas');
  const [body, setBody] = useState('');
  return (
    <Dlg title="Compose Email" size="lg" onClose={onClose} foot={<>
      <OB t="Send" cls="p" onClick={() => (body.trim() ? onSend({ kind: 'mail', subject: sub, text: body }) : toast('Write a message first'))} />
      <OB t="Discard" onClick={onClose} />
    </>}>
      <Ofr label="Recipients"><span className="oro">Followers of the document and</span>{lead.email && <span className="otag">{lead.contactName || lead.name} &lt;{lead.email}&gt;</span>}</Ofr>
      <Ofr label="Subject" id="ms"><input className="oin" id="od-ms" value={sub} onChange={(e) => setSub(e.target.value)} /></Ofr>
      <textarea className="oin" id="od-mb" rows={9} style={{ marginTop: 10 }} placeholder="Write your message..." value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="row" style={{ marginTop: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <label className="row sm" htmlFor="od-mt">Load template <select className="oin" id="od-mt" style={{ width: 220 }} defaultValue="" onChange={(e) => { const x = TPLM[+e.target.value]; if (x) { setSub(x[1]); setBody(x[2]); } }}><option value="" />{TPLM.map((x, i) => <option key={x[0]} value={i}>{x[0]}</option>)}</select></label>
      </div>
      {!lead.email && <p className="ohint">This lead has no email address yet. Add it in the Contact section first.</p>}
    </Dlg>
  );
};
export const SmsDlg = ({ lead, onClose, onSend, toast }) => {
  const [b, setB] = useState('');
  return (
    <Dlg title="Send SMS Text Message" size="sm" onClose={onClose} foot={<><OB t="Send SMS" cls="p" onClick={() => (b.trim() ? onSend({ kind: 'sms', text: b }) : toast('Write a message first'))} /><OB t="Close" onClick={onClose} /></>}>
      <Ofr label="Recipients"><span className="otag">{lead.contactName || lead.name} {lead.phone}</span></Ofr>
      <textarea className="oin" id="od-sb" rows={5} maxLength={160} style={{ marginTop: 10 }} placeholder="Message (up to 160 characters)" value={b} onChange={(e) => setB(e.target.value)} />
    </Dlg>
  );
};

/* Import Leads (CSV) */
const parseCsv = (text) => {
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
};
const KEY = { lead: 'lead', 'lead name': 'lead', name: 'lead', 'contact name': 'contact', contact: 'contact', email: 'email', phone: 'phone', mobile: 'mobile', city: 'city', state: 'state', source: 'source', campaign: 'campaign', salesperson: 'salesperson', company: 'company', 'company name': 'company', prospect: 'company' };
// sample file (Leads → Actions → Import records → Download sample file): headers + two example rows
const SAMPLE = [
  ['Lead Name (required)', 'Company Name', 'Contact Name', 'Email', 'Phone', 'Mobile', 'City', 'State', 'Source', 'Campaign', 'Salesperson'],
  ['Billing software for 3 stores', 'Sai Ganesh Traders', 'Ravi Kumar', 'ravi@saiganesh.example', '+91 98480 12345', '', 'Hyderabad', 'Telangana', 'IndiaMART', 'Diwali offer', ''],
  ['POS printers enquiry', 'Green Basket Organics', 'Anitha Rao', 'anitha@greenbasket.example', '', '9000012345', 'Vijayawada', 'Andhra Pradesh', 'Website', '', ''],
];
const downloadSample = () => {
  const csv = SAMPLE.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = 'leads-import-sample.csv'; document.body.appendChild(a); a.click(); a.remove();
};
export const ImportDlg = ({ onClose, onImport, toast }) => {
  const [rows, setRows] = useState(null);
  const [file, setFile] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null); // result of the last import (shown with the skipped rows)
  const read = (f) => {
    if (!f) return;
    if (!/\.csv$/i.test(f.name)) { toast('Save the Excel file as CSV, then upload it'); return; }
    const r = new FileReader();
    r.onload = () => {
      const t = parseCsv(String(r.result).replace(/^\ufeff/, ''));
      if (t.length < 2) { toast('The file has no rows'); return; }
      const head = t[0].map((h) => KEY[h.trim().toLowerCase().replace(/\s*\(.*\)\s*$/, '')] || '');
      if (!head.includes('lead')) { toast('The file needs a "Lead Name" column. Download the sample file to see the format'); return; }
      setRows(t.slice(1).map((c) => Object.fromEntries(head.map((k, i) => [k, (c[i] || '').trim()]).filter(([k]) => k))));
      setFile(f.name); setRes(null);
    };
    r.readAsText(f);
  };
  const go = async () => { setBusy(true); const r = await onImport(rows); setBusy(false); if (r && r.skipped) { setRes(r); setRows(null); setFile(''); } };
  return (
    <Dlg title="Import Leads" size="sm" onClose={onClose} foot={<><OB t={rows ? `Import ${rows.length} row${rows.length === 1 ? '' : 's'}` : 'Import'} cls="p" disabled={!rows || busy} onClick={go} /><OB t={res ? 'Close' : 'Cancel'} onClick={onClose} /></>}>
      <p style={{ marginTop: 0 }}>Upload an Excel (saved as CSV) or CSV file. Columns: <b>Lead Name</b> (required), Company Name, Contact Name, Email, Phone, Mobile, City, State, Source, Campaign, Salesperson.</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="obtn s" id="od-impsample" onClick={downloadSample}><I n="download" />Download sample file</button>
        <label className="obtn s" style={{ position: 'relative', cursor: 'pointer' }}><I n="upload" />{file || 'Upload File'}<input type="file" accept=".csv" style={{ position: 'absolute', inset: 0, opacity: 0 }} aria-label="Upload file" onChange={(e) => { read(e.target.files[0]); e.target.value = ''; }} /></label>
      </div>
      <p className="ohint" style={{ marginTop: 12 }}>Phone and email are checked: letters in a phone or a wrong email skip the row, and a phone or email that is already on a lead is skipped as a duplicate. A <b>Company Name</b> is linked to the Prospect master (created there if new), and new cities join the City master.</p>
      {res && <div id="od-impres" className="sm" style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: 'rgba(255,193,7,.12)', maxHeight: 160, overflow: 'auto' }}><b>{res.created} imported, {res.skipped} skipped:</b>{(res.reasons || []).map((x) => <div key={x}>{x}</div>)}</div>}
    </Dlg>
  );
};

/* Create Contact (inside Create Prospect) */
const CD = {
  Contact: 'Use this to organize the contact details of employees of a given company (e.g. CEO, CFO, ...).',
  'Invoice Address': 'Preferred address for all invoices. Selected by default when you invoice an order that belongs to this company.',
  'Delivery Address': 'Preferred address for all deliveries. Selected by default when you deliver an order that belongs to this company.',
  'Follow-up Address': 'Preferred address for follow-up reports. Selected by default when you send reminders about overdue invoices.',
  'Other Address': 'Other address for the company (e.g. subsidiary, ...)',
};
const ContactDlg = ({ edit, onClose, onSave, onRemove, toast }) => {
  const { M } = useCrm();
  const E = { kind: 'Contact', name: '', purpose: '', title: '', job: '', email: '', phone: '', mobile: '', street: '', city: '', zip: '', state: '', notes: '', gift: '', isDefault: false };
  // an old contact saved before the address parts existed: its joined address goes into Street so nothing is lost
  const [c, setC] = useState(edit ? { ...E, ...edit, street: edit.street || (!edit.city && !edit.zip && !edit.state ? edit.address || '' : '') } : E);
  const s = (k) => (e) => setC((x) => ({ ...x, [k]: e.target.value }));
  const sp = (k) => (e) => setC((x) => ({ ...x, [k]: phoneChars(e.target.value) }));
  const save = (more) => {
    if (!c.name.trim()) { toast('Enter the contact name'); return; }
    if (!emailOk(c.email)) { toast(`Email: ${EMAIL_HINT}`); return; }
    if (!phoneOk(c.phone) || !phoneOk(c.mobile)) { toast(`Phone / Mobile: ${PHONE_HINT}`); return; }
    const { license, ...rest } = c; // License is no longer used on contacts
    onSave({ ...rest, name: c.name.trim(), address: [c.street, c.city, c.zip, c.state].filter(Boolean).join(', '), gift: addr ? '' : c.gift, isDefault: !addr && !!c.isDefault }, more);
    if (more) setC(E);
  };
  const addr = c.kind !== 'Contact';
  return (
    <Dlg title={edit ? `Edit Contact · ${edit.name}` : 'Create Contact'} size="lg" z={3} nofocus onClose={onClose} foot={<><OB t="Save & Close" cls="p" onClick={() => save(false)} />{!edit && <OB t="Save & New" cls="p" onClick={() => save(true)} />}{edit && onRemove && <OB t="Remove contact" onClick={onRemove} />}<OB t="Discard" onClick={onClose} /></>}>
      <div className="oradio">{Object.keys(CD).map((k) => <label key={k}><input type="radio" name="od-ck" checked={c.kind === k} onChange={() => setC((x) => ({ ...x, kind: k }))} /> {k}</label>)}</div>
      <p className="ohint" style={{ borderBottom: '1px solid #dee2e6', paddingBottom: 10 }}>{CD[c.kind]}</p>
      <div className="ogrid">
        <div>
          <Ofr label="Contact Name"><input className="oin" value={c.name} onChange={s('name')} /></Ofr>
          <Ofr label="Contact Purpose"><input className="oin" value={c.purpose} onChange={s('purpose')} /></Ofr>
          {!addr && <>
            <Ofr label="Title"><select className="oin" value={c.title} onChange={s('title')}><option value="">e.g. Mr.</option>{M('Title').map((t) => <option key={t}>{t}</option>)}</select></Ofr>
            <Ofr label="Job Position"><input className="oin" value={c.job} onChange={s('job')} placeholder="e.g. Sales Director" /></Ofr>
          </>}
          {addr && <Ofr label="Address"><div style={{ display: 'flex', flexDirection: 'column', gap: 2, width: '100%' }}><input className="oin" placeholder="Street..." value={c.street} onChange={s('street')} /><div className="row" style={{ gap: 6 }}><CityInput id="od-ccity" style={{ flex: '1.6 1 0', minWidth: 0 }} value={c.city} onChange={(v, st) => setC((x) => ({ ...x, city: v, state: st || x.state }))} /><input className="oin" placeholder="ZIP" value={c.zip} onChange={s('zip')} /><input className="oin" placeholder="State" value={c.state} onChange={s('state')} /></div></div></Ofr>}
        </div>
        <div>
          <Ofr label="Email"><input className="oin" id="od-cem" type="email" value={c.email} onChange={s('email')} placeholder="name@company.com" aria-invalid={!emailOk(c.email)} style={emailOk(c.email) ? undefined : { boxShadow: 'inset 0 -2px 0 var(--bad)' }} /></Ofr>
          <Ofr label="Phone"><input className="oin" id="od-cph" inputMode="tel" value={c.phone} onChange={sp('phone')} /></Ofr>
          <Ofr label="Mobile"><input className="oin" id="od-cmo" inputMode="tel" value={c.mobile} onChange={sp('mobile')} /></Ofr>
          {!addr && <Ofr label="Default contact"><label className="row sm" style={{ gap: 6 }}><input type="checkbox" id="od-cdef" style={{ accentColor: 'var(--acc)' }} checked={!!c.isDefault} onChange={(e) => setC((x) => ({ ...x, isDefault: e.target.checked }))} />Fills the Contact section of a lead</label></Ofr>}
        </div>
      </div>
      <textarea className="oin" rows={2} placeholder="Internal notes..." style={{ marginTop: 8 }} value={c.notes} onChange={s('notes')} />
      {!addr && <div className="octc"><Ofr label="Type of gift"><input className="oin" value={c.gift} onChange={s('gift')} /></Ofr></div>}
    </Dlg>
  );
};

/* City box: pick from the City master (its state fills automatically) or type a new city, which is added to the master on save */
export const CityInput = ({ id, value, onChange, style }) => {
  const { M, masters } = useCrm();
  const cs = masters.cityState || {};
  return (
    <>
      <input className="oin" id={id} list={`${id}-l`} placeholder="City" value={value || ''} style={style} autoComplete="off"
        onChange={(e) => { const v = e.target.value; const hit = M('City').find((c) => c.toLowerCase() === v.trim().toLowerCase()); onChange(hit || v, hit ? cs[hit] : ''); }} />
      <datalist id={`${id}-l`}>{M('City').map((c) => <option key={c} value={c}>{cs[c] || ''}</option>)}</datalist>
    </>
  );
};

/* Create Prospect / Create Lead Referred By (External Contacts) — same window as the mockup.
 * Removed on request: Customer Rank, Sub Account, Unique Number, License and the product-line ticks (old values stay in the database).
 * BA Code is shown as CUID Code. A new prospect being typed is kept in this browser until it is saved, so a page refresh loses nothing. */
const DRAFT = (t) => `crm.prospectDraft.${t || 'prospect'}`;
const BLANK = {
  type: 'Company', name: '', company: '', street: '', street2: '', city: '', pin: '', state: '', country: 'India', baCode: '', purpose: '',
  gstTreatment: '', gstin: '', pan: '', title: '', job: '', landline: '', phone: '', email: '', website: '', grade: '', productLines: [], tags: '', invoiceBranch: '',
  salesperson: '', paymentTerms: '', priceList: 'Retail', notes: '', about: '', stores: '', turnover: '', established: '', employees: '', swCurrent: '', swPast: '',
  msmeStatus: '', msmeType: 'Small', msmeNo: '', contacts: [], active: true,
};
export const ProspectDlg = ({ target, prospect, prefill, onClose, onSave, toast }) => {
  const { M, people, activePros } = useCrm();
  const p0 = prospect || {};
  const isNew = !prospect;
  const [restored, setRestored] = useState(false);
  const [f, setF] = useState(() => {
    if (isNew) {
      try { const d = JSON.parse(localStorage.getItem(DRAFT(target)) || 'null'); if (d && (d.name || d.phone || d.email || (d.contacts || []).length)) { setTimeout(() => setRestored(true)); return { ...BLANK, ...d }; } } catch { /* ignore a broken draft */ }
      return { ...BLANK, ...(prefill || {}) };
    }
    return { ...BLANK, ...p0, company: (p0.company && (p0.company._id || p0.company)) || '', salesperson: (p0.salesperson && (p0.salesperson._id || p0.salesperson)) || '', active: p0.active !== false };
  });
  const [tab, setTab] = useState('c');
  const [cdlg, setCdlg] = useState(null); // { i } = edit contact i, {} = new contact
  const [nameErr, setNameErr] = useState(false);
  const [chk, setChk] = useState({ dup: null, similar: [] });
  const [busy, setBusy] = useState(false);
  // keep what is typed (new prospects only)
  useEffect(() => {
    if (!isNew) return undefined;
    const t = setTimeout(() => { try { localStorage.setItem(DRAFT(target), JSON.stringify(f)); } catch { /* storage full */ } }, 300);
    return () => clearTimeout(t);
  }, [f, isNew, target]);
  // live duplicate check: same name / mobile / email / GSTIN is blocked, look-alike names are only shown
  useEffect(() => {
    const t = setTimeout(() => {
      if (!f.name.trim() && !f.phone && !f.email && !f.gstin && !f.landline) { setChk({ dup: null, similar: [] }); return; }
      crmApi.checkProspect({ name: f.name, type: f.type, company: f.company, phone: f.phone, landline: f.landline, email: f.email, gstin: f.gstin, id: p0._id }).then(setChk).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [f.name, f.type, f.company, f.phone, f.landline, f.email, f.gstin, p0._id]);
  const s = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const sp = (k) => (e) => setF((x) => ({ ...x, [k]: phoneChars(e.target.value) }));
  const ind = f.type === 'Individual';
  const title = prospect ? `Edit ${prospect.code || 'Prospect'}` : target === 'referred' ? 'Create Lead Referred By (External Contacts)' : 'Create Prospect';
  const r = (label, ctl, o) => <Ofr label={label} {...(o || {})}>{ctl}</Ofr>;
  const inp = (k, ph, o) => <input className="oin" id={`od-p-${k}`} value={f[k] || ''} onChange={s(k)} placeholder={ph || ''} {...(o || {})} />;
  const bad = (ok) => (ok ? undefined : { boxShadow: 'inset 0 -2px 0 var(--bad)' });
  const clearDraft = () => { try { localStorage.removeItem(DRAFT(target)); } catch { /* ignore */ } };
  const save = async () => {
    if (!f.name.trim()) { setNameErr(true); toast('Enter the name'); document.getElementById('od-pn')?.focus(); return; }
    if (!phoneOk(f.phone) || !phoneOk(f.landline)) { toast(`Mobile / Landline: ${PHONE_HINT}`); return; }
    if (!emailOk(f.email)) { toast(`Email: ${EMAIL_HINT}`); return; }
    if (chk.dup) { toast(`Duplicate: ${chk.dup.code} ${chk.dup.name} already has ${chk.dup.why}`); return; }
    setBusy(true);
    const ok = await onSave({ ...f, phone: f.phone || f.landline });
    setBusy(false);
    if (ok && isNew) clearDraft();
  };
  const discard = () => { if (isNew) clearDraft(); onClose(); };
  const setContact = (c, i) => setF((x) => {
    let list = [...x.contacts];
    if (i === undefined) list.push(c); else list[i] = { ...list[i], ...c };
    const at = i === undefined ? list.length - 1 : i;
    if (c.isDefault) list = list.map((y, j) => ({ ...y, isDefault: j === at }));
    return { ...x, contacts: list };
  });
  const TABS = [['c', 'Contacts & Addresses'], ['sp', 'Sales & Purchase'], ['in', 'Internal Notes'], ['ab', 'About Customer'], ['ci', 'Customer Information'], ['sw', 'Software Current/Past'], ['vi', 'Vendor Information']];
  const cos = activePros(f.company).filter((p) => p.type === 'Company' && p._id !== p0._id);
  const stOpts = [...new Set([...M('State'), f.state].filter(Boolean))];
  return (
    <Dlg title={title} size="lg" z={2} nofocus onClose={onClose} foot={<><OB t="Save & Close" cls="p" disabled={busy} onClick={save} /><OB t="Discard" onClick={discard} /></>}>
      {restored && <p className="ohint" style={{ margin: '0 0 8px', color: 'var(--acc)' }}>Your unsaved prospect was kept and is shown again. <a style={{ cursor: 'pointer', textDecoration: 'underline' }} onClick={() => { clearDraft(); setF({ ...BLANK, ...(prefill || {}) }); setRestored(false); }}>Start blank</a></p>}
      {p0.mergedInto && <p className="ohint" style={{ margin: '0 0 8px', color: 'var(--bad)' }}>Merged into {p0.mergedInto.code} {p0.mergedInto.name}. Use that prospect.</p>}
      <div className="oradio" style={{ marginBottom: 6 }}>
        {['Individual', 'Company'].map((t) => <label key={t}><input type="radio" name="od-pt" checked={f.type === t} onChange={() => setF((x) => ({ ...x, type: t }))} /> {t}</label>)}
        {!isNew && <label style={{ marginLeft: 'auto' }}><input type="checkbox" id="od-pactive" checked={f.active !== false} onChange={(e) => setF((x) => ({ ...x, active: e.target.checked }))} /> Active <span className="sm muted">(untick to hide it from every list)</span></label>}
      </div>
      <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
        <div style={{ flex: 1 }}>
          <input className="otitle" id="od-pn" placeholder="e.g. Sai Ganesh Traders" aria-label="Name" aria-invalid={nameErr} value={f.name} onChange={(e) => { setNameErr(false); s('name')(e); }}
            style={nameErr ? { boxShadow: 'inset 0 -2px 0 var(--bad)' } : undefined} />
          {nameErr && <div className="sm" style={{ color: 'var(--bad)', marginTop: 4 }}>Name is required</div>}
          {ind && <div className="oind"><select className="oin" id="od-pco" aria-label="Company Name" value={f.company} onChange={s('company')}><option value="">Company Name...</option>{cos.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select></div>}
        </div>
        <div className="ophoto" title="Upload a photo"><I n="camera" /></div>
      </div>
      {chk.dup && <div id="od-pdup" className="sm" style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: 'rgba(220,53,69,.08)', color: 'var(--bad)' }}><b>Duplicate:</b> {chk.dup.code} {chk.dup.name}{chk.dup.active ? '' : ' (inactive)'} already has {chk.dup.why}. Use that prospect, or merge them in Masters → Prospect.</div>}
      {!chk.dup && chk.similar.length > 0 && <div id="od-psim" className="sm" style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: 'rgba(255,193,7,.12)' }}><b>Similar names already exist:</b> {chk.similar.map((x) => `${x.name}${x.city ? ` (${x.city})` : ''}`).join(', ')}. Check it is not the same customer before saving.</div>}
      <div className="ogrid" style={{ marginTop: 12 }}>
        <div>
          {r('Address', <div style={{ display: 'flex', flexDirection: 'column', gap: 2, width: '100%' }}>{inp('street', 'Street...')}{inp('street2', 'Street 2...')}<div className="row" style={{ gap: 6 }}><CityInput id="od-pcity" style={{ flex: '1.6 1 0', minWidth: 0 }} value={f.city} onChange={(v, st) => setF((x) => ({ ...x, city: v, state: st || x.state }))} />{inp('pin', 'ZIP')}<select className="oin" id="od-pstate" value={f.state} onChange={s('state')}><option value="">State</option>{stOpts.map((x) => <option key={x}>{x}</option>)}</select></div>{inp('country')}
            {f.city && !M('City').some((c) => c.toLowerCase() === f.city.trim().toLowerCase()) && <span className="sm muted">New city: it is added to the City master{f.state ? ` under ${f.state}` : ' (choose its state)'} when you save.</span>}</div>)}
          {r('CUID Code', inp('baCode', 'Customer unique licence number'), { help: 'Customer unique ID. The customer licence number is captured here.' })}
          {ind && r('Contact Purpose', inp('purpose'))}
          {r('GST Treatment', <select className="oin" value={f.gstTreatment} onChange={s('gstTreatment')}><option />{['Registered Business - Regular', 'Registered Business - Composition', 'Unregistered Business', 'Consumer'].map((x) => <option key={x}>{x}</option>)}</select>)}
          {r('Tax ID', inp('gstin', 'e.g. 36AAKCS1209L1Z4'), { help: 'GSTIN' })}
          {r('PAN', inp('pan', 'e.g. ABCTY1234D'))}
        </div>
        <div>
          {ind && <>
            {r('Title', <select className="oin" value={f.title} onChange={s('title')}><option value="">e.g. Mister</option>{M('Title').map((t) => <option key={t}>{t}</option>)}</select>)}
            {r('Job Position', inp('job', 'e.g. Sales Director'))}
          </>}
          {r('Landline', <input className="oin" id="od-p-landline" inputMode="tel" value={f.landline || ''} onChange={sp('landline')} style={bad(phoneOk(f.landline))} />)}
          {r('Mobile', <input className="oin" id="od-p-phone" inputMode="tel" value={f.phone || ''} onChange={sp('phone')} style={bad(phoneOk(f.phone))} />)}
          {r('Email', inp('email', 'name@company.com', { type: 'email', style: bad(emailOk(f.email)) }))}
          {r('Website', inp('website', 'e.g. https://www.example.com'))}
          {r('Grade of customer', <select className="oin" value={f.grade} onChange={s('grade')}><option />{['A', 'B', 'C'].map((x) => <option key={x}>{x}</option>)}</select>)}
          {r('Tags', inp('tags', 'e.g. "B2B", "VIP", "Consulting", ...'))}
          {r('Invoice Branch', <select className="oin" value={f.invoiceBranch} onChange={s('invoiceBranch')}><option />{M('Sales Team').map((t) => <option key={t}>{t}</option>)}</select>)}
        </div>
      </div>
      <div className="oco">
        <div className="otabs">{TABS.map(([k, l]) => <button type="button" key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
        {tab === 'c' && (
          <div className="otabb">
            <div className="opcards">{f.contacts.map((c, i) => (
              <button type="button" className="opcard" key={c._id || i} style={{ textAlign: 'left', cursor: 'pointer' }} title="Click to edit" aria-label={`Edit contact ${c.name}`} onClick={() => setCdlg({ i })}>
                <b>{c.name}</b>{c.kind !== 'Contact' && <> <span className="otag">{c.kind}</span></>}{c.isDefault && <> <span className="otag" style={{ background: 'var(--acc)', color: '#fff' }}>Default</span></>}
                <div className="muted">{c.job || c.address}</div><div className="muted">{c.email}</div><div className="muted">{c.phone || c.mobile}</div>
                <div className="sm" style={{ color: 'var(--acc)', marginTop: 4 }}><I n="pencil" /> Edit</div>
              </button>
            ))}</div>
            <button type="button" className="obtn s" onClick={() => setCdlg({})}>Add</button>
            {f.contacts.some((c) => c.kind === 'Contact' || !c.kind) && !f.contacts.some((c) => c.isDefault) && <p className="ohint" style={{ marginTop: 8 }}>No default contact: the first contact fills the lead. Open a contact and tick <b>Default contact</b> to choose another.</p>}
          </div>
        )}
        {tab === 'sp' && <div className="otabb"><div className="ogrid"><div>{r('Salesperson', <select className="oin" value={f.salesperson} onChange={s('salesperson')}><option value="" />{people('salesperson', f.salesperson).map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}</select>)}{r('Payment Terms', <select className="oin" value={f.paymentTerms} onChange={s('paymentTerms')}><option />{['Immediate', '15 days', '30 days'].map((x) => <option key={x}>{x}</option>)}</select>)}</div><div>{r('Price List', <select className="oin" value={f.priceList} onChange={s('priceList')}>{['Retail', 'Dealer'].map((x) => <option key={x}>{x}</option>)}</select>)}</div></div></div>}
        {tab === 'in' && <div className="otabb"><textarea className="oin" rows={4} placeholder="Internal notes..." value={f.notes} onChange={s('notes')} /></div>}
        {tab === 'ab' && <div className="otabb"><textarea className="oin" rows={4} placeholder="About the customer: business, branches, decision makers..." value={f.about} onChange={s('about')} /></div>}
        {tab === 'ci' && <div className="otabb"><div className="ogrid"><div>{r('Number of Stores', inp('stores'))}{r('Annual Turnover', inp('turnover'))}</div><div>{r('Established In', inp('established'))}{r('Employees', inp('employees'))}</div></div></div>}
        {tab === 'sw' && <div className="otabb"><div className="ogrid"><div>{r('Current Software', inp('swCurrent'))}</div><div>{r('Past Software', inp('swPast'))}</div></div></div>}
        {tab === 'vi' && <div className="otabb"><div className="ogrid"><div>{r('MSME Status', <select className="oin" value={f.msmeStatus} onChange={s('msmeStatus')}><option />{['Registered', 'Not Registered'].map((x) => <option key={x}>{x}</option>)}</select>)}{r('MSME Type', <select className="oin" value={f.msmeType} onChange={s('msmeType')}>{['Small', 'Micro', 'Medium'].map((x) => <option key={x}>{x}</option>)}</select>)}{r('MSME No', inp('msmeNo'))}</div><div>{r('Company Type', <span className="oro">{f.type}</span>)}</div></div></div>}
      </div>
      {cdlg && <ContactDlg toast={toast} edit={cdlg.i !== undefined ? f.contacts[cdlg.i] : null} onClose={() => setCdlg(null)}
        onRemove={cdlg.i !== undefined ? () => { setF((x) => ({ ...x, contacts: x.contacts.filter((_, j) => j !== cdlg.i) })); setCdlg(null); toast('Contact removed. Save the prospect to keep the change'); } : undefined}
        onSave={(c, more) => { setContact(c, cdlg.i); if (!more) { setCdlg(null); toast(cdlg.i !== undefined ? 'Contact updated. Save the prospect to keep the change' : 'Contact added'); } }} />}
    </Dlg>
  );
};

/* Merge prospects (Masters → Prospect): choose which one to keep */
export const MergeProspectsDlg = ({ list, onClose, onMerge }) => {
  const [keep, setKeep] = useState((list[0] || {})._id);
  const [busy, setBusy] = useState(false);
  return (
    <Dlg title="Merge prospects" size="lg" nofocus onClose={onClose} foot={<><OB t="Merge" cls="p" disabled={busy || list.length < 2} onClick={async () => { setBusy(true); await onMerge(keep, list.map((p) => p._id)); setBusy(false); }} /><OB t="Cancel" onClick={onClose} /></>}>
      <p style={{ marginTop: 0 }}>Choose the prospect to <b>keep</b>. Every lead, opportunity, quotation, invoice and linked individual of the others moves to it. Their contacts and any empty fields are copied over, and the others become inactive.</p>
      <div className="olist" style={{ border: 0 }}><table>
        <thead><tr><th>Keep</th><th>ID</th><th>Name</th><th>Type</th><th>City</th><th>Mobile</th><th>Email</th><th>Contacts</th></tr></thead>
        <tbody>{list.map((p) => (
          <tr key={p._id} style={{ cursor: 'pointer' }} onClick={() => setKeep(p._id)}>
            <td><input type="radio" name="od-mpk" aria-label={`Keep ${p.name}`} checked={keep === p._id} onChange={() => setKeep(p._id)} /></td>
            <td className="mono">{p.code}</td><td><b>{p.name}</b></td><td>{p.type}</td><td>{p.city}</td><td>{p.phone}</td><td>{p.email}</td><td>{(p.contacts || []).length}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </Dlg>
  );
};

/* Merge (Leads list > Actions > Merge), as in the requirement document: assign to, then the leads being merged */
export const MergeDlg = ({ leads, onClose, onMerge }) => {
  const { users, M, masters } = useCrm();
  const [rows, setRows] = useState(leads);
  const oldest = [...leads].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))[0];
  const [sp, setSp] = useState((oldest?.salesperson && (oldest.salesperson._id || oldest.salesperson)) || '');
  const [team, setTeam] = useState(oldest?.salesTeam || '');
  return (
    <Dlg title="Merge" size="lg" nofocus onClose={onClose} foot={<><OB t="Merge" cls="p" disabled={rows.length < 2} onClick={() => onMerge({ ids: rows.map((r) => r._id), salesperson: sp, salesTeam: team })} /><OB t="Cancel" onClick={onClose} /></>}>
      <div className="osec">Assign opportunities to</div>
      <Ofr label="Salesperson" id="mgsp"><select className="oin" id="od-mgsp" value={sp} onChange={(e) => { setSp(e.target.value); setTeam((masters.salespersonTeams || {})[e.target.value] || team); }}><option value="" />{users.map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}</select></Ofr>
      <Ofr label="Sales Team" id="mgteam"><select className="oin" id="od-mgteam" value={team} onChange={(e) => setTeam(e.target.value)}><option value="" />{M('Sales Team').map((t) => <option key={t}>{t}</option>)}</select></Ofr>
      <div className="osec">Select leads/opportunities</div>
      <div className="olist" style={{ border: 0 }}><table>
        <thead><tr><th>Created on</th><th>Opportunity</th><th>Type</th><th>Contact Name</th><th>Email</th><th>Stage</th><th>Salesperson</th><th /></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r._id} style={{ cursor: 'default' }}><td>{new Date(r.createdAt).toLocaleDateString('en-GB')}</td><td>{r.name}{r._id === oldest?._id && <span className="otag" style={{ marginLeft: 6 }}>kept</span>}</td><td>Lead</td><td>{r.contactName}</td><td>{r.email}</td><td>{r.stage}</td><td>{r.salesperson?.name ? <Person n={r.salesperson.name} /> : ''}</td>
            <td><button type="button" className="oib" aria-label={`Remove ${r.name}`} onClick={() => setRows((x) => x.filter((y) => y._id !== r._id))}><I n="x" /></button></td></tr>
        ))}</tbody>
      </table></div>
      <p className="ohint" style={{ margin: '8px 0 0' }}>The oldest lead is kept. The others are archived and their history stays on them.</p>
    </Dlg>
  );
};

/* Send email / SMS to several selected leads */
export const BulkMsgDlg = ({ leads, kind, onClose, onSend, toast }) => {
  const em = kind === 'mail';
  const [sub, setSub] = useState('Your enquiry with Buvvas');
  const [body, setBody] = useState('');
  const ok = leads.filter((l) => (em ? l.email : l.phone || l.mobile));
  return (
    <Dlg title={em ? 'Compose Email' : 'Send SMS Text Message'} size={em ? 'lg' : 'sm'} onClose={onClose} foot={<>
      <OB t={em ? 'Send' : 'Send SMS'} cls="p" onClick={() => (body.trim() ? onSend({ kind, subject: sub, text: body }, ok) : toast('Write a message first'))} />
      <OB t={em ? 'Discard' : 'Close'} onClick={onClose} />
    </>}>
      <Ofr label="Recipients">{ok.map((l) => <span key={l._id} className="otag">{l.contactName || l.name}{em ? '' : ` ${l.phone || l.mobile}`}</span>)}</Ofr>
      {em && <Ofr label="Subject" id="bms"><input className="oin" id="od-bms" value={sub} onChange={(e) => setSub(e.target.value)} /></Ofr>}
      <textarea className="oin" rows={em ? 9 : 5} maxLength={em ? undefined : 160} style={{ marginTop: 10 }} placeholder={em ? 'Write your message...' : 'Message (up to 160 characters)'} value={body} onChange={(e) => setBody(e.target.value)} />
      {em && <div className="row" style={{ marginTop: 10, justifyContent: 'flex-end' }}><label className="row sm">Load template <select className="oin" style={{ width: 220 }} defaultValue="" onChange={(e) => { const x = TPLM[+e.target.value]; if (x) { setSub(x[1]); setBody(x[2]); } }}><option value="" />{TPLM.map((x, i) => <option key={x[0]} value={i}>{x[0]}</option>)}</select></label></div>}
      {leads.length > ok.length && <p className="ohint">{leads.length - ok.length} selected lead(s) have no {em ? 'email' : 'phone'} and will be skipped.</p>}
    </Dlg>
  );
};

/* Search: Lost Reason (Search More... in the Mark Lost window) */
export const LostReasonSearch = ({ onClose, onPick }) => {
  const { M } = useCrm();
  const [q, setQ] = useState('');
  const rows = M('Lost Reasons').filter((r) => !q || r.toLowerCase().includes(q.toLowerCase()));
  return (
    <Dlg title="Search: Lost Reason" size="lg" z={3} onClose={onClose} foot={<OB t="Close" cls="p" onClick={onClose} />}>
      <div className="osbar2">
        <span className="oib"><I n="settings" /></span>
        <div className="osb"><I n="search" /><input placeholder="Search..." aria-label="Search lost reasons" value={q} onChange={(e) => setQ(e.target.value)} /><span className="otog"><I n="chevron-down" /></span></div>
        <span className="opg">1-{rows.length} / {rows.length} <span className="oib"><I n="chevron-left" /></span><span className="oib"><I n="chevron-right" /></span></span>
      </div>
      <div className="olist"><table><thead><tr><th>Description</th></tr></thead>
        <tbody>{rows.length ? rows.map((r) => <tr key={r} onClick={() => onPick(r)}><td>{r}</td></tr>) : <tr><td className="muted">No records</td></tr>}</tbody></table></div>
    </Dlg>
  );
};
