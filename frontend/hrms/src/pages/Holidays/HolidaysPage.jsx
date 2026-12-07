import { useStore, update, audit, notify } from '../../store/store.js';
import { empByName, isHR, leaveBal } from '../../utils/hr.js';
import { LOCS, MON, TODAY } from '../../data/constants.js';
import { daysBetween, dowOf, fmtD } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Pill from '../../components/common/Pill.jsx';
import { EmptyRow } from '../../components/common/Table.jsx';
import Icon from "../../components/common/Icon.jsx";
import Button, { IconButton } from '../../components/common/Button.jsx';
import { HolidayModal, HOL_DESC } from '../../components/modals/ScheduleModals.jsx';
import { ApplyLeaveModal } from '../../components/modals/LeaveModals.jsx';

const typeTone = t => t === 'Optional' ? 'vio' : t === 'National' ? 'info' : t === 'Festival' ? 'warn' : 'neu';

export default function HolidaysPage() {
  const { db, user } = useStore();
  const me = empByName(user.name) || {};
  const [loc, setLoc] = useUiKey('hol-loc', isHR() ? 'All' : me.loc || 'All');
  const applies = h => (loc === 'All' || !h.loc || h.loc === 'All offices' || h.loc === loc) && (isHR() || !h.dept || h.dept === 'All departments' || h.dept === me.dep);
  const H = db.holidays.filter(applies).sort((a, b) => a.date.localeCompare(b.date));
  const next = H.find(h => h.date >= TODAY);
  const optLeft = (leaveBal(user.name).find(b => b[0] === 'Optional holiday') || [0, 0])[1];
  const del = h => { update(d => { d.holidays = d.holidays.filter(z => z.id !== h.id); audit(d, 'Holidays', `Removed holiday ${h.name} (${fmtD(h.date)})`, h.id); }); toast(`${h.name} removed`); };
  const remind = h => { update(d => { notify(d, 'calendar-days', `Reminder: ${h.name} on ${dowOf(h.date)} ${fmtD(h.date)}`); audit(d, 'Holidays', `Sent a reminder for ${h.name}`, h.id); }); toast('Reminder sent to everyone'); };

  return (
    <>
      <PageHead title="Holidays 2026" sub="Each office follows its own state calendar; some holidays apply to one department only.">
        <Seg uiKey="hol-loc" options={[['All offices', 'All'], ...LOCS.map(l => [l, l])]} value={loc} onChange={setLoc} />
        {isHR() ? <Button kind="p" icon="plus" onClick={() => openModal(<HolidayModal />)}>Add holiday</Button> : null}
      </PageHead>
      <div className="grid lg:grid-cols-[1fr_320px] gap-3 items-start">
        <Card flush>
          {H.length ? <ul className="divide-y divide-line">{H.map(h => {
            const past = h.date < TODAY, [, m, d] = h.date.split('-');
            const scope = [h.loc && h.loc !== 'All offices' ? h.loc : '', h.dept && h.dept !== 'All departments' ? h.dept : ''].filter(Boolean).join(' · ');
            const desc = h.desc || HOL_DESC[h.name];
            return (
              <li key={h.id} className={`flex items-center gap-3 px-4 py-2.5 ${past ? 'opacity-55' : ''}`}>
                <div className={`w-12 h-12 shrink-0 rounded-[10px] grid place-items-center text-center leading-none ${!past ? 'bg-acc/10' : 'bg-ink/[.04]'}`}><div><div className={`text-[10px] font-semibold uppercase ${!past ? 'text-acc' : 'text-muted'}`}>{MON[+m - 1]}</div><div className="font-display text-[15px] font-semibold num">{d}</div></div></div>
                <div className="flex-1 min-w-0"><div className="font-semibold text-[13px]">{h.name}</div><div className="text-[11.5px] text-muted">{dowOf(h.date)}day{scope ? ' · ' + scope : ''}{desc ? ' · ' + desc : ''}</div></div>
                <Pill tone={typeTone(h.type)}>{h.type}</Pill>
                <span className="w-[92px] flex justify-end gap-1">
                  {past ? <span className="text-[11.5px] text-muted">Done</span> : isHR() ? <><IconButton icon="pencil" label={'Edit ' + h.name} onClick={() => openModal(<HolidayModal id={h.id} />)} /><button type="button" className="icon-btn" aria-label={`Remove ${h.name}`} onClick={() => del(h)}><Icon name="trash-2" /></button></> : h.type === 'Optional' && optLeft > 0 ? <button type="button" className="btn btn-s !h-7" onClick={() => openModal(<ApplyLeaveModal type="Optional holiday" from={h.date} to={h.date} />)}>Apply</button> : null}
                </span>
              </li>);
          })}</ul> : <EmptyRow>No holidays for this office.</EmptyRow>}
        </Card>
        <div className="flex flex-col gap-3">
          <Card title="Next holiday">
            {next ? <><div className="font-display text-[17px] font-semibold">{next.name}</div><div className="text-[12.5px] text-muted mt-1">{dowOf(next.date)}day, {fmtD(next.date)} · {next.type.toLowerCase()}</div><div className="mt-3 text-[12px] t-info rounded-lg p-3">In {daysBetween(TODAY, next.date)} days. You have {optLeft} optional holiday{optLeft === 1 ? '' : 's'} left this year.</div>{isHR() ? <div className="mt-3"><Button icon="bell-ring" onClick={() => remind(next)}>Remind everyone</Button></div> : null}</> : <div className="text-muted text-[12.5px]">No upcoming holidays.</div>}
          </Card>
          <Card title="This year">
            <div className="grid grid-cols-3 gap-2 text-center">{[[H.filter(h => h.type !== 'Optional').length, 'Fixed'], [H.filter(h => h.type === 'Optional').length, 'Optional'], [H.filter(h => h.date >= TODAY).length, 'Left']].map(([a, b]) => <div key={b} className="rounded-[10px] bg-ink/[.04] py-3"><div className="font-display text-[17px] font-semibold">{a}</div><div className="text-[11.5px] text-muted">{b}</div></div>)}</div>
          </Card>
        </div>
      </div>
    </>
  );
}
