import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import Pill from '../common/Pill.jsx';
import Icon from '../common/Icon.jsx';
import Button from '../common/Button.jsx';
import { KvRow, SecLabel } from '../common/misc.jsx';
import { getDB, getUser, useStore, update, audit } from '../../store/store.js';
import { empNames, isHR } from '../../utils/hr.js';
import { AS_TONE, COND_TONE, TODAY } from '../../data/constants.js';
import { closeModal, toast } from '../../utils/ui.js';

const CONDS = Object.keys(COND_TONE);

export function AssetModal() {
  const onSubmit = d => {
    if (getDB().assets.some(a => a.tag.toLowerCase() === d.tag.trim().toLowerCase())) { toast('That asset tag is already used'); return false; }
    update(db => { db.assets.push({ tag: d.tag.trim().toUpperCase(), type: d.type, model: d.model, serial: d.serial, holder: '', since: '', cond: d.cond, status: 'In stock', hist: [`${TODAY} · Added to stock by ${getUser().name}`] }); audit(db, 'Assets', `Added ${d.tag} (${d.model})`, d.tag); });
    return `${d.tag} added to stock`;
  };
  return (
    <Modal title="Add asset" submit="Add to stock" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="type" label="Type" type="select" options={['Laptop', 'Mobile phone', 'Monitor', 'POS demo unit', 'Printer demo unit', 'ID card', 'Other']} />
        <Field name="tag" label="Asset tag" req ph="e.g. BV-LT-060" />
        <Field name="model" label="Make and model" req span />
        <Field name="serial" label="Serial number" req />
        <Field name="cond" label="Condition" type="select" options={CONDS} />
      </FieldGrid>
    </Modal>
  );
}

export function AssetAssignModal({ tag }) {
  const a = getDB().assets.find(x => x.tag === tag);
  const onSubmit = d => {
    update(db => { const x = db.assets.find(z => z.tag === tag); Object.assign(x, { holder: d.holder, since: d.since, cond: d.cond, status: 'Assigned' }); x.hist.push(`${d.since} · Assigned to ${d.holder} (${d.cond.toLowerCase()}) by ${getUser().name}`); audit(db, 'Assets', `Assigned ${x.tag} to ${d.holder}`, x.tag); });
    return `${tag} assigned to ${d.holder}`;
  };
  return (
    <Modal title={`Assign ${tag}`} submit="Assign" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="holder" label="Assign to" type="select" span options={empNames()} />
        <Field name="since" label="Handed over on" type="date" value={TODAY} />
        <Field name="cond" label="Condition at handover" type="select" options={CONDS} value={a.cond} />
      </FieldGrid>
    </Modal>
  );
}

export function AssetReturnModal({ tag }) {
  const a = getDB().assets.find(x => x.tag === tag);
  const onSubmit = d => {
    const repair = ['Needs repair', 'Damaged'].includes(d.cond);
    update(db => { const x = db.assets.find(z => z.tag === tag), from = x.holder; Object.assign(x, { holder: '', since: '', cond: d.cond, status: repair ? 'Under repair' : 'In stock' }); x.hist.push(`${TODAY} · Returned by ${from} (${d.cond.toLowerCase()})${d.note ? ': ' + d.note : ''}`); audit(db, 'Assets', `${x.tag} returned by ${from}`, x.tag); });
    return `${tag} returned${repair ? ' and sent for repair' : ' to stock'}`;
  };
  return (
    <Modal title={`Return ${tag}`} submit="Record return" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="cond" label="Condition on return" type="select" options={CONDS} value={a.cond} />
        <Field name="note" label="Note" span ph="e.g. Charger missing" />
      </FieldGrid>
    </Modal>
  );
}

export function AssetViewModal({ tag }) {
  const { db } = useStore();
  const a = db.assets.find(x => x.tag === tag);
  const retire = () => { update(d => { const x = d.assets.find(z => z.tag === tag); x.status = 'Retired'; x.hist.push(`${TODAY} · Retired by ${getUser().name}`); audit(d, 'Assets', `Retired ${tag}`, tag); }); closeModal(); toast(`${tag} retired`); };
  return (
    <Modal title={`${tag} · history`} footer={isHR() && a.status !== 'Assigned' && a.status !== 'Retired' ? <Button icon="archive" onClick={retire}>Retire asset</Button> : null}>
      <div className="grid sm:grid-cols-2 gap-x-8 mb-4"><div className="divide-y divide-line"><KvRow label="Type">{a.type}</KvRow><KvRow label="Model">{a.model}</KvRow></div><div className="divide-y divide-line"><KvRow label="Serial">{a.serial}</KvRow><KvRow label="Status"><Pill tone={AS_TONE[a.status]}>{a.status}</Pill></KvRow></div></div>
      <SecLabel>Assignment history</SecLabel>
      <ul className="flex flex-col gap-1.5 text-[12.5px]">{a.hist.slice().reverse().map((h, i) => <li key={i} className="flex gap-2"><Icon name="dot" className="w-4 h-4 text-muted shrink-0" />{h}</li>)}</ul>
    </Modal>
  );
}
