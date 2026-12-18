// HR-077: the bank formats for salary files. Admin enters the company's details, adds a format from the bank's own document, and
// records when the bank has accepted a test upload. HR can see them.
import { useCallback, useEffect, useState } from 'react';
import { payrollApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act, submit } from '../../utils/act.js';
import { openModal } from '../../utils/ui.js';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';
import Card from '../../components/common/Card.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import RejectModal from '../../components/modals/RejectModal.jsx';
import { FORMAT_STATUS } from '../Payroll/SalaryFiles.jsx';

function SetupModal({ x, onDone }) {
  return (
    <Modal title={`${x.bank}: company details`} sub="Used in every salary file in this format. The account number is stored encrypted." submit="Save details" onSubmit={d => submit(() => payrollApi.saveBankSetup(x.key, d)).then(m => { onDone(); return m; })}>
      <FieldGrid>{x.setupFields.map(f => <Field key={f.key} name={f.key} label={f.label} hint={f.hint} req={!(f.key === 'debitAccount' && x.setup.debitAccount)} ph={f.key === 'debitAccount' && x.setup.debitAccount ? `${x.setup.debitAccount} (leave blank to keep)` : ''} value={f.key === 'debitAccount' ? '' : x.setup[f.key]} />)}</FieldGrid>
    </Modal>
  );
}

const blank = () => ({ field: 'account', text: '', max: '', required: true, title: '' });
function Columns({ label, rows, setRows, fields, fixed }) {
  const set = (i, k, v) => setRows(r => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <div className="mt-4"><div className="text-[12px] font-semibold mb-1.5">{label}</div>
      {rows.map((r, i) => <div key={i} className="grid grid-cols-[1.6fr_1fr_80px_auto_32px] gap-2 mb-2 items-center">
        <select aria-label={`${label} ${i + 1}`} className="field !h-8 text-[12.5px]" value={r.field} onChange={e => set(i, 'field', e.target.value)}><option value="">Fixed text</option>{fields.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}</select>
        {r.field ? <input aria-label={`${label} ${i + 1} title`} className="field !h-8 text-[12.5px]" placeholder="Column title" value={r.title} onChange={e => set(i, 'title', e.target.value)} /> : <input aria-label={`${label} ${i + 1} text`} className="field !h-8 text-[12.5px]" placeholder="Text as it is" value={r.text} onChange={e => set(i, 'text', e.target.value)} />}
        <input aria-label={`${label} ${i + 1} length`} type="number" min={1} max={500} className="field !h-8 text-[12.5px]" placeholder={fixed ? 'Width' : 'Max'} value={r.max} onChange={e => set(i, 'max', e.target.value)} />
        <label className="text-[11.5px] inline-flex items-center gap-1"><input type="checkbox" checked={r.required} onChange={e => set(i, 'required', e.target.checked)} />Must be filled</label>
        <IconButton icon="x" label={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => setRows(x => x.filter((_, j) => j !== i))} />
      </div>)}
      <Button kind="g !h-8" icon="plus" onClick={() => setRows(r => [...r, blank()])}>Add column</Button>
    </div>
  );
}
function FormatModal({ fields, preset = {}, onDone }) {
  const [cols, setCols] = useState(['name', 'account', 'ifsc', 'amount', 'reference'].map(field => ({ ...blank(), field }))), [head, setHead] = useState([]), [fixed, setFixed] = useState(false);
  const onSubmit = d => submit(() => payrollApi.addBankFormat({ ...d, layout: fixed ? 'fixed' : 'delimited', titles: d.titles === 'yes', columns: cols, header: head })).then(m => { onDone(); return m; });
  return (
    <Modal title="Add a bank format" sub="Copy the columns exactly from the document the bank gave you, in the same order." wide submit="Save format" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="bank" label="Bank" req value={preset.bank || ''} /><Field name="name" label="Name of this format" req ph="e.g. Salary NEFT upload" />
        <Field name="ifscPrefix" label="Bank's IFSC letters" req ph="e.g. HDFC" value={preset.ifscPrefix || ''} /><Field name="specTitle" label="Bank document and its date" req ph="e.g. Bulk upload spec v2, Nov 2026" />
        <label className="block text-[12px] font-medium">Columns are<select name="layoutPick" className="field !h-9 mt-1" value={fixed ? 'fixed' : 'sep'} onChange={e => setFixed(e.target.value === 'fixed')}><option value="sep">Separated by a character</option><option value="fixed">Fixed width</option></select></label>
        {fixed ? <div /> : <Field name="delimiter" label="Separator" type="select" options={[['comma', 'Comma ,'], ['pipe', 'Pipe |'], ['semicolon', 'Semicolon ;'], ['tab', 'Tab'], ['caret', 'Caret ^'], ['tilde', 'Tilde ~'], ['hash', 'Hash #']]} />}
        <Field name="ext" label="File type" type="select" options={['txt', 'csv']} /><Field name="titles" label="Line with column titles" type="select" options={[['no', 'No'], ['yes', 'Yes']]} />
        <Field name="otherCode" label="Code for NEFT" ph="e.g. NEFT or N" /><Field name="ownCode" label="Code for an account in the same bank" ph="Ask the bank" />
      </FieldGrid>
      <Columns label="First line (if the bank needs one)" rows={head} setRows={setHead} fields={fields.filter(f => f.who === 'file')} fixed={fixed} />
      <Columns label="Payment columns" rows={cols} setRows={setCols} fields={fields} fixed={fixed} />
    </Modal>
  );
}

export default function BankFormatsTab({ admin }) {
  const [d, setD] = useState(null), [err, setErr] = useState('');
  const load = useCallback(() => payrollApi.bankFormats().then(setD).catch(e => setErr(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  if (err) return <Card><p className="text-[12.5px] x-bad">{err}</p></Card>;
  if (!d) return <Card><p className="text-[12.5px] text-muted">Loading…</p></Card>;
  const add = preset => openModal(<FormatModal fields={d.fields} preset={preset} onDone={load} />);
  const confirm = x => openModal(<RejectModal title={`${x.bank} accepted the format`} submit="Record" onReject={note => submit(() => payrollApi.validateBankFormat(x.key, true, note)).then(m => { load(); return m; })} />);
  return (
    <>
      <Card title="Bank formats for salary files" sub="A format is validated only after the bank has accepted a file made here" flush action={admin ? <Button icon="plus" onClick={() => add()}>Add a bank format</Button> : null}>
        <Table cols={['Bank', 'Status', 'Company details', 'Where the format comes from', '']}>{d.items.map(x => <tr key={x.key} data-format={x.key}>
          <Td><div className="font-semibold">{x.bank}</div><div className="text-[11.5px] text-muted">{x.name}</div></Td>
          <Td><Pill tone={FORMAT_STATUS[x.status][0]}>{FORMAT_STATUS[x.status][1]}</Pill>{x.validated ? <div className="text-[11.5px] text-muted mt-1">{`${x.validated.by}: ${x.validated.note}`}</div> : null}</Td>
          <Td>{!x.setupFields.length ? <span className="text-muted">None needed</span> : x.missing.length ? <span className="x-warn">Not complete</span> : <span className="font-mono">{[x.setup.debitAccount, x.setup.corporateId].filter(Boolean).join(' · ')}</span>}</Td>
          <Td className="text-[12px] max-w-[260px]">{x.source.url ? <a className="hover:underline" href={x.source.url} target="_blank" rel="noopener noreferrer">{x.source.title}</a> : x.source.title}{x.source.dated ? <span className="text-muted">{` (${x.source.dated})`}</span> : null}</Td>
          <Td className="text-right">{admin ? <span className="inline-flex flex-wrap justify-end gap-1.5">{x.setupFields.length ? <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<SetupModal x={x} onDone={load} />)}>Details</Button> : null}{x.status === 'list' ? null : x.validated ? <Button kind="s !h-7" onClick={() => act(() => payrollApi.validateBankFormat(x.key, false)).then(load)}>Not valid any more</Button> : <Button kind="s !h-7" icon="check" onClick={() => confirm(x)}>Bank accepted it</Button>}{x.custom ? <Button kind="s !h-7" icon="trash-2" onClick={() => act(() => payrollApi.removeBankFormat(x.key)).then(load)}>Remove</Button> : null}</span> : null}</Td>
        </tr>)}</Table>
      </Card>
      <div className="mt-3"><Card title="Format needed from the bank" sub="These banks do not publish their file layout, so no file is made until it is entered from the bank's own document" flush>
        {d.needsSpec.length ? <Table cols={['Bank', 'What we found', '']}>{d.needsSpec.map(n => <tr key={n.bank} data-needs={n.ifscPrefix}><Td className="font-semibold whitespace-nowrap">{n.bank}</Td><Td className="text-muted">{n.note}</Td><Td className="text-right">{admin ? <Button kind="s !h-7" icon="plus" onClick={() => add(n)}>Enter format</Button> : null}</Td></tr>)}</Table> : <EmptyRow>None.</EmptyRow>}
      </Card></div>
    </>
  );
}
