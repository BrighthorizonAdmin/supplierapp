import { useState } from 'react';
import { useStore } from '../../store/store.js';
import { atOffice } from '../../utils/attendance.js';
import { empByName, isHR } from '../../utils/hr.js';
import { MON, TODAY } from '../../data/constants.js';
import { daysBetween, dowOf, fmtD } from '../../utils/format.js';
import { openModal, useUiKey } from '../../utils/ui.js';
import { holidaysApi } from '../../api/services.js';
import { act } from '../../utils/act.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Pill from '../../components/common/Pill.jsx';
import { EmptyRow } from '../../components/common/Table.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import { HolidayModal, OfficeModal, HOL_DESC } from '../../components/modals/ScheduleModals.jsx';
import { ApplyLeaveModal } from '../../components/modals/LeaveModals.jsx';

const typeTone = t => t === 'Optional' ? 'vio' : t === 'National' ? 'info' : t === 'Festival' ? 'warn' : 'neu';
const YEAR = TODAY.slice(0, 4), NEXT_YEAR = String(+YEAR + 1);

export default function HolidaysPage() {
  const { db, user, loading } = useStore();
  const hr = isHR(), me = empByName(user.name) || {};
  const [pick, setSt] = useUiKey('hol-st', null);
  // HR picks any state's list (or all of them); everyone else sees the list of their own office's state
  const st = hr ? (pick === 'All' || db.holStates.includes(pick) ? pick : db.holStates.includes(db.myState) ? db.myState : 'All') : db.myState;
  // HRM-009: HR can look at one branch's calendar; everyone else already gets only their own
  const [br, setBr] = useState(''), branch = db.offices.find(o => o.active && o.name === br && (st === 'All' || o.state === st));
  // this year and next (the store loads both, so January's holidays can be planned in December)
  const [pickYear, setYear] = useUiKey('hol-year', YEAR), year = [YEAR, NEXT_YEAR].includes(pickYear) ? pickYear : YEAR;
  const inList = db.holidays.filter(h => (st === 'All' || h.state === st) && (!branch || (h.state === branch.state && atOffice(h, branch.name)))).sort((a, b) => a.date.localeCompare(b.date) || a.state.localeCompare(b.state));
  const H = inList.filter(h => h.date.startsWith(year));
  const next = inList.find(h => h.date >= TODAY && h.type !== 'Optional');
  const nextYearCount = inList.filter(h => h.date.startsWith(NEXT_YEAR)).length;
  const opt = db.optHol, optLeft = opt ? opt.remaining : 0;
  const offs = db.offices.filter(o => o.active && (st === 'All' || o.state === st));
  const del = h => act(() => holidaysApi.remove(h.id), { reload: ['schedule'] });
  const remind = h => act(() => holidaysApi.notify(h.id), { reload: ['schedule'] });
  const sub = hr ? 'One list per state, plus holidays for single offices. Choose an office to see its own calendar.'
    : db.myState ? `Your office (${me.loc || '—'}) follows the ${db.myState} holiday list.` : db.holNotice || 'Loading your holiday list…';

  return (
    <>
      <PageHead title={`Holidays ${year}${st && st !== 'All' ? ' · ' + st : ''}`} sub={sub}>
        <Seg uiKey="hol-year" options={[[YEAR, YEAR], [nextYearCount ? `${NEXT_YEAR} (${nextYearCount})` : NEXT_YEAR, NEXT_YEAR]]} value={year} onChange={setYear} />
        {hr && db.holStates.length ? <Seg uiKey="hol-st" options={[['All states', 'All'], ...db.holStates.map(s => [s, s])]} value={st} onChange={setSt} /> : null}
        {hr ? <select aria-label="Office calendar" className="field !h-8 !w-auto text-[12.5px]" value={branch ? br : ''} onChange={ev => setBr(ev.target.value)}><option value="">All offices</option>{db.offices.filter(o => o.active && (st === 'All' || o.state === st)).map(o => <option key={o.name}>{o.name}</option>)}</select> : null}
        {hr ? <><Button icon="building-2" onClick={() => openModal(<OfficeModal />)}>Add office</Button><Button kind="p" icon="plus" onClick={() => openModal(<HolidayModal state={st} />)}>Add holiday</Button></> : null}
      </PageHead>
      <div className="grid lg:grid-cols-[1fr_320px] gap-3 items-start">
        <Card flush>
          {H.length ? <ul className="divide-y divide-line">{H.map(h => {
            const past = h.date < TODAY, [, m, d] = h.date.split('-');
            const scope = [st === 'All' ? h.state : '', h.dept && h.dept !== 'All departments' ? h.dept + ' only' : '', h.offices && h.offices.length ? h.offices.join(', ') + ' only' : ''].filter(Boolean).join(' · ');
            const desc = h.desc || HOL_DESC[h.name];
            return (
              <li key={h.id} className={`flex items-center gap-3 px-4 py-2.5 ${past ? 'opacity-55' : ''}`}>
                <div className={`w-12 h-12 shrink-0 rounded-[10px] grid place-items-center text-center leading-none ${!past ? 'bg-acc/10' : 'bg-ink/[.04]'}`}><div><div className={`text-[10px] font-semibold uppercase ${!past ? 'text-acc' : 'text-muted'}`}>{MON[+m - 1]}</div><div className="font-display text-[15px] font-semibold num">{d}</div></div></div>
                <div className="flex-1 min-w-0"><div className="font-semibold text-[13px]">{h.name}</div><div className="text-[11.5px] text-muted">{dowOf(h.date)}day{dowOf(h.date) === 'Sun' ? ' · falls on a Sunday' : ''}{scope ? ' · ' + scope : ''}{desc ? ' · ' + desc : ''}</div></div>
                <Pill tone={typeTone(h.type)}>{h.type}</Pill>
                <span className="w-[92px] flex justify-end gap-1">
                  {past ? <span className="text-[11.5px] text-muted">Done</span> : hr ? <><IconButton icon="pencil" label={'Edit ' + h.name} onClick={() => openModal(<HolidayModal id={h.id} />)} /><button type="button" className="icon-btn" aria-label={`Remove ${h.name}`} onClick={() => del(h)}><Icon name="trash-2" /></button></> : h.type === 'Optional' && optLeft > 0 ? <button type="button" className="btn btn-s !h-7" onClick={() => openModal(<ApplyLeaveModal type="Optional holiday" from={h.date} to={h.date} />)}>Apply</button> : null}
                </span>
              </li>);
          })}</ul> : <EmptyRow>{loading ? 'Loading holidays…' : st === 'All' ? `No holidays added for ${year} yet.` : st ? `No holidays in the ${st} list for ${year} yet.` : 'No holiday list for your office yet.'}</EmptyRow>}
        </Card>
        <div className="flex flex-col gap-3">
          <Card title="Next holiday">
            {next ? <><div className="font-display text-[17px] font-semibold">{next.name}</div><div className="text-[12.5px] text-muted mt-1">{dowOf(next.date)}day, {fmtD(next.date)} · {next.type.toLowerCase()}{st === 'All' ? ' · ' + next.state : ''}</div><div className="mt-3 text-[12px] t-info rounded-lg p-3">In {daysBetween(TODAY, next.date)} days.{opt ? ` You have ${optLeft} optional holiday${optLeft === 1 ? '' : 's'} left this year.` : ''}</div>{hr ? <div className="mt-3"><Button icon="bell-ring" onClick={() => remind(next)}>Remind everyone</Button>{next.state ? <div className="text-[11px] text-muted mt-1.5">Emails everyone in {next.state} offices it applies to</div> : null}</div> : null}</> : <div className="text-muted text-[12.5px]">No upcoming holidays.</div>}
          </Card>
          <Card title={st === 'All' ? 'This year' : 'This list'}>
            <div className="grid grid-cols-3 gap-2 text-center">{[[H.filter(h => h.type !== 'Optional').length, 'Fixed'], [H.filter(h => h.type === 'Optional').length, 'Optional'], [H.filter(h => h.date >= TODAY).length, 'Left']].map(([a, b]) => <div key={b} className="rounded-[10px] bg-ink/[.04] py-3"><div className="font-display text-[17px] font-semibold">{a}</div><div className="text-[11.5px] text-muted">{b}</div></div>)}</div>
            <div className="mt-3 text-[12px]"><div className="text-muted mb-1">{st === 'All' ? 'Offices' : 'Offices on this list'}</div>
              {offs.length ? offs.map(o => <div key={o.name} className="flex items-center gap-2 py-0.5"><Icon name="building-2" className="w-3.5 h-3.5 text-muted" />{o.name}<span className="text-muted">· {o.state || 'state not set'} · {o.employees} {o.employees === 1 ? 'person' : 'people'}</span></div>) : <div className="text-muted">No office in this state yet</div>}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
