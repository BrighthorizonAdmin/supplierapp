// Buvvas CRM — City / State / Prospect masters from Excel: download the template, fill it, import.
// The file is checked first (nothing saved) and the result shown; Import saves it.
import { useRef, useState } from 'react';
import { I, Dlg, OB, Note } from './kit';
import { crmApi, errMsg } from '../crmApi';

const Section = ({ t, list, tone }) => (list.length ? (
  <div style={{ marginTop: 10 }}>
    <div className="sm b" style={{ color: tone ? `var(--${tone})` : undefined }}>{t} ({list.length})</div>
    <div className="sm" style={{ maxHeight: 150, overflowY: 'auto', marginTop: 4, padding: '6px 8px', background: 'var(--fill)', borderRadius: 8 }}>{list.slice(0, 300).map((x, i) => <div key={i}>{x}</div>)}{list.length > 300 && <div className="muted">… and {list.length - 300} more</div>}</div>
  </div>
) : null);

export const GeoImport = ({ kind, onDone, toast }) => {
  const ref = useRef(null);
  const [file, setFile] = useState(null);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const partner = kind === 'partner';
  const label = kind === 'city' ? 'City' : partner ? 'Partner' : kind === 'prospect' ? 'Prospect' : 'State';
  const pro = kind === 'prospect' || partner;
  const run = (f, apply) => (pro ? crmApi.prosImport(f, apply, partner) : crmApi.geoImport(kind, f, apply));
  const unit = (k) => (kind === 'city' ? (k > 1 ? 'cities' : 'city') : partner ? (k > 1 ? 'partners' : 'partner') : pro ? (k > 1 ? 'prospects' : 'prospect') : (k > 1 ? 'states' : 'state'));
  const pick = async (f) => {
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) { toast('Choose the .xlsx Excel file (download the template first)'); return; }
    setBusy(true);
    try { setRes(await run(f, false)); setFile(f); } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  };
  const save = async () => {
    setBusy(true);
    try {
      const r = await run(file, true);
      toast(pro ? `${label} master: ${r.saved} saved${r.errors.length ? `, ${r.errors.length} row(s) skipped` : ''}` : `${label} master: ${r.added.length} added, ${r.changed.length} updated${r.errors.length ? `, ${r.errors.length} row(s) skipped` : ''}`);
      setRes(null); setFile(null); onDone();
    } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  };
  const n = res ? res.added.length + res.changed.length : 0;
  return (
    <>
      <span className="row" style={{ gap: 6 }}>
        <button type="button" className="btn s xs" onClick={() => (pro ? crmApi.prosTemplate(partner) : crmApi.geoTemplate(kind)).catch((e) => toast(errMsg(e)))}><I n="download" />Template</button>
        <button type="button" className="btn p xs" disabled={busy} onClick={() => ref.current && ref.current.click()}><I n="upload" />{busy && !res ? 'Checking…' : 'Import Excel'}</button>
        <input ref={ref} type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(e) => { pick(e.target.files[0]); e.target.value = ''; }} />
      </span>
      {res && (
        <Dlg title={`Import ${label} master`} size="lg" onClose={() => { setRes(null); setFile(null); }} foot={<>
          <OB t={busy ? 'Importing…' : n ? `Import ${n} ${unit(n)}` : 'Nothing to import'} cls="p" disabled={!n || busy} onClick={save} />
          <OB t="Cancel" onClick={() => { setRes(null); setFile(null); }} />
        </>}>
          <p style={{ margin: '0 0 6px' }}><b>{file?.name}</b>: {res.rows} row(s) checked. Nothing is saved until you click Import.</p>
          <div className="row wrap" style={{ gap: 14 }}>
            <span><b style={{ color: 'var(--good)' }}>{res.added.length}</b> new</span>
            <span><b style={{ color: 'var(--warn)' }}>{res.changed.length}</b> will be updated</span>
            <span><b>{res.same}</b> already there (no change)</span>
            <span><b style={{ color: 'var(--bad)' }}>{res.errors.length}</b> with problems (skipped)</span>
          </div>
          {res.errors.length > 0 && <div style={{ marginTop: 10 }}><Note tone="bad" ic="triangle-alert">Rows with problems are skipped. Fix them in the file and import again, or import the rest now.</Note></div>}
          <Section t="Problems" tone="bad" list={res.errors.map((e) => `Row ${e.row}: ${e.msg}`)} />
          <Section t="New" tone="good" list={res.added} />
          <Section t={kind === 'city' ? 'State changes' : pro ? 'Updates (by Prospect ID)' : 'GST code / abbreviation changes'} tone="warn" list={res.changed} />
        </Dlg>
      )}
    </>
  );
};
