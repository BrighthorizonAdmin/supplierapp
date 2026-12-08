// Buvvas CRM — Similar Leads (port of the mockup's V['crm-leadsim']).
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { I, Person, fdate, iso } from '../ui/kit';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi } from '../crmApi';

const CrmSimilarPage = () => {
  useCrmPage('Similar Leads', 'h');
  const { id } = useParams();
  const navigate = useNavigate();
  const [lead, setLead] = useState(null);
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  useEffect(() => {
    crmApi.lead(id).then(setLead).catch(() => navigate('/crm/leads'));
    crmApi.similar(id).then(setRows).catch(() => setRows([]));
  }, [id, navigate]);
  const list = rows.filter((r) => !q || [r.name, r.contactName, r.email].join(' ').toLowerCase().includes(q.toLowerCase()));
  const go = (r) => navigate(`/crm/leads/${r._id}`);
  return (
    <div className="odoo fitroot">
      <div className="ocp">
        <div className="ocpl"><div className="obc2"><div className="row" style={{ gap: 4 }}><a onClick={() => navigate('/crm/leads')} style={{ cursor: 'pointer' }}>Leads</a><span className="muted">/</span><a onClick={() => navigate(`/crm/leads/${id}`)} style={{ cursor: 'pointer' }}>{lead?.name || ''}</a></div><span className="oname">Similar Leads</span></div></div>
        <div className="ocpc"><div className="osb"><I n="search" /><input placeholder="Search..." aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
        <div className="ocpr"><span className="opg">1-{list.length} / {list.length}</span></div>
      </div>
      <div className="fitbody" data-fs="">
        <div className="olist"><table>
          <thead><tr><th style={{ width: 32 }}><input type="checkbox" aria-label="Select all" /></th><th>Salesperson</th><th>Opportunity</th><th>Contact Name</th><th>Email</th><th style={{ textAlign: 'right' }}>Expected Revenue</th><th>Type</th><th>Last Stage Update</th><th>Messages</th><th>Last Updated by</th><th /></tr></thead>
          <tbody>{list.length ? list.map((r) => (
            <tr key={r._id} onClick={() => go(r)}>
              <td><input type="checkbox" aria-label="Select" onClick={(e) => e.stopPropagation()} /></td>
              <td>{r.salesperson?.name ? <Person n={r.salesperson.name} /> : ''}</td><td>{r.name}</td><td>{r.contactName}</td><td>{r.email}</td>
              <td style={{ textAlign: 'right' }}>0.00 ₹</td><td>Lead</td><td>{fdate(iso(r.createdAt))}</td><td>{r.messages} records</td><td>System</td>
              <td style={{ whiteSpace: 'nowrap' }}><button type="button" className="obtn l" onClick={(e) => { e.stopPropagation(); go(r); }}><I n="mail" />Email</button><button type="button" className="obtn l" onClick={(e) => { e.stopPropagation(); go(r); }}><I n="message-square" />SMS</button></td>
            </tr>
          )) : <tr><td colSpan={11} className="muted" style={{ padding: 24, textAlign: 'center' }}>No similar leads found.</td></tr>}</tbody>
          <tfoot><tr><td colSpan={5} /><td style={{ textAlign: 'right' }}>0.00 ₹</td><td colSpan={5} /></tr></tfoot>
        </table></div>
      </div>
    </div>
  );
};

export default CrmSimilarPage;
