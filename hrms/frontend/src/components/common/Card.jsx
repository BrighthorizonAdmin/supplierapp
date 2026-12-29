// White panel with optional title, subtitle and action, like card() in the original.
export default function Card({ title, sub, action, flush, className = '', children }) {
  return (
    <section className={`panel ${className}`}>
      {title ? <header className="flex flex-wrap md:flex-nowrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-3 pb-2"><div><h3 className="font-display text-[13px] font-semibold">{title}</h3>{sub ? <p className="text-[11.5px] text-muted mt-px">{sub}</p> : null}</div>{action || null}</header> : null}
      <div className={flush ? '' : 'px-4 pb-4'}>{children}</div>
    </section>
  );
}
