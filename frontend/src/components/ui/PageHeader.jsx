import { ArrowLeft } from 'lucide-react';

/**
 * Page hero: brand icon tile, title, subtitle and actions on the right.
 *   <PageHeader icon={ShoppingCart} title="Orders" subtitle="Track dealer orders">
 *     <button className="btn-primary">Export</button>
 *   </PageHeader>
 * Optional:
 *   badge   node shown next to the title (e.g. a StatusBadge on detail pages)
 *   back    { label, onClick } — small back link above the title
 *   compact smaller variant for detail and form pages
 */
const PageHeader = ({ icon: Icon, title, subtitle, badge, back, compact = false, children }) => (
  <div className="space-y-2">
    {back && (
      <button type="button" onClick={back.onClick} className="bv-back">
        <ArrowLeft size={14} /> {back.label || 'Back'}
      </button>
    )}
    <div className="bv-phead">
      {Icon && <span className="bv-pico"><Icon size={compact ? 17 : 20} /></span>}
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 style={compact ? { fontSize: 19 } : undefined}>{title}</h1>
          {badge}
        </div>
        {subtitle && <div className="mt-[3px] text-[12.5px]" style={{ color: 'var(--bv-muted)' }}>{subtitle}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  </div>
);

export default PageHeader;
