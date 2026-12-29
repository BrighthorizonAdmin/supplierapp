import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../../store/store.js';
import { biometricApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act, submit } from '../../utils/act.js';
import { openModal, toast } from '../../utils/ui.js';
import { fmtD } from '../../utils/format.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Button from '../../components/common/Button.jsx';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';

// HR-048: biometric devices (HR, Admin). Vendor-neutral: punches come in as a CSV export from the device software, or are pushed
// by the device (or a small bridge) to /api/biometric/push with the device's own key. Matched punches become attendance.
const ST = { Applied: 'good', Unmatched: 'warn', Locked: 'neu', Kept: 'info' };
const when = d => (d ? `${fmtD(String(d).slice(0, 10))} ${new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : 'never');

function KeyModal({ title, keyText, serial }) {
  const copy = () => navigator.clipboard && navigator.clipboard.writeText(keyText).then(() => toast('Key copied'));
  return (
    <Modal title={title} sub="Shown only once. Enter it in the device (or bridge) settings now; the HRMS keeps only a fingerprint of it." submit="Done" onSubmit={() => ''}>
      <div className="text-[12px] text-muted mb-1">Serial</div><div className="font-mono text-[13px] mb-3">{serial}</div>
      <div className="text-[12px] text-muted mb-1">Device key</div>
      <div className="flex gap-2 items-center"><code className="flex-1 break-all rounded-[8px] t-neu p-2 text-[12.5px]" data-device-key="">{keyText}</code><Button kind="s" icon="copy" onClick={copy}>Copy</Button></div>
    </Modal>
  );
}

function DeviceModal({ d, offices, onDone }) {
  let made = null; // the key of a new device, shown once after this window closes
  const onSubmit = f => submit(async () => {
    const body = { name: f.name.trim(), office: f.office, place: (f.place || '').trim(), vendor: (f.vendor || '').trim() };
    if (d) return biometricApi.update(d.id, body);
    const r = await biometricApi.create({ ...body, serial: f.serial.trim() });
    made = { key: r.key, serial: f.serial.trim(), name: body.name };
    return r;
  }).then(m => { onDone(); if (made) { const k = made; setTimeout(() => openModal(<KeyModal title={`${k.name} registered`} keyText={k.key} serial={k.serial} />), 0); } return m; });
  return (
    <Modal title={d ? `Edit ${d.name}` : 'Register a biometric device'} sub={d ? `Serial ${d.serial}` : 'One entry per device (fingerprint or face reader). A device key is made for it.'} submit={d ? 'Save' : 'Register'} onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Name" req value={d ? d.name : ''} ph="Hyderabad reception" />
        {d ? null : <Field name="serial" label="Serial number" req ph="As printed on the device" />}
        <Field name="office" label="Office" type="select" options={offices} value={d ? d.office : offices[0]} />
        <Field name="place" label="Where in the office" value={d ? d.place : ''} ph="Ground floor entrance" />
        <Field name="vendor" label="Make and model" value={d ? d.vendor : ''} ph="e.g. eSSL X990 (when known)" span />
      </FieldGrid>
    </Modal>
  );
}

function LinkModal({ device, people, userNo, onDone }) {
  const onSubmit = f => submit(() => biometricApi.setUser(device.id, { employeeId: f.emp, deviceUserId: f.uid.trim() })).then(r => { if (r) onDone(); return r; });
  return (
    <Modal title={`Link a person · ${device.name}`} sub="The user number is the one the person was enrolled under on this device." submit="Link" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="emp" label="Employee" type="select" req options={[['', 'Choose…'], ...people.map(e => [e.id, `${e.name} (${e.id})`])]} value="" />
        <Field name="uid" label="User number on the device" req value={userNo || ''} />
      </FieldGrid>
    </Modal>
  );
}

function DeviceUsers({ device, people, onChange }) {
  const [rows, setRows] = useState(null);
  const load = useCallback(() => biometricApi.users(device.id).then(r => setRows(r.items)).catch(e => toast(errorText(e))), [device.id]);
  useEffect(() => { load(); }, [load]);
  const done = () => { load(); onChange(); };
  const unlink = r => act(() => biometricApi.setUser(device.id, { employeeId: r.employeeId, deviceUserId: '' })).then(done);
  return (
    <Card title={`Who is who on ${device.name}`} sub="Each enrolled user number on the device is linked to one employee" flush className="mt-3"
      action={<Button kind="p" icon="link" data-bio-link="" onClick={() => openModal(<LinkModal device={device} people={people} onDone={done} />)}>Link a person</Button>}>
      {rows === null ? <EmptyRow>Loading…</EmptyRow> : rows.length ? <Table cols={['User number', 'Employee', '']}>{rows.map(r => <tr key={r.deviceUserId} data-bio-user={r.deviceUserId}>
        <Td className="font-mono">{r.deviceUserId}</Td><Td><div className="flex items-center gap-2"><PersonCell name={r.name} /><span className="text-[11.5px] text-muted">{r.employeeId}</span></div></Td>
        <Td className="text-right"><Button kind="s !h-7" icon="unlink" onClick={() => unlink(r)}>Unlink</Button></Td></tr>)}</Table> : <EmptyRow>Nobody linked yet.</EmptyRow>}
    </Card>
  );
}

export default function BiometricPage() {
  const { db } = useStore();
  const [data, setData] = useState(null), [sel, setSel] = useState(null), [status, setStatus] = useState('Unmatched'), [punches, setPunches] = useState(null);
  const people = db.emp.filter(e => e.st !== 'Exited' && e.isActive !== false).sort((a, b) => a.name.localeCompare(b.name));
  const load = useCallback(() => biometricApi.list().then(setData).catch(e => setData({ error: errorText(e) })), []);
  const loadPunches = useCallback(() => biometricApi.punches({ status: status === 'All' ? '' : status, limit: 100 }).then(r => setPunches(r.items)).catch(e => toast(errorText(e))), [status]);
  useEffect(() => { load(); }, [load]); useEffect(() => { loadPunches(); }, [loadPunches]);
  const refresh = () => { load(); loadPunches(); };
  const devices = (data && data.items) || [], offices = (data && data.offices) || [], device = devices.find(d => d.id === sel);
  const toggle = d => act(() => biometricApi.update(d.id, { active: !d.active })).then(refresh);
  const newKey = d => { if (!window.confirm(`Issue a new key for ${d.name}? The current key stops working at once.`)) return; act(() => biometricApi.rotateKey(d.id)).then(r => { if (r) openModal(<KeyModal title={`New key for ${d.name}`} keyText={r.key} serial={d.serial} />); }); };
  const importFile = (d, file) => { if (!file) return; const fd = new FormData(); fd.append('file', file); act(() => biometricApi.importFile(d.id, fd), { ok: () => '' }).then(r => { if (r) { toast(`${r.message}. ${r.unmatched ? `${r.unmatched} not linked yet. ` : ''}${r.duplicates ? `${r.duplicates} already there. ` : ''}${r.errorCount ? `${r.errorCount} not understood.` : ''}`); refresh(); } }); };
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return (
    <div>
      <PageHead title="Biometric devices" sub="Fingerprint and face readers per office. Their punches become attendance once each user number is linked to an employee.">
        <Button kind="p" icon="plus" data-bio-add="" onClick={() => openModal(<DeviceModal offices={offices} onDone={refresh} />)}>Register device</Button>
      </PageHead>
      <Card title="Devices" flush>
        {!data ? <EmptyRow>Loading…</EmptyRow> : data.error ? <EmptyRow>{data.error}</EmptyRow> : devices.length ? <Table cols={['Device', 'Office', 'Linked', 'Waiting to link', 'Last heard from', 'Status', '']}>{devices.map(d => (
          <tr key={d.id} data-bio-device={d.id} className={sel === d.id ? 'bg-acc/5' : ''}>
            <Td><button type="button" className="text-left" onClick={() => setSel(d.id)}><div className="font-semibold">{d.name}</div><div className="text-[11.5px] text-muted font-mono">{d.serial}{d.vendor ? ` · ${d.vendor}` : ''}</div></button></Td>
            <Td>{d.office}{d.place ? <div className="text-[11.5px] text-muted">{d.place}</div> : null}</Td>
            <Td className="num">{d.linkedUsers}</Td><Td className="num">{d.unmatched ? <Pill tone="warn">{d.unmatched}</Pill> : '0'}</Td>
            <Td className="text-[12px] text-muted whitespace-nowrap">{when(d.lastSeenAt)}</Td>
            <Td><Pill tone={d.active ? 'good' : 'neu'}>{d.active ? 'On' : 'Off'}</Pill></Td>
            <Td className="text-right whitespace-nowrap"><div className="flex gap-1.5 justify-end">
              <Button kind="s !h-7" icon="users" onClick={() => setSel(d.id)}>People</Button>
              <label className="btn btn-s !h-7 cursor-pointer"><input type="file" accept=".csv,text/csv" className="hidden" data-bio-import={d.id} onChange={ev => { importFile(d, ev.target.files[0]); ev.target.value = ''; }} />Import CSV</label>
              <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<DeviceModal d={d} offices={offices} onDone={refresh} />)}>Edit</Button>
              <Button kind="s !h-7" icon="key-round" onClick={() => newKey(d)}>New key</Button>
              <Button kind="s !h-7" onClick={() => toggle(d)}>{d.active ? 'Switch off' : 'Switch on'}</Button>
            </div></Td>
          </tr>))}</Table> : <EmptyRow>No devices yet. Register one to start.</EmptyRow>}
      </Card>
      {device ? <DeviceUsers device={device} people={people} onChange={refresh} /> : null}
      <Card title="Punches received" sub="Every punch is kept as received. Waiting ones are applied as soon as their user number is linked." flush className="mt-3"
        action={<Seg uiKey="bio-st" options={['Unmatched', 'Applied', 'Locked', 'Kept', 'All']} value={status} onChange={setStatus} />}>
        {punches === null ? <EmptyRow>Loading…</EmptyRow> : punches.length ? <Table cols={['Time', 'Device', 'User number', 'Employee', 'Status', '']}>{punches.map((p, i) => (
          <tr key={i} data-bio-punch={`${p.device}|${p.deviceUserId}|${p.at}`}>
            <Td className="num whitespace-nowrap">{p.at}</Td><Td>{p.deviceName}</Td><Td className="font-mono">{p.deviceUserId}</Td>
            <Td>{p.name ? <div className="flex items-center gap-2"><PersonCell name={p.name} /><span className="text-[11.5px] text-muted">{p.employeeId}</span></div> : <span className="text-muted">—</span>}</Td>
            <Td><Pill tone={ST[p.status] || 'neu'}>{p.status === 'Unmatched' ? 'Waiting to link' : p.status}</Pill>{p.note ? <div className="text-[11px] text-muted mt-0.5">{p.note}</div> : null}</Td>
            <Td className="text-right">{p.status === 'Unmatched' ? <Button kind="s !h-7" icon="link" onClick={() => { const d = devices.find(x => x.id === p.device); if (d) openModal(<LinkModal device={d} people={people} userNo={p.deviceUserId} onDone={refresh} />); }}>Link</Button> : null}</Td>
          </tr>))}</Table> : <EmptyRow>No punches here.</EmptyRow>}
      </Card>
      <Card title="Sending punches from a device" sub="For whoever sets up the device or its bridge (the exact device protocol depends on the make and model)" className="mt-3">
        <div className="text-[12.5px] flex flex-col gap-2">
          <div><b className="font-semibold">CSV import:</b> one punch per row: user number, date and time (<code>101,2026-12-14 09:05</code>) or user number, date, time (<code>101,2026-12-14,09:05</code>). A header row is skipped.</div>
          <div><b className="font-semibold">Push:</b> <code className="break-all">POST {origin}/api/biometric/push</code> with headers <code>X-Device-Serial</code> and <code>X-Device-Key</code> and the body <code>{'{"punches":[{"userId":"101","time":"2026-12-14 09:05"}]}'}</code> (at most 1000 per request). Times are the office's local time.</div>
        </div>
      </Card>
    </div>
  );
}
