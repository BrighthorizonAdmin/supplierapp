// Page title, subtitle and action buttons.
export default function PageHead({ title, sub, children }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div><h1 className="font-display text-[26px] leading-tight font-bold">{title}</h1>{sub ? <p className="text-[12.5px] text-muted mt-0.5">{sub}</p> : null}</div>
      <div className="flex flex-wrap items-center gap-2 max-w-full">{children}</div>
    </div>
  );
}
