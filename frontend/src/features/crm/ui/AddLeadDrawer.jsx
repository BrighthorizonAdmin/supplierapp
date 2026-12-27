// Buvvas CRM — "Add lead" side panel (mockup ACTN.addLead + dupCheck): checks business name and phone before saving.
import { useEffect, useState } from 'react';
import PhoneCC from './PhoneCC';
import { Drawer, Btn, Note, useToast } from './kit';
import { crmApi, errMsg, isQuietError, phoneOk, phoneChars, PHONE_HINT } from '../crmApi';
import { useCrm } from '../store/CrmStore';
import { CityInput } from './LeadDialogs';

const SRC = ['IndiaMART', 'Meta ads', 'Google Ads', 'WhatsApp', 'Website', 'JustDial', 'Field visit', 'Call list'];

const AddLeadDrawer = ({ onClose, onSaved, meName }) => {
  const toast = useToast();
  const { putOpp } = useCrm();
  const [f, setF] = useState({ name: '', contactName: '', phone: '', city: 'Hyderabad', state: 'Telangana', source: SRC[0], requirement: '' });
  const [dup, setDup] = useState(undefined); // undefined = not checked, null = no match, object = match
  const [busy, setBusy] = useState(false);
  const s = (k) => (e) => setF((x) => ({ ...x, [k]: k === 'phone' ? phoneChars(e.target.value) : e.target.value }));
  const blocked = !!(dup && dup.oppCode); // same business: blocked; similar names only warn

  useEffect(() => {
    const n = f.name.trim(); const p = f.phone.replace(/\D/g, '');
    if (n.length < 4 && p.length < 4) { setDup(n || p ? null : undefined); return undefined; }
    const t = setTimeout(() => crmApi.oppDuplicate({ name: n, phone: p }).then(setDup).catch(() => setDup(null)), 250);
    return () => clearTimeout(t);
  }, [f.name, f.phone]);

  const save = async () => {
    if (!f.name.trim() || !f.phone.trim()) { toast('Enter the business name and phone first'); return; }
    if (!phoneOk(f.phone)) { toast(`Phone: ${PHONE_HINT}`); return; }
    setBusy(true);
    try { const o = await crmApi.createOpp(f); putOpp(o); toast(`Lead saved and assigned to ${meName || 'you'}`); onSaved(o); }
    catch (e) { setBusy(false); if (!isQuietError(e)) toast(errMsg(e)); }
  };

  let box = null;
  if (blocked) {
    box = (
      <Note tone="bad" ic="copy-x">
        <b>This lead already exists</b> and is owned by <b>{dup.owner}</b>.<br />
        <span className="mono">{dup.oppCode}</span> · {dup.name} · {dup.city} · {dup.phone} · {dup.stage}
        <div className="row" style={{ marginTop: 8 }}>
          <Btn t="Notify owner" ic="bell" k="s xs" onClick={() => toast(`${dup.owner} has been told you have an enquiry from this customer`)} />
          <Btn t="Ask manager for access" ic="key-round" k="s xs" onClick={() => toast('Access request sent to your manager')} />
        </div>
      </Note>
    );
  } else if (dup && dup.similar) {
    box = <Note tone="warn" ic="search-check"><b>Similar names exist</b> (not the same business, so you can still save):{dup.similar.map((x) => <div key={x.oppCode} className="sm"><span className="mono">{x.oppCode}</span> · {x.name} · {x.city} · {x.owner}</div>)}</Note>;
  } else if (dup === null) box = <Note tone="good" ic="circle-check">No lead with this business name or phone. You can save this lead.</Note>;
  else box = <Note tone="info" ic="search-check">Type the business name or phone. The app checks for duplicates as you type.</Note>;

  return (
    <Drawer title="Add lead" sub="The app checks phone and business name before saving, so the same customer is never added twice." onClose={onClose}
      foot={<><Btn t="Cancel" k="s" onClick={onClose} /><Btn t="Save lead" ic="check" k="p" disabled={blocked || busy} onClick={save} /></>}>
      <div className="grid" style={{ gap: 12 }}>
        <label className="f"><span>Business name</span><input className="field" placeholder="e.g. Sri Lakshmi Supermarket" value={f.name} onChange={s('name')} autoFocus /></label>
        <div className="grid g2"><label className="f"><span>Contact person</span><input className="field" value={f.contactName} onChange={s('contactName')} /></label><label className="f"><span>Phone</span><PhoneCC id="al-phone" cls="field" value={f.phone} ph="Phone number" onChange={(v) => setF((x) => ({ ...x, phone: v }))} /></label></div>
        <div className="grid g2"><label className="f"><span>City</span><CityInput id="al-city" cls="field" value={f.city} onChange={(v, st) => setF((x) => ({ ...x, city: v, state: st || '' }))} /></label><label className="f"><span>Source</span><select className="field" value={f.source} onChange={s('source')}>{SRC.map((x) => <option key={x}>{x}</option>)}</select></label></div>
        <label className="f"><span>Requirement</span><input className="field" placeholder="e.g. Android POS × 6 + KOT printers" value={f.requirement} onChange={s('requirement')} /></label>
        <div>{box}</div>
      </div>
    </Drawer>
  );
};

export default AddLeadDrawer;
