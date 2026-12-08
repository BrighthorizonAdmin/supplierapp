import { useState } from 'react';
import { useStore } from '../../store/store.js';
import { toast, useUiKey } from '../../utils/ui.js';
import { downloadCSV } from '../../utils/csv.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Button from '../../components/common/Button.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';

export default function AuditPage() {
  const { db } = useStore();
  const [f, setF] = useUiKey('aud-f', 'All');
  const [q, setQ] = useState('');
  const areas = ['All', ...new Set(db.audit.map(a => a.area))];
  const rows = db.audit.filter(a => f === 'All' || a.area === f);
  const exportIt = () => { downloadCSV('audit.csv', [['When', 'Who', 'Area', 'Action', 'Record'], ...db.audit.map(a => [a.when, a.who, a.area, a.act, a.rec])]); toast('Downloaded audit.csv'); };
  return (
    <>
      <PageHead title="Audit log" sub="Sensitive HR actions: record changes, approvals, restricted document views, shift and payroll changes. Entries cannot be edited or removed.">
        <Button icon="download" onClick={exportIt}>Export</Button>
      </PageHead>
      <Card flush>
        <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line">
          <SearchBox placeholder="Search by person, action or record" id="audSearch" value={q} onChange={setQ} />
          <Seg uiKey="aud-f" options={areas} value={areas.includes(f) ? f : 'All'} onChange={setF} />
        </div>
        {rows.length ? <Table cols={['When', 'Who', 'Area', 'What happened', 'Record']}>
          {rows.map((a, i) => matches(q, a.when, a.who, a.area, a.act, a.rec) ? <tr key={i}><Td className="num text-muted whitespace-nowrap">{a.when}</Td><Td><PersonCell name={a.who} /></Td><Td><Pill tone="neu">{a.area}</Pill></Td><Td>{a.act}</Td><Td>{a.rec ? <span className="font-mono">{a.rec}</span> : null}</Td></tr> : null)}
        </Table> : <EmptyRow>Nothing recorded yet.</EmptyRow>}
      </Card>
    </>
  );
}
