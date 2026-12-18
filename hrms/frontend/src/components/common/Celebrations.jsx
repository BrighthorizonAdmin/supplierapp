// HR-107 (decided 17 Dec 2026): today's and this week's celebrations. Work anniversaries of colleagues (same department or
// office; HR/Admin: everyone); birthdays only your own, or everyone's for HR and Admin (date of birth is personal). Day and
// month only – never a year of birth or an age. GET /api/announcements/celebrations.
import { useEffect, useState } from 'react';
import Card from './Card.jsx';
import Icon from './Icon.jsx';
import { announcementsApi } from '../../api/services.js';
import { fmtD } from '../../utils/format.js';

export default function Celebrations({ className = '' }) {
  const [d, setD] = useState(null);
  useEffect(() => { announcementsApi.celebrations().then(setD).catch(() => setD({ items: [] })); }, []);
  const items = d ? d.items : [];
  const say = x => x.kind === 'birthday' ? (x.me ? 'Your birthday' : 'Birthday') : `${x.years} year${x.years === 1 ? '' : 's'} with us`;
  return (
    <Card title="Celebrations" sub="Today and the next 6 days" className={className}>
      <div className="flex flex-col gap-2.5 text-[12.5px]" data-celebrations>
        {!d ? <div className="text-muted">Loading…</div> : !items.length ? <div className="text-muted">No birthdays or work anniversaries this week.</div>
          : items.map((x, i) => (
            <div key={i} className="flex items-center gap-2.5" data-celebration={x.kind}>
              <Icon name={x.kind === 'birthday' ? 'cake' : 'award'} className={`w-4 h-4 ${x.date === d.today ? 'text-acc' : 'text-muted'}`} />
              <div className="flex-1 min-w-0"><span className="font-medium">{x.me ? 'You' : x.name}</span><span className="text-muted">{` · ${say(x)}`}</span></div>
              <span className={`num text-[11.5px] ${x.date === d.today ? 'font-semibold text-acc' : 'text-muted'}`}>{x.date === d.today ? 'Today' : fmtD(x.date)}</span>
            </div>))}
      </div>
    </Card>
  );
}
