/**
 * Buvvas CRM — City master details (besides the state, which stays in the City list's map).
 * Kept in the master document "_CityInfo": map = city name -> { std, district, zone, cls, country, isd, extinct, pins }.
 * Columns are the same as the city list sheet: City, STD, District, Zone, State, Class, Country, ISD, Extinct, plus Pincodes.
 */
const { AppError } = require('../../middlewares/error.middleware');

const CITY_INFO = '_CityInfo';
const INFO_KEYS = ['std', 'district', 'zone', 'cls', 'country', 'isd', 'extinct', 'pins'];
const LABEL = { std: 'STD', district: 'District', zone: 'Zone', cls: 'Class', country: 'Country', isd: 'ISD', extinct: 'Extinct', pins: 'Pincodes' };

const txt = (v, max, label) => {
  const s = String(v == null ? '' : v).trim().replace(/\s+/g, ' ');
  if (s.length > max) throw new AppError(`${label}: at most ${max} characters`, 400);
  if (s && !/^[A-Za-z0-9 .,'()&/-]+$/.test(s)) throw new AppError(`${label}: letters and numbers only`, 400);
  return s;
};
// names typed in capitals (INDIA, WEST) get capital first letters only
const tidy = (s) => (s.length > 2 && s === s.toUpperCase() && /[A-Z]/.test(s) ? s.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (m, x, y) => x + y.toUpperCase()).replace(/ (And|Of) /g, (w) => w.toLowerCase()) : s);
const digits = (v, max, label) => {
  const s = String(v == null ? '' : v).replace(/\s/g, '').replace(/^\+/, '');
  if (s && !new RegExp(`^\\d{1,${max}}$`).test(s)) throw new AppError(`${label}: digits only (up to ${max})`, 400);
  return s;
};
// "500001, 500002 500003" or a list -> unique 6-digit pincodes in order
const pinList = (v) => {
  const raw = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[\s,;/]+/);
  const out = [];
  raw.map((x) => String(x).trim()).filter(Boolean).forEach((p) => {
    if (!/^[1-9]\d{5}$/.test(p)) throw new AppError(`Pincode ${p}: must be 6 digits and not start with 0`, 400);
    if (!out.includes(p)) out.push(p);
  });
  if (out.length > 300) throw new AppError('At most 300 pincodes for one city', 400);
  return out;
};
const yn = (v) => {
  const s = String(v == null ? '' : v).trim().toUpperCase();
  if (!s || s === 'N' || s === 'NO') return 'N';
  if (s === 'Y' || s === 'YES') return 'Y';
  throw new AppError('Extinct: Y or N', 400);
};

// checks and cleans the details sent for one city; only the keys present are returned
const cleanInfo = (data, base = {}) => {
  const d = data || {};
  const out = { ...base };
  if (d.std !== undefined) out.std = digits(d.std, 8, 'STD');
  if (d.district !== undefined) out.district = tidy(txt(d.district, 60, 'District'));
  if (d.zone !== undefined) out.zone = tidy(txt(d.zone, 30, 'Zone'));
  if (d.cls !== undefined) out.cls = txt(d.cls, 30, 'Class');
  if (d.country !== undefined) out.country = tidy(txt(d.country, 40, 'Country')) || 'India';
  if (d.isd !== undefined) out.isd = digits(d.isd, 4, 'ISD') || '91';
  if (d.extinct !== undefined) out.extinct = yn(d.extinct);
  if (d.pins !== undefined) out.pins = pinList(d.pins);
  if (!out.country) out.country = 'India';
  if (!out.isd) out.isd = '91';
  if (!out.extinct) out.extinct = 'N';
  if (!out.pins) out.pins = [];
  return out;
};
const hasInfo = (d) => !!d && INFO_KEYS.some((k) => d[k] !== undefined);
const sameInfo = (a = {}, b = {}) => INFO_KEYS.every((k) => (k === 'pins' ? (a.pins || []).join(',') === (b.pins || []).join(',') : String(a[k] || '') === String(b[k] || '')));
// what changed, for the import preview: "STD 8732 → 8733, Pincodes +2"
const diffInfo = (a = {}, b = {}) => INFO_KEYS.filter((k) => !sameInfo({ [k]: a[k] }, { [k]: b[k] })).map((k) => {
  if (k === 'pins') { const add = (b.pins || []).filter((p) => !(a.pins || []).includes(p)).length; const rm = (a.pins || []).filter((p) => !(b.pins || []).includes(p)).length; return `Pincodes${add ? ` +${add}` : ''}${rm ? ` −${rm}` : ''}`; }
  return `${LABEL[k]} ${a[k] || '—'} → ${b[k] || '—'}`;
});

module.exports = { CITY_INFO, INFO_KEYS, LABEL, cleanInfo, hasInfo, sameInfo, diffInfo, pinList };
