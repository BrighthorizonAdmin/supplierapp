// Form field with label, like fld() in the original. Uncontrolled: values are read from the form on submit.
// opts: { req, span, ph, options, value, min, step, hint, max }
export default function Field({ name, label, type = 'text', req, span, ph, options = [], value, min, max, step, hint, onChange, readOnly }) {
  const id = 'm-' + name, v = value ?? '';
  let input;
  if (type === 'select') input = <select id={id} name={name} className="field !h-9" required={!!req} defaultValue={String(v)} onChange={onChange}>{options.map(op => { const [val, lab] = Array.isArray(op) ? op : [op, op]; return <option key={String(val)} value={val}>{lab}</option>; })}</select>;
  else if (type === 'textarea') input = <textarea id={id} name={name} rows={3} className="field !h-auto py-2 resize-none" placeholder={ph || ''} required={!!req} defaultValue={v} onChange={onChange} />;
  else input = <input id={id} name={name} type={type} className="field !h-9" defaultValue={type === 'file' ? undefined : v} placeholder={ph || ''} min={min} max={max} step={step} required={!!req} onChange={onChange} readOnly={readOnly} />;
  return (
    <div className={span ? 'sm:col-span-2' : ''}>
      <label htmlFor={id} className="block text-[12px] font-medium mb-1">{label}{req ? <> <span className="x-bad">*</span></> : null}</label>
      {input}
      {hint ? <p className="text-[11px] text-muted mt-1">{hint}</p> : null}
    </div>
  );
}
