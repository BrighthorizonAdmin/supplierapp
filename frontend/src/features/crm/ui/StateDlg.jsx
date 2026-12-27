// Buvvas CRM — Masters → State: edit one state (name, GST code, abbreviation).
// Renaming a state also moves its cities, prospects and leads to the new name.
import { useState } from 'react';
import { Dlg, OB, Ofr } from './kit';

const StateDlg = ({ init, onClose, onSave }) => {
  const [f, setF] = useState(init);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const s = (k, filter) => (e) => { const v = filter ? filter(e.target.value) : e.target.value; setF((x) => ({ ...x, [k]: v })); setErr(''); };
  const save = async () => {
    const name = f.name.trim();
    if (!name) { setErr('Enter the state name'); return; }
    if (f.code && !/^\d{2}$/.test(f.code)) { setErr('GST code: 2 digits, e.g. 07'); return; }
    if (f.abbr && !/^[A-Z]{2,3}$/.test(f.abbr)) { setErr('Abbreviation: 2 or 3 letters, e.g. TS'); return; }
    if (init.old && name !== init.old && !window.confirm(`Rename ${init.old} to ${name}? Its cities, prospects and leads move to the new name.`)) return;
    setBusy(true);
    const ok = await onSave({ ...f, name });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dlg title={init.old ? `Edit state · ${init.old}` : 'Add state'} size="sm" onClose={onClose}
      foot={<><OB t={busy ? 'Saving…' : 'Save'} cls="p" disabled={busy} onClick={save} /><OB t="Cancel" onClick={onClose} /></>}>
      <Ofr label="State *"><input className="oin" id="sm-name" value={f.name} autoFocus onChange={s('name')} placeholder="e.g. Telangana" /></Ofr>
      <Ofr label="GST code" help="2 digits from the GST state list, e.g. 36 for Telangana"><input className="oin" id="sm-code" value={f.code} inputMode="numeric" onChange={s('code', (v) => v.replace(/\D/g, '').slice(0, 2))} placeholder="e.g. 36" /></Ofr>
      <Ofr label="Abbreviation"><input className="oin" id="sm-abbr" value={f.abbr} onChange={s('abbr', (v) => v.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 3))} placeholder="e.g. TS" /></Ofr>
      {err && <p className="sm" style={{ color: 'var(--bad)', margin: '8px 0 0' }}>{err}</p>}
    </Dlg>
  );
};

export default StateDlg;
