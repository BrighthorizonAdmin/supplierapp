import { useEffect, useState } from 'react';
import Modal, { FieldGrid } from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import Pill from '../common/Pill.jsx';
import Icon from '../common/Icon.jsx';
import Button from '../common/Button.jsx';
import { KvRow, SecLabel } from '../common/misc.jsx';
import { getDB } from '../../store/store.js';
import { AS_TONE, COND_TONE, TODAY } from '../../data/constants.js';
import { fmtD } from '../../utils/format.js';
import { closeModal, toast } from '../../utils/ui.js';
import { assetsApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { submit } from '../../utils/act.js';
import { reload } from '../../store/sync.js';

const CONDS = Object.keys(COND_TONE);
const TYPES = ['Laptop', 'Mobile phone', 'Monitor', 'POS demo unit', 'Printer demo unit', 'ID card', 'Other'];
const people = () => getDB().emp.filter(e => e.st !== 'Exited').map(e => [e.id, `${e.name} · ${e.dep}`]);

// Add an asset to stock (Admin)
export function AssetModal() {
  const onSubmit = d => submit(() => assetsApi.create({ type: d.type, tag: d.tag, model: d.model, serial: d.serial, condition: d.cond, value: d.value, warrantyUntil: d.warranty }), { reload: ['assets'] });
  return (
    <Modal title="Add asset" submit="Add to stock" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="type" label="Type" type="select" options={TYPES} />
        <Field name="tag" label="Asset tag" req ph="e.g. BV-LT-060" />
        <Field name="model" label="Make and model" req span />
        <Field name="serial" label="Serial number" req />
        <Field name="cond" label="Condition" type="select" options={CONDS} />
        <Field name="value" label="Replacement value (₹)" type="number" min={0} />
        <Field name="warranty" label="Warranty until" type="date" />
      </FieldGrid>
    </Modal>
  );
}

// Hand an asset in stock to someone (Admin)
export function AssetAssignModal({ tag }) {
  const a = getDB().assets.find(x => x.tag === tag) || {};
  const onSubmit = d => submit(() => assetsApi.assign(tag, { employeeId: d.holder, since: d.since, condition: d.cond }), { reload: ['assets'] });
  return (
    <Modal title={`Assign ${tag}`} submit="Assign" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="holder" label="Assign to" type="select" span options={people()} />
        <Field name="since" label="Handed over on" type="date" value={TODAY} />
        <Field name="cond" label="Condition at handover" type="select" options={CONDS.filter(c => !['Needs repair', 'Damaged'].includes(c))} value={['Needs repair', 'Damaged'].includes(a.cond) ? 'Good' : a.cond} />
      </FieldGrid>
    </Modal>
  );
}

// Record a return (Admin): back to stock, or to repair when it needs it
export function AssetReturnModal({ tag }) {
  const a = getDB().assets.find(x => x.tag === tag) || {};
  const onSubmit = d => submit(() => assetsApi.giveBack(tag, { condition: d.cond, note: d.note }), { reload: ['assets'] });
  return (
    <Modal title={`Return ${tag}`} sub={a.holder ? `From ${a.holder}` : ''} submit="Record return" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="cond" label="Condition on return" type="select" options={CONDS} value={a.cond} hint="Needs repair or Damaged sends it for repair" />
        <Field name="note" label="Note" span ph="e.g. Charger missing" />
      </FieldGrid>
    </Modal>
  );
}

// Details, condition, history from the server, and retire (Admin)
export function AssetViewModal({ tag }) {
  const [d, setD] = useState({ loading: true });
  const [cond, setCond] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => assetsApi.history(tag).then(x => { setD(x); setCond(x.item.condition); }).catch(err => setD({ error: errorText(err) }));
  useEffect(() => { load(); }, [tag]);
  const run = async call => { if (busy) return; setBusy(true); try { const r = await call(); await reload('assets'); await load(); toast(r.message); return r; } catch (err) { toast(errorText(err)); return null; } finally { setBusy(false); } };
  const retire = async () => { if (await run(() => assetsApi.retire(tag))) closeModal(); };
  if (d.loading) return <Modal title={`${tag} · history`}><p className="text-[12.5px] text-muted">Loading…</p></Modal>;
  if (d.error) return <Modal title={`${tag} · history`}><p className="text-[12.5px] x-bad">{d.error}</p></Modal>;
  const a = d.item;
  return (
    <Modal title={`${tag} · history`} footer={a.status !== 'Assigned' && a.status !== 'Retired' ? <Button icon="archive" onClick={retire}>Retire asset</Button> : null}>
      <div className="grid sm:grid-cols-2 gap-x-8 mb-4"><div className="divide-y divide-line"><KvRow label="Type">{a.type}</KvRow><KvRow label="Model">{a.model}</KvRow><KvRow label="Holder">{a.holder || '—'}</KvRow></div><div className="divide-y divide-line"><KvRow label="Serial">{a.serial}</KvRow><KvRow label="Status"><Pill tone={AS_TONE[a.status]}>{a.status}</Pill></KvRow><KvRow label="Condition"><Pill tone={COND_TONE[a.condition]}>{a.condition}</Pill></KvRow></div></div>
      {a.status !== 'Retired' ? <div className="flex items-end gap-2 mb-4"><label className="text-[12px] flex-1"><span className="block font-medium mb-1">Update condition</span><select className="field !h-8 text-[12.5px]" value={cond} onChange={e => setCond(e.target.value)}>{CONDS.map(c => <option key={c}>{c}</option>)}</select></label><button type="button" className="btn btn-s !h-8" disabled={busy || cond === a.condition} onClick={() => run(() => assetsApi.condition(tag, { condition: cond }))}>Save</button></div> : null}
      <SecLabel>Assignment history</SecLabel>
      {d.history.length ? <ul className="flex flex-col gap-1.5 text-[12.5px]">{d.history.map((h, i) => <li key={i} className="flex gap-2"><Icon name="dot" className="w-4 h-4 text-muted shrink-0" /><span>{fmtD(h.date)} {h.date.slice(0, 4)} · {h.action}{h.employee ? ` ${h.action === 'Returned' ? 'by' : 'to'} ${h.employee}` : ''}{h.condition ? ` (${h.condition.toLowerCase()})` : ''}{h.note && h.action !== 'Added' ? `: ${h.note}` : ''}<span className="text-muted"> · {h.by}</span></span></li>)}</ul> : <p className="text-[12.5px] text-muted">No history.</p>}
    </Modal>
  );
}
