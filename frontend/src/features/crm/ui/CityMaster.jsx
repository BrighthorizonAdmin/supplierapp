// Buvvas CRM — Masters → City. Same columns as the city list sheet: City, STD, District, Zone, State, Class, Country, ISD,
// Extinct, plus Pincodes. Add / edit one city in a window, or many at once with the Excel template.
// Extinct cities stay in the master but are not offered in the City box on the forms.
import { useEffect, useMemo, useState } from 'react';
import { I, Btn, Card, Dlg, OB, Ofr } from './kit';
import { GeoImport } from './GeoImport';
import { useCrm } from '../store/CrmStore';
import { crmApi, errMsg, isQuietError } from '../crmApi';

const MAX_ROWS = 300;
export const CITY_BLANK = { name: '', state: '', std: '', district: '', zone: '', cls: '', country: 'India', isd: '91', extinct: 'N', pins: '' };

export const CityDlg = ({ init, states, onClose, onSave }) => {
  const [f, setF] = useState(init);
  const [bad, setBad] = useState({});
  const [busy, setBusy] = useState(false);
  const s = (k, filter) => (e) => { const v = filter ? filter(e.target.value) : e.target.value; setF((x) => ({ ...x, [k]: v })); setBad((b) => ({ ...b, [k]: false })); };
  const digits = (n) => (v) => v.replace(/\D/g, '').slice(0, n);
  const pinsList = String(f.pins || '').split(/[\s,;/]+/).filter(Boolean);
  const pinBad = pinsList.find((p) => !/^[1-9]\d{5}$/.test(p));
  const red = (k) => (bad[k] ? { boxShadow: '0 0 0 1.5px var(--bad)' } : undefined);
  const save = async () => {
    const b = {};
    if (!f.name.trim()) b.name = true;
    if (!f.state) b.state = true;
    if (pinBad) b.pins = true;
    setBad(b);
    if (b.name || b.state) return;
    if (pinBad) return;
    setBusy(true);
    const ok = await onSave({ ...f, name: f.name.trim(), pins: pinsList });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dlg title={init.old ? `Edit city · ${init.old}` : 'Add city'} onClose={onClose}
      foot={<><OB t={busy ? 'Saving…' : 'Save'} cls="p" disabled={busy} onClick={save} /><OB t="Cancel" onClick={onClose} /></>}>
      <Ofr label="City *"><input className="oin" id="cm-name" value={f.name} style={red('name')} placeholder="e.g. Warangal" onChange={s('name')} /></Ofr>
      <Ofr label="State *"><select className="oin" id="cm-state" value={f.state} style={red('state')} onChange={s('state')}><option value="">Choose the state</option>{states.map((x) => <option key={x}>{x}</option>)}</select></Ofr>
      <Ofr label="STD" help="STD code without the 0, e.g. 40 for Hyderabad"><input className="oin" id="cm-std" value={f.std} inputMode="numeric" placeholder="e.g. 40" onChange={s('std', digits(8))} /></Ofr>
      <Ofr label="District"><input className="oin" id="cm-district" value={f.district} onChange={s('district')} /></Ofr>
      <Ofr label="Zone"><input className="oin" id="cm-zone" value={f.zone} placeholder="e.g. South" onChange={s('zone')} /></Ofr>
      <Ofr label="Class"><input className="oin" id="cm-cls" value={f.cls} placeholder="e.g. A" onChange={s('cls')} /></Ofr>
      <Ofr label="Country"><input className="oin" id="cm-country" value={f.country} onChange={s('country')} /></Ofr>
      <Ofr label="ISD"><input className="oin" id="cm-isd" value={f.isd} inputMode="numeric" onChange={s('isd', digits(4))} /></Ofr>
      <Ofr label="Extinct" help="Y = no longer used: kept in the master but not offered in the City box on the forms"><select className="oin" id="cm-extinct" value={f.extinct} onChange={s('extinct')}><option value="N">N – in use</option><option value="Y">Y – extinct</option></select></Ofr>
      <Ofr label="Pincodes" help="6 digits each, separated by commas or spaces">
        <div style={{ width: '100%' }}>
          <textarea className="oin" id="cm-pins" rows={3} value={f.pins} style={{ width: '100%', resize: 'vertical', ...red('pins') }} placeholder="e.g. 506001, 506002, 506003" onChange={s('pins')} />
          <div className="sm" style={{ color: pinBad ? 'var(--bad)' : 'var(--muted)', marginTop: 2 }}>{pinBad ? `${pinBad} is not a valid pincode (6 digits, not starting with 0)` : `${pinsList.length} pincode${pinsList.length === 1 ? '' : 's'}`}</div>
        </div>
      </Ofr>
    </Dlg>
  );
};

const Pins = ({ list = [] }) => {
  if (!list.length) return <span className="muted">—</span>;
  const shown = list.slice(0, 3).join(', ');
  return <span title={list.join(', ')}>{shown}{list.length > 3 && <span className="muted"> +{list.length - 3} more</span>}</span>;
};

const CityMaster = ({ canWrite, canGeo, toast }) => {
  const { masters, setMasters, M, reloadMasters } = useCrm();
  const [info, setInfo] = useState({});
  const [q, setQ] = useState('');
  const [st, setSt] = useState('');
  const [ext, setExt] = useState('');
  const [dlg, setDlg] = useState(null);
  const fail = (e) => { if (!isQuietError(e)) toast(errMsg(e)); };
  const loadInfo = () => crmApi.cityInfo().then(setInfo).catch(fail);
  useEffect(() => { loadInfo(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cs = masters.cityState || {};
  const all = M('City');
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return all.filter((c) => {
      const x = info[c] || {};
      if (st && cs[c] !== st) return false;
      if (ext && (x.extinct || 'N') !== ext) return false;
      if (!t) return true;
      return c.toLowerCase().includes(t) || String(x.std || '').startsWith(t) || String(x.district || '').toLowerCase().includes(t) || (x.pins || []).some((p) => p.startsWith(t));
    });
  }, [all, info, cs, q, st, ext]);

  const save = async (b) => {
    try {
      const r = await crmApi.saveCity(b);
      setMasters(r); await loadInfo();
      toast(b.old ? `${b.name} saved` : `${b.name} added under ${b.state}`);
      return true;
    } catch (e) { fail(e); return false; }
  };
  const edit = (c) => { const x = info[c] || {}; setDlg({ ...CITY_BLANK, ...x, cls: x.cls || '', pins: (x.pins || []).join(', '), name: c, old: c, state: cs[c] || '' }); };
  const remove = async (c) => {
    if (!window.confirm(`Remove ${c} from the City master?`)) return;
    try { setMasters(await crmApi.removeCity(c)); await loadInfo(); toast(`${c} removed`); } catch (e) { fail(e); }
  };
  const th = (t, w) => <th style={w ? { width: w } : undefined}>{t}</th>;

  return (
    <Card t="City master" fl
      sub="Cities with STD code, district, zone, state, class, country, ISD, extinct and pincodes. Picking a city on a form fills its state; extinct cities are not offered there. To add or update many at once: download the template, fill it in Excel and import it (the city list sheet with these columns imports as it is)."
      act={<span className="row" style={{ gap: 6 }}>{canGeo && <GeoImport kind="city" toast={toast} onDone={() => { reloadMasters(); loadInfo(); }} />}{canWrite && <Btn t="Add city" ic="plus" k="p" onClick={() => setDlg({ ...CITY_BLANK })} />}</span>}>
      <div className="row wrap" style={{ padding: '10px 14px', gap: 8, borderBottom: '1px solid var(--line)' }}>
        <input id="mst-cityq" className="field" style={{ maxWidth: 280 }} placeholder="Search city, STD, district or pincode" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="field" style={{ maxWidth: 220 }} aria-label="Filter by state" value={st} onChange={(e) => setSt(e.target.value)}><option value="">All states</option>{M('State').map((x) => <option key={x}>{x}</option>)}</select>
        <select className="field" style={{ maxWidth: 160 }} aria-label="Filter by extinct" value={ext} onChange={(e) => setExt(e.target.value)}><option value="">In use and extinct</option><option value="N">In use only</option><option value="Y">Extinct only</option></select>
        <span className="sm muted">{rows.length} of {all.length} cities{rows.length > MAX_ROWS ? ` · first ${MAX_ROWS} shown, search to narrow` : ''}</span>
      </div>
      <div className="tw"><table className="tbl">
        <thead><tr>{th('#', 50)}{th('City')}{th('STD', 70)}{th('District')}{th('Zone', 80)}{th('State')}{th('Class', 70)}{th('Country', 90)}{th('ISD', 60)}{th('Extinct', 70)}{th('Pincodes')}{canWrite && th('', 70)}</tr></thead>
        <tbody>
          {rows.slice(0, MAX_ROWS).map((c, i) => {
            const x = info[c] || {};
            return (
              <tr key={c} style={x.extinct === 'Y' ? { opacity: 0.6 } : undefined}>
                <td className="muted">{i + 1}</td><td><b style={{ fontWeight: 600 }}>{c}</b></td><td className="mono">{x.std || '—'}</td><td>{x.district || '—'}</td><td>{x.zone || '—'}</td>
                <td>{cs[c] || <span className="muted">No state yet</span>}</td><td>{x.cls || '—'}</td><td>{x.country || 'India'}</td><td className="mono">{x.isd || '91'}</td>
                <td>{x.extinct === 'Y' ? <span style={{ color: 'var(--bad)' }}>Y</span> : 'N'}</td><td className="sm"><Pins list={x.pins} /></td>
                {canWrite && <td><span className="row" style={{ gap: 2 }}>
                  <button type="button" className="ib" style={{ width: 26, height: 26 }} aria-label={`Edit ${c}`} title="Edit" onClick={() => edit(c)}><I n="pencil" /></button>
                  <button type="button" className="ib" style={{ width: 26, height: 26 }} aria-label={`Remove ${c}`} title="Remove" onClick={() => remove(c)}><I n="trash-2" /></button>
                </span></td>}
              </tr>
            );
          })}
          {!rows.length && <tr><td colSpan={12} className="muted" style={{ textAlign: 'center', padding: 18 }}>No city matches</td></tr>}
        </tbody>
      </table></div>
      {dlg && <CityDlg init={dlg} states={M('State')} onClose={() => setDlg(null)} onSave={save} />}
    </Card>
  );
};

export default CityMaster;
