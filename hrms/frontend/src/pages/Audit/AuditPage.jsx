// Audit log (HR-134): read-only list of sensitive actions (record changes, approvals, restricted document views,
// shift and payroll changes, exports). Admin only. Loads from GET /api/audit-logs with the filters below.
import { useEffect, useState } from 'react';
import { auditApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { saveResponse } from '../../utils/docs.js';
import { toast } from '../../utils/ui.js';
import { addDays } from '../../utils/format.js';
import { TODAY } from '../../data/constants.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Button from '../../components/common/Button.jsx';
import SearchBox from '../../components/common/SearchBox.jsx';

const when = iso => { const d = new Date(iso); return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`; };

export default function AuditPage() {
  const [f, setF] = useState({ area: '', q: '', from: addDays(TODAY, -30), to: TODAY });
  const [d, setD] = useState({ loading: true, logs: [], areas: [], total: 0 });
  const [q, setQ] = useState('');
  // search waits until typing pauses, so the server is not asked on every key
  useEffect(() => { const t = setTimeout(() => setF(x => ({ ...x, q })), 350); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    let live = true;
    setD(x => ({ ...x, loading: true }));
    auditApi.list({ area: f.area || undefined, q: f.q || undefined, from: f.from || undefined, to: f.to || undefined, limit: 500 })
      .then(r => { if (live) setD({ logs: r.logs || [], areas: r.areas || [], total: r.total ?? (r.logs || []).length }); })
      .catch(err => { if (live) setD({ logs: [], areas: [], error: errorText(err) }); });
    return () => { live = false; };
  }, [f]);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  // HR-133: the server builds the CSV of the matching entries (up to the newest 50,000, not only the 500 shown) and logs the export
  const exportIt = () => {
    setBusy(true);
    auditApi.exportCsv({ area: f.area || undefined, q: f.q || undefined, from: f.from || undefined, to: f.to || undefined })
      .then(res => { const rows = +res.headers.get('X-Export-Rows') || 0, total = +res.headers.get('X-Export-Total') || 0; return saveResponse(res).then(name => toast(total > rows ? `${name} downloaded: the newest ${rows.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')} entries. Narrow the dates for the rest.` : `${name} downloaded`)); }).catch(err => toast(errorText(err))).finally(() => setBusy(false));
  };
  const sel = 'h-8 px-2.5 rounded-[8px] border border-line bg-surface text-[12.5px]';
  return (
    <>
      <PageHead title="Audit log" sub="Sensitive HR actions: record changes, approvals, restricted document views, shift and payroll changes, exports. Entries cannot be edited or removed.">
        <Button icon="download" onClick={exportIt} disabled={busy || !d.logs.length}>{busy ? 'Exporting…' : 'Export CSV'}</Button>
      </PageHead>
      <Card flush>
        <div className="p-4 flex flex-wrap items-end gap-2 border-b border-line" data-audit-filters>
          <SearchBox placeholder="Search person, action or record" id="audSearch" value={q} onChange={setQ} />
          <label className="text-[11.5px] text-muted">Area<select aria-label="Area" className={`${sel} block mt-0.5`} value={f.area} onChange={e => set('area', e.target.value)}><option value="">All areas</option>{d.areas.map(a => <option key={a}>{a}</option>)}</select></label>
          <label className="text-[11.5px] text-muted">From<input type="date" aria-label="From" className={`${sel} block mt-0.5`} value={f.from} max={f.to || TODAY} onChange={e => set('from', e.target.value)} /></label>
          <label className="text-[11.5px] text-muted">To<input type="date" aria-label="To" className={`${sel} block mt-0.5`} value={f.to} min={f.from} max={TODAY} onChange={e => set('to', e.target.value)} /></label>
          <span className="text-[12px] text-muted ml-auto" role="status">{d.loading ? 'Loading…' : `${d.logs.length} entr${d.logs.length === 1 ? 'y' : 'ies'}${d.total > d.logs.length ? ` (newest ${d.logs.length} of ${d.total}; Export CSV has up to 50,000)` : ''}`}</span>
        </div>
        {d.error ? <EmptyRow><span className="x-bad">{d.error}</span></EmptyRow>
          : d.logs.length ? <Table cols={['When', 'Who', 'Area', 'What happened', 'Record']}>
            {d.logs.map((a, i) => <tr key={i}><Td className="num text-muted whitespace-nowrap">{when(a.at)}</Td><Td><PersonCell name={a.who || "System"} /></Td><Td><Pill tone="neu">{a.area}</Pill></Td><Td>{a.action}{a.fields && a.fields.length ? <div className="text-[11px] text-muted">Fields: {a.fields.join(', ')}</div> : null}</Td><Td>{a.target ? <span className="font-mono text-[12px]">{a.target}</span> : null}</Td></tr>)}
          </Table> : <EmptyRow>{d.loading ? 'Loading…' : 'Nothing recorded for these filters.'}</EmptyRow>}
      </Card>
    </>
  );
}
