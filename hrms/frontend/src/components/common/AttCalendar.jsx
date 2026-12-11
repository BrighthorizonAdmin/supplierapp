// My attendance as a month calendar: each day shows check-in/out, leave, holiday, weekend or absent.
// Other months load from the server (GET /api/attendance/mine?month=YYYY-MM) through loadAttendance.
import { useState } from 'react';
import Card from './Card.jsx';
import Icon from './Icon.jsx';
import { useStore } from '../../store/store.js';
import { loadAttendance } from '../../store/sync.js';
import { TODAY } from '../../data/constants.js';
import { monthDays, holidayOn } from '../../utils/attendance.js';
import { approvedLeaveOn, empByName, shiftOf } from '../../utils/hr.js';
import { fmtMY, fmt12, fmtHM } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';

const KIND = {
  present: ['Present', 't-good'], half: ['Half day', 't-warn'], open: ['Checked in', 't-info'], leave: ['Leave', 't-warn'],
  holiday: ['Holiday', 't-info'], absent: ['Absent', 't-bad'], off: ['Week off', ''], future: ['', ''],
};
const shiftMonth = (ym, n) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

export default function AttCalendar() {
  const { db, user } = useStore();
  const [busy, setBusy] = useState(false);
  const me = user.name, ym = db.attMonth || TODAY.slice(0, 7);
  const days = monthDays(ym), lead = (new Date(days[0] + 'T00:00').getDay() + 6) % 7; // weeks start on Monday
  const recs = new Map((db.attDays || []).filter(a => a.name === me).map(a => [a.date, a]));
  const go = n => { const m = shiftMonth(ym, n); if (m > TODAY.slice(0, 7)) return; setBusy(true); loadAttendance(m).catch(() => toast('Could not load that month')).finally(() => setBusy(false)); };

  const e = empByName(me), sh = e ? shiftOf(e) : null;
  // the server's status for the day wins; otherwise work it out from leave, holidays and the shift's weekly off
  const FROM_SERVER = { Present: 'present', Late: 'present', 'Half day': 'half', 'On leave': 'leave', Holiday: 'holiday', 'Weekly off': 'off', Absent: 'absent' };
  const dayOf = iso => {
    const a = recs.get(iso), dow = new Date(iso + 'T00:00').getDay(), hol = holidayOn(iso, me), lv = approvedLeaveOn(me, iso);
    if (a && a.in) return { k: a.out ? (/half/i.test(a.status || '') ? 'half' : 'present') : 'open', a, note: a.status === 'Late' ? 'Late' : '' };
    if (e && e.doj && iso < e.doj) return { k: 'future', note: 'Before joining' };
    if (a && FROM_SERVER[a.status]) return { k: FROM_SERVER[a.status], note: a.status === 'Holiday' && hol ? hol.name : a.status === 'On leave' && lv ? lv.type : '' };
    if (lv) return { k: 'leave', note: lv.type };
    if (hol) return { k: 'holiday', note: hol.name };
    if (dow === 0 || (dow === 6 && sh && sh.days === 'Mon–Fri')) return { k: 'off' };
    if (iso >= TODAY) return { k: 'future' };
    return { k: 'absent' };
  };
  const cells = days.map(iso => ({ iso, ...dayOf(iso) }));
  const count = k => cells.filter(c => c.k === k || (k === 'present' && (c.k === 'half' || c.k === 'open'))).length;

  return (
    <Card title="Attendance calendar" sub={`${count('present')} days present · ${count('leave')} on leave · ${count('absent')} absent`}
      action={<div className="flex items-center gap-1"><button type="button" className="icon-btn" aria-label="Previous month" onClick={() => go(-1)} disabled={busy}><Icon name="chevron-left" /></button>
        <span className="text-[12.5px] font-semibold w-[84px] text-center">{fmtMY(ym + '-01')}</span>
        <button type="button" className="icon-btn" aria-label="Next month" onClick={() => go(1)} disabled={busy || ym >= TODAY.slice(0, 7)}><Icon name="chevron-right" /></button></div>}>
      <div className={`grid grid-cols-7 gap-1 text-[11px] ${busy ? 'opacity-50' : ''}`} data-att-cal={ym}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <div key={d} className="text-center text-muted font-medium pb-1">{d}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={'x' + i} />)}
        {cells.map(c => { const [label, tone] = KIND[c.k]; return (
          <div key={c.iso} title={c.note || label} className={`rounded-[8px] min-h-[62px] p-1.5 flex flex-col gap-0.5 ${tone || 'bg-[rgb(var(--fill))]'} ${c.iso === TODAY ? 'ring-2 ring-acc' : ''} ${c.k === 'future' ? 'opacity-60' : ''}`}>
            <span className="font-semibold text-[12px]">{+c.iso.slice(8)}</span>
            {c.a ? <><span className="num">{fmt12(c.a.in)} – {c.a.out ? fmt12(c.a.out) : '…'}</span>{c.a.worked ? <span className="text-muted num">{fmtHM(c.a.worked)}</span> : null}</>
              : label || c.note ? <span className="truncate">{c.note || label}</span> : null}
          </div>
        ); })}
      </div>
      <div className="flex flex-wrap gap-3 mt-3 text-[11px] text-muted">{['present', 'leave', 'holiday', 'absent', 'off'].map(k => <span key={k} className="inline-flex items-center gap-1.5"><span className={`w-3 h-3 rounded-[3px] ${KIND[k][1] || 'bg-[rgb(var(--fill))]'}`} />{KIND[k][0]}</span>)}</div>
    </Card>
  );
}
