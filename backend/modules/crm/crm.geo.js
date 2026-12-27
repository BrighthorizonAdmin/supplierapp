/**
 * Buvvas CRM — City and State masters from Excel.
 * template(kind)        → .xlsx to fill in (kind = city | state)
 * importGeo(kind, buf, apply) → checks every row; apply=false only previews, apply=true saves.
 *   City rows : City *, STD, District, Zone, State *, Class, Country, ISD, Extinct, Pincodes — read by the heading,
 *               so the city list sheet (City, STD, District, Zone, State, Class, Country, ISD, Extinct) imports as it is.
 *   State rows: State *, GST Code (2 digits), Abbreviation (2–3 letters)
 * A city already in the master (any case) keeps its spelling; if the file gives another state it is moved to that state.
 */
const ExcelJS = require('exceljs');
const CrmMaster = require('./model/CrmMaster.model');
const { CITY_INFO, cleanInfo, sameInfo, diffInfo } = require('./crm.cityinfo');
const { AppError } = require('../../middlewares/error.middleware');

const CITY_RE = /^[A-Za-z][A-Za-z .'()-]{1,59}$/;
const KINDS = ['city', 'state'];
const clean = (v) => {
  if (v && typeof v === 'object') v = v.text || v.result || (v.richText ? v.richText.map((x) => x.text).join('') : '');
  return String(v == null ? '' : v).trim().replace(/\s+/g, ' ');
};

const docs = async () => {
  const [st, ct, ci] = await Promise.all([CrmMaster.findOne({ category: 'State' }), CrmMaster.findOne({ category: 'City' }), CrmMaster.findOne({ category: CITY_INFO })]);
  if (!st || !ct) throw new AppError('Open Masters once so the City and State lists are created, then import', 400);
  return { st, ct, ci: ci || new CrmMaster({ category: CITY_INFO, values: [], map: {} }) };
};

// city sheet columns: [key, heading, width, other headings accepted]
const CITY_COLS = [['city', 'City *', 30], ['std', 'STD', 10], ['district', 'District', 18], ['zone', 'Zone', 10], ['state', 'State *', 30],
  ['cls', 'Class', 10], ['country', 'Country', 12], ['isd', 'ISD', 8], ['extinct', 'Extinct (Y/N)', 13], ['pins', 'Pincodes', 40, ['pincode', 'pin', 'pin code', 'pin codes', 'zip']]];
const colKey = (h) => {
  const t = String(h || '').toLowerCase().replace(/[*]/g, '').replace(/\(.*\)/, '').trim();
  const c = CITY_COLS.find(([k, head, , alt]) => t === k || t === head.toLowerCase().replace(/[*]/g, '').replace(/\(.*\)/, '').trim() || (alt || []).includes(t));
  return c ? c[0] : null;
};
// the city list sheet spells states in capitals and with old names
const STATE_ALIAS = { orissa: 'Odisha', uttaranchal: 'Uttarakhand', uttrakhand: 'Uttarakhand', 'new delhi': 'Delhi', 'andaman and nicobar': 'Andaman and Nicobar Islands',
  'dadra and nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu', 'daman and diu': 'Dadra and Nagar Haveli and Daman and Diu', pondicherry: 'Puducherry' };
// towns the sheet lists under Andhra Pradesh but which are in Telangana (by STD code, as in the City master)
const telanganaStd = (std) => {
  if (!std) return false;
  if (std.startsWith('40')) return true;
  if (std === '8748') return false;
  const p3 = std.slice(0, 3); const p4 = Number(std.slice(0, 4));
  return (p4 >= 8411 && p4 <= 8418) || ['845', '846', '854'].includes(p3) || (p4 >= 8501 && p4 <= 8506) || ['868', '869', '870', '871', '872', '873', '874', '875', '876', '878'].includes(p3);
};
// "ALUR[ANDHRA PRADESH]" -> "Alur (Andhra Pradesh)"; names typed in capitals get capital first letters
const SMALL = ['and', 'of'];
const cityName = (s) => {
  let v = String(s || '').replace(/\[(.*?)\]/g, ' ($1)').replace(/\s+/g, ' ').trim();
  if (v && v === v.toUpperCase()) v = v.toLowerCase().split(' ').map((w, i) => (i && SMALL.includes(w) ? w : w.replace(/(^|[-(])([a-z])/g, (m, a, b) => a + b.toUpperCase()))).join(' ');
  return v.replace(/\( /g, '(').replace(/ \)/g, ')');
};

const head = (ws, cols) => {
  ws.columns = cols.map(([header, width]) => ({ header, width }));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F5BD3' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
};

const template = async (kind) => {
  if (!KINDS.includes(kind)) throw new AppError('Unknown template', 400);
  const { st } = await docs();
  const states = [...(st.values || [])].sort((a, b) => a.localeCompare(b));
  const gst = st.map || {};
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Buvvas CRM';
  if (kind === 'city') {
    const ws = wb.addWorksheet('Cities');
    head(ws, CITY_COLS.map(([, h, w]) => [h, w]));
    ws.addRow(['Hyderabad', '40', 'Hyderabad', 'South', 'Telangana', 'A', 'India', '91', 'N', '500001, 500002, 500003']);
    ws.addRow(['Alur (Karnataka)', '8173', 'Hassan', 'South', 'Karnataka', '', 'India', '91', 'N', '573103']);
    [2, 8, 10].forEach((c) => { ws.getColumn(c).numFmt = '@'; });
    // State column: pick from the State master list (second sheet)
    const ref = wb.addWorksheet('States (pick from)');
    head(ref, [['State', 40], ['GST Code', 12]]);
    states.forEach((s) => ref.addRow([s, (gst[s] && gst[s].code) || '']));
    for (let r = 2; r <= 3000; r += 1) {
      ws.getCell(`E${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`'States (pick from)'!$A$2:$A$${states.length + 1}`], showErrorMessage: true, errorTitle: 'State', error: 'Pick a state from the list (State master). Add a new state with the State template first.' };
    }
    const help = wb.addWorksheet('How to fill');
    help.columns = [{ width: 110 }];
    ['One city per row. City and State are required; the other columns are optional.',
      'STD: the STD code without 0 (e.g. 40). ISD: 91 for India. Extinct: Y hides the city from the forms (it stays in the master). Class and Zone: as you use them.',
      'Pincodes: 6 digits each, several separated by commas (e.g. 500001, 500002). A city already in the master gets exactly the pincodes in the file; leave the cell empty to keep its pincodes.',
      'The city list sheet (City, STD, District, Zone, State, Class, Country, ISD, Extinct) can be imported as it is: names in capitals and [brackets] are tidied, old state names are understood.', 'City: letters, spaces, . \' - and brackets, e.g. "Alur (Karnataka)" when the same name exists in two states.',
      'State: must already be in Masters → State (see the "States (pick from)" sheet). New states: import the State template first.',
      'A city that is already in the master is not added twice. If you give it a different state, its state is changed.', 'Delete the two example rows before importing.']
      .forEach((t) => help.addRow([t]));
  } else {
    const ws = wb.addWorksheet('States');
    head(ws, [['State *', 40], ['GST Code', 12], ['Abbreviation', 14]]);
    ws.addRow(['Telangana', '36', 'TS']);
    ws.getColumn(2).numFmt = '@';
    const help = wb.addWorksheet('How to fill');
    help.columns = [{ width: 110 }];
    ['One state per row. State is required; GST Code (2 digits, e.g. 07) and Abbreviation (2–3 letters) are optional.',
      'A state already in the master keeps its name; its GST code and abbreviation are updated from the file.', 'Delete the example row before importing.']
      .forEach((t) => help.addRow([t]));
  }
  return wb.xlsx.writeBuffer();
};

const readRows = async (buf) => {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch (e) { throw new AppError('Could not read the file. Upload the .xlsx template (Excel workbook).', 400); }
  const ws = wb.worksheets[0];
  if (!ws) throw new AppError('The file has no sheet', 400);
  const rows = [];
  const N = Math.max(3, Math.min(30, ws.columnCount || 3));
  const idx = Array.from({ length: N }, (_, i) => i + 1);
  ws.eachRow({ includeEmpty: false }, (row, n) => { if (n > 1) rows.push({ n, c: idx.map((i) => clean(row.getCell(i).value)) }); });
  return { rows, header: idx.map((i) => clean(ws.getRow(1).getCell(i).value).toLowerCase()) };
};

const importGeo = async (kind, buf, apply, userId) => {
  if (!KINDS.includes(kind)) throw new AppError('Unknown import', 400);
  if (!buf || !buf.length) throw new AppError('Choose the Excel file to import', 400);
  const { rows, header } = await readRows(buf);
  if (!header[0].startsWith(kind)) throw new AppError(`This is not the ${kind === 'city' ? 'City' : 'State'} template: the first column must be "${kind === 'city' ? 'City' : 'State'}". Download the template and fill it in.`, 400);
  const { st, ct, ci } = await docs();
  const errors = []; const added = []; const changed = []; let same = 0;
  if (kind === 'city') {
    const keys = header.map(colKey);
    if (!keys.includes('state')) throw new AppError('The State column is missing. Download the City template and fill it in.', 400);
    const states = st.values || [];
    const vals = [...(ct.values || [])]; const map = { ...(ct.map || {}) }; const imap = { ...(ci.map || {}) };
    const seen = new Set();
    rows.forEach(({ n, c }) => {
      const r = {}; keys.forEach((k, i) => { if (k && r[k] === undefined) r[k] = c[i]; });
      const raw = String(r.city || ''); const tagged = /\[.*?\]/.test(raw);
      let city = cityName(tagged ? raw.replace(/\[.*?\]/g, '') : raw); const state = r.state || '';
      if (!city && !state) return;
      if (!city) { errors.push({ row: n, msg: 'City is empty' }); return; }
      if (!CITY_RE.test(city)) { errors.push({ row: n, msg: `"${city}": use letters only (brackets allowed)` }); return; }
      if (!state) { errors.push({ row: n, msg: `${city}: State is empty` }); return; }
      const sl = state.toLowerCase().replace(/\s+/g, ' ');
      let s = states.find((x) => x.toLowerCase() === sl) || states.find((x) => x.toLowerCase() === String(STATE_ALIAS[sl] || '').toLowerCase());
      if (!s) { errors.push({ row: n, msg: `${city}: "${state}" is not in the State master` }); return; }
      const std = String(r.std || '').replace(/\D/g, '');
      if (s === 'Andhra Pradesh' && telanganaStd(std) && states.includes('Telangana')) s = 'Telangana';
      // same name in two states: the master keeps them as "Name (State)"
      const find = (nm) => vals.find((v) => v.toLowerCase() === nm.toLowerCase());
      const both = `${city} (${s})`;
      if (find(both)) city = find(both);
      else if (tagged && find(city) && map[find(city)] !== s) city = both;
      const key = city.toLowerCase();
      if (seen.has(key)) { errors.push({ row: n, msg: `${city} is in the file twice (this row skipped)` }); return; }
      const have = vals.find((v) => v.toLowerCase() === key);
      const name = have || city;
      const given = {}; ['std', 'district', 'zone', 'cls', 'country', 'isd', 'extinct', 'pins'].forEach((k) => { if (keys.includes(k) && (k !== 'pins' || r.pins)) given[k] = r[k] || ''; });
      let info;
      try { info = cleanInfo(given, imap[name] || {}); } catch (e) { errors.push({ row: n, msg: `${city}: ${e.message}` }); return; }
      seen.add(key);
      const infoChanged = !sameInfo(imap[name] || cleanInfo({}), info);
      if (!have) { vals.push(city); map[city] = s; imap[city] = info; added.push(`${city} · ${s}${info.pins.length ? ` · ${info.pins.length} pincode${info.pins.length === 1 ? '' : 's'}` : ''}`); }
      else if (map[have] !== s || infoChanged) {
        const parts = [];
        if (map[have] !== s) parts.push(`${map[have] || 'no state'} → ${s}`);
        if (infoChanged) parts.push(...diffInfo(imap[have] || {}, info));
        changed.push(`${have}: ${parts.join(', ')}`); map[have] = s; imap[have] = info;
      } else same += 1;
    });
    if (apply && (added.length || changed.length)) {
      ct.values = vals; ct.map = map; ct.updatedBy = userId; ct.markModified('map'); await ct.save();
      ci.map = imap; ci.updatedBy = userId; ci.markModified('map'); await ci.save();
    }
  } else {
    const vals = [...(st.values || [])]; const map = { ...(st.map || {}) };
    const seen = new Set();
    rows.forEach(({ n, c: [state, code0, abbr0] }) => {
      if (!state && !code0 && !abbr0) return;
      if (!state) { errors.push({ row: n, msg: 'State is empty' }); return; }
      if (!/^[A-Za-z][A-Za-z .&()-]{1,59}$/.test(state)) { errors.push({ row: n, msg: `"${state}": use letters only` }); return; }
      const code = code0 ? code0.padStart(2, '0') : '';
      if (code && !/^\d{2}$/.test(code)) { errors.push({ row: n, msg: `${state}: GST Code must be 2 digits` }); return; }
      const abbr = abbr0.toUpperCase();
      if (abbr && !/^[A-Z]{2,3}$/.test(abbr)) { errors.push({ row: n, msg: `${state}: Abbreviation must be 2–3 letters` }); return; }
      const key = state.toLowerCase();
      if (seen.has(key)) { errors.push({ row: n, msg: `${state} is in the file twice (this row skipped)` }); return; }
      seen.add(key);
      const clash = code && Object.entries(map).find(([k, v]) => v && v.code === code && k.toLowerCase() !== key);
      if (clash) { errors.push({ row: n, msg: `${state}: GST Code ${code} already belongs to ${clash[0]}` }); return; }
      const have = vals.find((v) => v.toLowerCase() === key);
      const name = have || state;
      const cur = map[name] || {};
      const next = { code: code || cur.code || '', abbr: abbr || cur.abbr || '' };
      if (!have) { vals.push(state); added.push(state); } else if (next.code !== (cur.code || '') || next.abbr !== (cur.abbr || '')) changed.push(`${name}: ${cur.code || '—'}/${cur.abbr || '—'} → ${next.code || '—'}/${next.abbr || '—'}`); else { same += 1; return; }
      map[name] = next;
    });
    if (apply && (added.length || changed.length)) { st.values = vals.sort((a, b) => a.localeCompare(b)); st.map = map; st.updatedBy = userId; st.markModified('map'); await st.save(); }
  }
  return { kind, applied: !!apply, rows: rows.length, added, changed, same, errors };
};

module.exports = { template, importGeo };
