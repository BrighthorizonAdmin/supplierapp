import { useState } from 'react';
import { useStore, update, audit } from '../../store/store.js';
import { inScope, isHR } from '../../utils/hr.js';
import { AS_TONE, COND_TONE, TODAY, assetIcon } from '../../data/constants.js';
import { fmtDY } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Tile from '../../components/common/Tile.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import { StatRow } from '../../components/common/misc.jsx';
import { AssetModal, AssetAssignModal, AssetReturnModal, AssetViewModal } from '../../components/modals/AssetModals.jsx';
import { TicketModal } from '../../components/modals/HelpdeskModals.jsx';

export default function AssetsPage() {
  const { db, role } = useStore();
  const [f, setF] = useUiKey('as-f', 'All');
  const [q, setQ] = useState('');
  const vis = db.assets.filter(a => isHR() || (a.holder && inScope(a.holder)));
  const list = vis.filter(a => f === 'All' || a.status === f).filter(a => matches(q, a.tag, a.type, a.model, a.serial, a.holder));
  const n = s => db.assets.filter(a => a.status === s).length;
  const fixed = a => { update(d => { const x = d.assets.find(z => z.tag === a.tag); x.status = 'In stock'; x.cond = 'Good'; x.hist.push(`${TODAY} · Repaired and back in stock`); audit(d, 'Assets', `${a.tag} repaired`, a.tag); }); toast(`${a.tag} back in stock`); };
  return (
    <>
      <PageHead title="Assets" sub={isHR() ? 'Laptops, phones, demo units and other equipment: who has what, since when and in what condition.' : 'Company equipment assigned to you' + (role === 'manager' ? ' and your team.' : '.')}>
        {isHR() ? <Button kind="p" icon="plus" onClick={() => openModal(<AssetModal />)}>Add asset</Button> : <Button kind="p" icon="package-plus" onClick={() => openModal(<TicketModal cat="Asset request" subj="Asset request: " />)}>Request an asset</Button>}
      </PageHead>
      {isHR() ? <StatRow items={[['Total assets', db.assets.filter(a => a.status !== 'Retired').length], ['Assigned', n('Assigned')], ['In stock', n('In stock'), 'Ready to assign'], ['Under repair', n('Under repair'), `${db.assets.filter(a => a.cond === 'Needs repair' && a.status === 'Assigned').length} more need repair`, n('Under repair') ? 'warn' : '']]} /> : null}
      <Card flush>
        <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line"><SearchBox placeholder="Search tag, model, serial or person" id="asSearch" value={q} onChange={setQ} />{isHR() ? <Seg uiKey="as-f" options={['All', 'Assigned', 'In stock', 'Under repair', 'Retired']} value={f} onChange={setF} /> : null}</div>
        {list.length ? <Table cols={['Asset', 'Model and serial', 'Assigned to', 'Since', 'Condition', 'Status', '']}>
          {list.map(a => <tr key={a.tag} className={a.status === 'Retired' ? 'opacity-50' : ''}>
            <Td><div className="flex items-center gap-2.5"><Tile icon={assetIcon(a.type)} color="teal" size="w-8 h-8" iconClass="w-4 h-4" /><div><div className="font-mono !text-ink font-semibold">{a.tag}</div><div className="text-[11px] text-muted">{a.type}</div></div></div></Td>
            <Td><div className="font-medium">{a.model}</div><div className="text-[11px] text-muted font-mono">{a.serial}</div></Td>
            <Td>{a.holder ? <PersonCell name={a.holder} /> : <span className="text-muted">—</span>}</Td>
            <Td className="num text-muted whitespace-nowrap">{a.since ? fmtDY(a.since) : '—'}</Td>
            <Td><Pill tone={COND_TONE[a.cond]}>{a.cond}</Pill></Td>
            <Td><Pill tone={AS_TONE[a.status]}>{a.status}</Pill></Td>
            <Td>{isHR() ? <div className="flex gap-1">
              {a.status === 'In stock' ? <Button kind="s !h-7" icon="user-plus" onClick={() => openModal(<AssetAssignModal tag={a.tag} />)}>Assign</Button> : a.status === 'Assigned' ? <Button kind="s !h-7" icon="undo-2" onClick={() => openModal(<AssetReturnModal tag={a.tag} />)}>Return</Button> : a.status === 'Under repair' ? <Button kind="s !h-7" icon="wrench" onClick={() => fixed(a)}>Repaired</Button> : null}
              <IconButton icon="history" label={'History of ' + a.tag} onClick={() => openModal(<AssetViewModal tag={a.tag} />)} />
            </div> : null}</Td>
          </tr>)}
        </Table> : <EmptyRow>No assets in this view.</EmptyRow>}
      </Card>
    </>
  );
}
