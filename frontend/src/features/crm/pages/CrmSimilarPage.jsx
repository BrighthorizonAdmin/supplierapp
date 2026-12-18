// Buvvas CRM — Similar Leads (port of the mockup's V['crm-leadsim']).
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { I, Person, Btn, fdate, iso, useToast } from '../ui/kit';
import { MergeDlg } from '../ui/LeadDialogs';
import { useCrm } from '../store/CrmStore';
import { useCrmAccess } from '../crmAccess';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi, errMsg, isQuietError } from '../crmApi';

const CrmSimilarPage = () => {
  useCrmPage('Similar Leads', 'h');
  const { id } = useParams();
  const navigate = useNavigate();
  const [lead, setLead] = useState(null);
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState([]);
  const [dlg, setDlg] = useState(null);
  const toast = useToast();
  const acc = useCrmAccess();
  const canArc = acc.can('leads', 'archive'); // merge and archive need the same right as on the Leads list
  const { reloadLeads } = useCrm();
  const load = useCallback(() => { crmApi.similar(id).then((r) => { setRows(r); setSel((s) => s.filter((x) => r.some((y) => y._id === x))); }).catch(() => setRows([])); }, [id]);
  useEffect(() => {
    crmApi.lead(id).then(setLead).catch(() => navigate('/crm/leads'));
    load();
  }, [id, navigate, load]);
  const fail = (e) => { if (!isQuietError(e)) toast(errMsg(e)); };
  const list = rows.filter((r) => !q || [r.name, r.contactName, r.email].join(' ').toLowerCase().includes(q.toLowerCase()));
  const go = (r) => navigate(`/crm/leads/${r._id}`);
  const all = list.length > 0 && list.every((r) => sel.includes(r._id));
  const toggle = (rid, on) => setSel((s) => (on ? [...new Set([...s, rid])] : s.filter((x) => x !== rid)));
  const picked = rows.filter((r) => sel.includes(r._id));
  const archiveSel = async () => {
    if (!window.confirm(`Archive ${picked.length} selected lead${picked.length > 1 ? 's' : ''}? Archived leads leave the lists but keep their history and can be unarchived.`)) return;
    let ok = 0; for (const r of picked) { try { await crmApi.archive(r._id, true); ok++; } catch (e) { fail(e); } }
    setSel([]); load(); reloadLeads(); toast(`${ok} lead${ok === 1 ? '' : 's'} archived`);
  };
  return (
    <div className="odoo fitroot">
      <div className="ocp">
        <div className="ocpl"><div className="obc2"><div className="row" style={{ gap: 4 }}><a onClick={() => navigate('/crm/leads')} style={{ cursor: 'pointer' }}>Leads</a><span className="muted">/</span><a onClick={() => navigate(`/crm/leads/${id}`)} style={{ cursor: 'pointer' }}>{lead?.name || ''}</a></div><span className="oname">Similar Leads</span></div></div>
        <div className="ocpc">{sel.length ? <div className="row wrap" id="sim-bulk"><span className="pill info" style={{ height: 30, padding: '0 10px' }}>{sel.length} selected</span>{canArc && <><Btn t="Merge" ic="merge" k="s" onClick={() => (lead && picked.length ? setDlg({ k: 'merge' }) : null)} /><Btn t="Archive" ic="archive" k="s" onClick={archiveSel} /></>}<Btn t="Clear" ic="x" k="g" onClick={() => setSel([])} /></div> : <div className="osb"><I n="search" /><input placeholder="Search..." aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} /></div>}</div>
        <div className="ocpr"><span className="opg">1-{list.length} / {list.length}</span></div>
      </div>
      <div className="fitbody" data-fs="">
        <div className="olist"><table>
          <thead><tr><th style={{ width: 32 }}><input type="checkbox" id="sim-all" aria-label="Select all" checked={all} onChange={(e) => setSel(e.target.checked ? list.map((r) => r._id) : [])} /></th><th>Salesperson</th><th>Opportunity</th><th>Contact Name</th><th>Email</th><th style={{ textAlign: 'right' }}>Expected Revenue</th><th>Type</th><th>Last Stage Update</th><th>Messages</th><th>Last Updated by</th><th /></tr></thead>
          <tbody>{list.length ? list.map((r) => (
            <tr key={r._id} onClick={() => go(r)}>
              <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${r.name}`} checked={sel.includes(r._id)} onChange={(e) => toggle(r._id, e.target.checked)} /></td>
              <td>{r.salesperson?.name ? <Person n={r.salesperson.name} /> : ''}</td><td>{r.name}</td><td>{r.contactName}</td><td>{r.email}</td>
              <td style={{ textAlign: 'right' }}>0.00 ₹</td><td>Lead</td><td>{fdate(iso(r.createdAt))}</td><td>{r.messages} records</td><td>System</td>
              <td style={{ whiteSpace: 'nowrap' }}><button type="button" className="obtn l" onClick={(e) => { e.stopPropagation(); go(r); }}><I n="mail" />Email</button><button type="button" className="obtn l" onClick={(e) => { e.stopPropagation(); go(r); }}><I n="message-square" />SMS</button></td>
            </tr>
          )) : <tr><td colSpan={11} className="muted" style={{ padding: 24, textAlign: 'center' }}>No similar leads found.</td></tr>}</tbody>
          <tfoot><tr><td colSpan={5} /><td style={{ textAlign: 'right' }}>0.00 ₹</td><td colSpan={5} /></tr></tfoot>
        </table></div>
      </div>
      {/* Merge: this lead plus the selected similar ones; the oldest is kept, the others are archived with their history */}
      {dlg?.k === 'merge' && lead && <MergeDlg leads={[lead, ...picked.filter((r) => r._id !== lead._id)]} onClose={() => setDlg(null)} onMerge={async (b) => {
        try { const keep = await crmApi.mergeSelected(b); setDlg(null); setSel([]); reloadLeads(); toast(`${b.ids.length} leads merged into ${keep.leadCode} (the oldest)`); if (keep._id !== id) navigate(`/crm/leads/${keep._id}`); else load(); } catch (e) { fail(e); }
      }} />}
    </div>
  );
};

export default CrmSimilarPage;
