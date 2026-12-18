// HR-077: salary files for any bank. HR and Admin choose the format, check the preview and make the file; the history keeps every
// file with its transaction references. A salary can be in only one live file for a month (checked by the server).
import { useCallback, useEffect, useState } from 'react';
import { payrollApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act, submit } from '../../utils/act.js';
import { saveResponse } from '../../utils/docs.js';
import { closeModal, openModal, toast } from '../../utils/ui.js';
import { addDays, fmtD, fmtMY, inr } from '../../utils/format.js';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';
import Card from '../../components/common/Card.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Button from '../../components/common/Button.jsx';

export const FORMAT_STATUS = {
  validated: ['good', 'Accepted by the bank'], published: ['warn', 'From the bank’s published document · not validated'], entered: ['warn', 'Entered from the bank’s document · not validated'], list: ['neu', 'Not a bank upload format'],
};
const get = id => payrollApi.salaryFile(id).then(r => saveResponse(r)).then(n => toast(`${n} downloaded. It has full account numbers: keep it safe and delete it after uploading.`));

function SalaryFileModal({ ym, onDone }) {
  const [list, setList] = useState(null), [format, setFormat] = useState(''), [p, setP] = useState(null), [err, setErr] = useState('');
  const [date, setDate] = useState(''), [leave, setLeave] = useState(false), [test, setTest] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { payrollApi.bankFormats().then(setList).catch(e => setErr(errorText(e))); }, []);
  useEffect(() => {
    if (!format) return undefined;
    let live = true; setP(null); setErr(''); setLeave(false); setTest(false);
    payrollApi.salaryPreview(ym, format).then(r => { if (live) { setP(r); setDate(d => d || r.today); } }).catch(e => live && setErr(errorText(e)));
    return () => { live = false; };
  }, [ym, format]);
  const f = p && p.format, missing = f ? f.missing : [], needsTest = f && !['validated', 'list'].includes(f.status);
  const can = p && p.count > 0 && !missing.length && (!p.problems || leave) && (!needsTest || test) && !busy;
  const make = async () => {
    setBusy(true);
    try { const r = await payrollApi.makeSalaryFile(ym, { format, count: p.count, total: p.total, date, leaveOutProblems: leave, acceptUnvalidated: test }); onDone(); closeModal(); await get(r.exportId); onDone(); }
    catch (e) { toast(errorText(e)); payrollApi.salaryPreview(ym, format).then(setP).catch(() => {}); } finally { setBusy(false); }
  };
  const order = { problem: 0, ready: 1, 'left out': 2 };
  return (
    <Modal title={`Salary file · ${fmtMY(ym)}`} sub="Each bank has its own file. Check the payments, then make the file." wide footer={<><button type="button" className="btn btn-s" onClick={closeModal}>Close</button><button type="button" className="btn btn-p disabled:opacity-40" disabled={!can} onClick={make}>{busy ? 'Making the file…' : p ? `Make file: ${p.count} payment${p.count === 1 ? '' : 's'}, ${inr(p.total)}` : 'Make file'}</button></>}>
      <label className="block text-[12px] font-medium mb-1" htmlFor="bankFormat">Bank the salaries are paid from</label>
      <select id="bankFormat" className="field !h-9" value={format} onChange={e => setFormat(e.target.value)}>
        <option value="">{list ? 'Choose a bank format' : 'Loading…'}</option>
        {list ? <><optgroup label="Available">{list.items.map(x => <option key={x.key} value={x.key}>{`${x.bank} · ${x.name}`}</option>)}</optgroup>
          <optgroup label="Format needed from the bank">{list.needsSpec.map(x => <option key={x.bank} disabled>{x.bank}</option>)}</optgroup></> : null}
      </select>
      {err ? <p className="text-[12.5px] x-bad mt-3">{err}</p> : null}
      {format && !p && !err ? <p className="text-[12.5px] text-muted mt-3">Checking bank details…</p> : null}
      {p ? <div className="mt-3 flex flex-col gap-3" data-salary-preview="">
        <div className="flex flex-wrap items-center gap-2 text-[12px]"><Pill tone={FORMAT_STATUS[f.status][0]}>{FORMAT_STATUS[f.status][1]}</Pill><span className="text-muted">{`${p.count} ready · ${inr(p.total)}${p.problems ? ` · ${p.problems} with problems` : ''}`}</span></div>
        {f.notes.length ? <ul className="text-[12px] text-muted list-disc pl-4">{f.notes.map(n => <li key={n}>{n}</li>)}</ul> : null}
        {missing.length ? <div className="rounded-[10px] t-bad p-3 text-[12.5px]"><b>Company details are missing.</b> Admin adds them in Settings › Bank formats.<ul className="list-disc pl-4">{missing.map(m => <li key={m}>{m}</li>)}</ul></div> : null}
        <Table cols={['Employee', 'Bank', 'IFSC', 'Account', { t: 'Amount', r: 1 }, 'Check']}>
          {[...p.items].sort((a, b) => order[a.status] - order[b.status]).map(x => <tr key={x.employeeId} data-pay={x.employeeId} className={x.status === 'left out' ? 'opacity-60' : ''}>
            <Td><div className="font-semibold">{x.name}</div><div className="font-mono">{x.employeeId}</div></Td><Td>{x.bankName || '—'}</Td><Td className="font-mono">{x.ifsc || '—'}</Td><Td className="font-mono whitespace-nowrap">{x.account || '—'}</Td><Td className="text-right num">{inr(x.amount)}</Td>
            <Td>{x.status === 'ready' ? <Pill tone="good">{x.mode}</Pill> : x.status === 'left out' ? <span className="text-muted text-[11.5px]">{x.reason}</span> : null}{x.errors.map(e => <div key={e} className="x-bad text-[11.5px]">{e}</div>)}{x.warnings.map(w => <div key={w} className="x-warn text-[11.5px]">{w}</div>)}</Td>
          </tr>)}
        </Table>
        <label className="block text-[12px] font-medium max-w-[200px]">Payment date<input type="date" name="payDate" className="field !h-9 mt-1" value={date} min={p.today} max={addDays(p.today, 30)} onChange={e => setDate(e.target.value)} /></label>
        {p.problems ? <label className="flex items-start gap-2 text-[12.5px]"><input type="checkbox" name="leaveOut" className="mt-0.5" checked={leave} onChange={e => setLeave(e.target.checked)} />{`Leave out the ${p.problems} with problems. They can go into another file once their details are fixed.`}</label> : null}
        {needsTest ? <label className="flex items-start gap-2 text-[12.5px]"><input type="checkbox" name="testUpload" className="mt-0.5" checked={test} onChange={e => setTest(e.target.checked)} />The bank has not confirmed this format yet. I will check that the bank reads the file correctly before anyone approves the payment.</label> : null}
      </div> : null}
    </Modal>
  );
}

function LinesModal({ x }) {
  return (
    <Modal title={`${x.id} · ${x.bank}`} sub={`${x.formatName} · payment date ${fmtD(x.paymentDate)} ${x.paymentDate.slice(0, 4)}`} wide footer={null}>
      <Table cols={['Reference', 'Employee', 'Bank account', 'Type', { t: 'Amount', r: 1 }]}>{x.lines.map(l => <tr key={l.reference}><Td className="font-mono whitespace-nowrap">{l.reference}</Td><Td><div className="font-semibold">{l.name}</div><div className="font-mono">{l.employeeId}</div></Td><Td><div className="font-mono whitespace-nowrap">{`${l.account} · ${l.ifsc}`}</div><div className="text-[11px] text-muted">{l.bankName}</div></Td><Td>{l.mode}</Td><Td className="text-right num">{inr(l.amount)}</Td></tr>)}</Table>
      {x.leftOut.length ? <div className="mt-3 text-[12.5px]"><b>Left out</b><ul className="list-disc pl-4 text-muted">{x.leftOut.map(l => <li key={l.employeeId}>{`${l.name} · ${inr(l.amount)} · ${l.reason}`}</li>)}</ul></div> : null}
      <p className="text-[11px] text-muted mt-3 break-all">{`${x.fileName} · SHA-256 ${x.sha256}`}</p>
    </Modal>
  );
}

function CancelModal({ x, onDone }) {
  const onSubmit = d => { if (d.sure !== 'on') { toast('Confirm that the bank has not paid this file'); return false; } return submit(() => payrollApi.cancelSalaryFile(x.id, d.reason)).then(m => { onDone(); return m; }); };
  return (
    <Modal title={`Cancel ${x.id}`} sub={`${x.count} salaries, ${inr(x.total)}. They can then go into a new file.`} submit="Cancel this file" danger onSubmit={onSubmit}>
      <FieldGrid><Field name="reason" label="Reason" type="textarea" req span /></FieldGrid>
      <label className="flex items-start gap-2 text-[12.5px] mt-3"><input type="checkbox" name="sure" className="mt-0.5" />I checked with the bank: this file was not paid and will not be uploaded. If it was, these people would be paid twice.</label>
    </Modal>
  );
}

export default function SalaryFilesCard({ ym, step, admin }) {
  const [items, setItems] = useState(null), [err, setErr] = useState('');
  const load = useCallback(() => payrollApi.salaryFiles(ym).then(r => { setItems(r.items); setErr(''); }).catch(e => setErr(errorText(e))), [ym]);
  useEffect(() => { setItems(null); if (step >= 4) load(); }, [load, step]);
  if (step < 4) return null;
  const again = x => act(() => get(x.id).then(load));
  return (
    <Card title="Salary files" sub="One live file per person a month. References are in the file and kept here" flush action={<Button icon="landmark" onClick={() => openModal(<SalaryFileModal ym={ym} onDone={load} />)}>Make salary file</Button>}>
      {err ? <EmptyRow><span className="x-bad">{err}</span></EmptyRow> : !items ? <EmptyRow>Loading…</EmptyRow> : items.length ? <Table cols={['File', 'Made', { t: 'Payments', r: 1 }, { t: 'Total', r: 1 }, 'Status', '']}>{items.map(x => <tr key={x.id} data-export={x.id}>
        <Td><button type="button" className="text-left hover:underline" onClick={() => openModal(<LinesModal x={x} />)}><div className="font-semibold">{`${x.id} · ${x.bank}`}</div><div className="text-[11.5px] text-muted font-mono">{x.reference}</div></button></Td>
        <Td><div>{new Date(x.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div><div className="text-[11.5px] text-muted">{x.by}</div></Td><Td className="text-right num">{x.count}</Td><Td className="text-right num">{inr(x.total)}</Td>
        <Td>{x.cancelled ? <><Pill tone="neu">Cancelled</Pill><div className="text-[11.5px] text-muted">{x.cancelled.reason}</div></> : <><Pill tone="good">Live</Pill><div className="text-[11.5px] text-muted">{`Downloaded ${x.downloads.length}×${x.leftOut.length ? ` · ${x.leftOut.length} left out` : ''}`}</div></>}</Td>
        <Td className="text-right whitespace-nowrap">{x.cancelled ? null : <span className="inline-flex gap-1.5"><Button kind="s !h-7" icon="download" onClick={() => again(x)}>Download</Button>{admin ? <Button kind="s !h-7" icon="x" onClick={() => openModal(<CancelModal x={x} onDone={load} />)}>Cancel</Button> : null}</span>}</Td>
      </tr>)}</Table> : <EmptyRow>No salary file has been made for this month.</EmptyRow>}
    </Card>
  );
}
