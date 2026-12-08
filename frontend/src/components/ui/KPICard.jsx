import { TrendingUp, TrendingDown } from 'lucide-react';

// Card colour (top bar, tint and icon tile) from the theme palette.
const COLOR_MAP = {
  blue: '--bv-c1', green: '--bv-good', red: '--bv-bad', yellow: '--bv-c4', purple: '--bv-c3', orange: '--bv-c7',
};

/**
 * KPICard — stat card with a coloured top bar.
 * Props:
 *   title        string   — metric label
 *   value        string|number — main value
 *   icon         LucideIcon
 *   color        'blue'|'green'|'red'|'yellow'|'purple'|'orange'
 *   trend        number   — e.g. 18 or -11 (percentage)
 *   trendLabel   string   — e.g. "vs last year"
 *   subtitle     node     — small note below value
 *   onClick      function — makes the card a button
 *   active       boolean  — highlights the card (e.g. the filter it applies is on)
 */
const KPICard = ({ title, value, icon: Icon, color = 'blue', trend, trendLabel = 'vs last year', subtitle, onClick, active = false }) => {
  const Wrapper = onClick ? 'button' : 'div';

  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-pressed={onClick ? active : undefined}
      className={`bv-card bv-kpi text-left ${onClick ? 'w-full cursor-pointer transition hover:-translate-y-0.5' : ''}`}
      style={{
        '--ch': `var(${COLOR_MAP[color] || COLOR_MAP.blue})`,
        ...(active && { boxShadow: '0 0 0 2px var(--ch)' }),
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="l">{title}</p>
        {Icon && <span className="bv-sico"><Icon size={15} /></span>}
      </div>

      <p className="v" style={color === 'red' ? { color: 'var(--bv-bad)' } : undefined}>{value ?? '—'}</p>

      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px]" style={{ color: 'var(--bv-muted)' }}>
        {trend !== undefined && trend !== null && (
          <span className={`bv-pill ${trend >= 0 ? 'good' : 'bad'}`}>
            {trend >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
            {trend >= 0 ? '+' : ''}{trend}%
            <span className="font-normal" style={{ color: 'var(--bv-muted)' }}>{trendLabel}</span>
          </span>
        )}
        {subtitle && <span className="leading-snug">{subtitle}</span>}
      </div>
    </Wrapper>
  );
};

export default KPICard;
