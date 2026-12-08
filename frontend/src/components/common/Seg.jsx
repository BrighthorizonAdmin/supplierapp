// Segmented control. options: values or [label, value] pairs; label may be JSX.
export default function Seg({ options, value, onChange, uiKey, className = '', ...rest }) {
  const vals = options.map(o => Array.isArray(o) ? o : [o, o]);
  return (
    <div className={`seg ${className}`.trim()} data-key={uiKey} {...rest}>
      {vals.map(([lab, v]) => <button key={String(v)} type="button" data-val={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{lab}</button>)}
    </div>
  );
}
