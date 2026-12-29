import { useCallback, useEffect, useState } from 'react';
import { useStore, getDB } from '../../store/store.js';
import { openModal, toast } from '../../utils/ui.js';
import { fmtDY } from '../../utils/format.js';
import { accessApi } from '../../api/services.js';
import { errorText, serverPending, PENDING_TEXT } from '../../api/client.js';
import { HR_NAV, HR_ACCESS } from '../../data/constants.js';
import { act, submit } from '../../utils/act.js';
import { signOut } from '../../store/session.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';

const ROLE_LABEL = { ADMIN: 'Admin', HR: 'HR', MANAGER: 'Manager', EMPLOYEE: 'Employee' };
const tone = v => v === '—' ? '' : /^(Full|All)/.test(v) ? 'good' : /Team|team|Own openings|Own joiners/.test(v) ? 'info' : /^View|view/.test(v) ? 'neu' : /approve|Prepare/.test(v) ? 'warn' : 'vio';
const when = d => (d ? `${fmtDY(String(d).slice(0, 10))} ${new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : '—');

// Invite: a login with one of the four HRMS roles; the person sets their own password with "Forgot password"
function InviteModal({ users, onDone }) {
  const linked = new Set(users.map(u => u.employeeId).filter(Boolean));
  const people = getDB().emp.filter(e => e.st !== 'Exited' && !linked.has(e.id));
  const onSubmit = d => submit(() => accessApi.invite({ employeeId: d.emp || undefined, name: d.name, email: d.email, role: d.role })).then(m => { onDone(); return m; });
  return (
    <Modal title="Invite user" sub="They set their own password with “Forgot password” on the sign-in page. Access follows the role." submit="Send invite" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="emp" label="Employee record" type="select" span options={[['', 'Not linked to an employee'], ...people.map(e => [e.id, `${e.name} · ${e.id}`])]} hint="Links the login so they see their own records" />
        <Field name="name" label="Name (if not linked)" span />
        <Field name="email" label="Work email" type="email" req ph="name@yourcompany.in" />
        <Field name="role" label="Role" type="select" options={Object.entries(ROLE_LABEL).map(([k, v]) => [k, v])} value="EMPLOYEE" />
      </FieldGrid>
    </Modal>
  );
}

// HRM-002: which employee record a login belongs to
function LinkModal({ u, users, onDone }) {
  const taken = new Set(users.filter(x => x.id !== u.id).map(x => x.employeeId).filter(Boolean));
  const people = getDB().emp.filter(e => e.id === u.employeeId || (e.st !== 'Exited' && e.isActive !== false && !taken.has(e.id)));
  return (
    <Modal title={`Employee of ${u.name}`} sub="The person sees this employee's profile, leave, attendance and payslips as their own. They are signed out and sign in again." submit="Save" onSubmit={d => submit(() => accessApi.setEmployee(u.id, d.emp), { reload: ['core'] }).then(m => { onDone(); return m; })}>
      <Field name="emp" label="Employee record" type="select" options={[['', 'Not linked to an employee'], ...people.map(e => [e.id, `${e.name} · ${e.id}`])]} value={u.employeeId || ''} hint="People who already have a login are not listed" />
    </Modal>
  );
}

function ActivityModal({ id }) {
  const [d, setD] = useState({ loading: true });
  useEffect(() => { accessApi.activity(id).then(setD).catch(err => setD({ error: errorText(err) })); }, [id]);
  return (
    <Modal title={d.user ? `${d.user.name} · activity` : 'Activity'} wide>
      {d.loading ? <p className="text-[12.5px] text-muted">Loading…</p> : d.error ? <p className="text-[12.5px] x-bad">{d.error}</p> : <>
        <p className="text-[12.5px] mb-3">{d.user.email} · {ROLE_LABEL[d.user.role]} · last sign-in {when(d.user.lastLoginAt)}</p>
        <div className="text-[11px] font-semibold uppercase tracking-[.06em] text-muted mb-1">Sessions</div>
        {d.sessions.length ? <ul className="text-[12px] flex flex-col gap-1 mb-4">{d.sessions.map((s, i) => <li key={i}>{s.device} · {s.ip} · started {when(s.started)} · {s.ended ? `ended ${when(s.ended)} (${s.endedBecause})` : `last seen ${when(s.lastSeen)}`}</li>)}</ul> : <p className="text-[12.5px] text-muted mb-4">Never signed in.</p>}
        <div className="text-[11px] font-semibold uppercase tracking-[.06em] text-muted mb-1">Audit log</div>
        {d.audit.length ? <ul className="text-[12px] flex flex-col gap-1 max-h-64 overflow-y-auto scroll-thin">{d.audit.map((a, i) => <li key={i}><span className="text-muted">{when(a.when)}</span> · {a.who}: {a.action}</li>)}</ul> : <p className="text-[12.5px] text-muted">Nothing recorded.</p>}
      </>}
    </Modal>
  );
}

export default function AccessPage() {
  useStore();
  const [d, setD] = useState({ loading: true });
  const [edit, setEdit] = useState(false);
  const load = useCallback(async () => {
    try {
      const [u, p, s, pol] = await Promise.all([accessApi.users(), accessApi.permissions(), accessApi.sessions(), accessApi.policy()]);
      setD({ users: u.items, perms: p, sessions: s.items, policy: pol });
    } catch (err) { setD({ error: errorText(err) }); }
  }, []);
  useEffect(() => { load(); }, [load]);
  if (d.loading) return <><PageHead title="Users & access" /><div className="panel"><EmptyRow>Loading…</EmptyRow></div></>;
  if (d.error) return <><PageHead title="Users & access" /><div className="panel"><EmptyRow><span className="x-bad">{d.error}</span></EmptyRow></div></>;
  const run = call => act(call).then(r => { if (r) load(); return r; });
  const setRole = (u, role) => run(() => accessApi.setRole(u.id, role));
  const toggle = (m, r) => run(() => accessApi.setPermission(m.key, r, m.roles[r].off));
  const endSession = s => act(() => accessApi.revoke(s.id)).then(r => { if (r && r.current) signOut('You signed out this session'); else if (r) load(); });
  const sections = [...new Set(d.perms.items.map(m => m.section))];
  return (
    <>
      <PageHead title="Users & access" sub="Logins and their HRMS role. A role decides what a person can do; the scope decides whose records: own, team (from the org chart) or all.">
        <Button kind="p" icon="user-plus" onClick={() => openModal(<InviteModal users={d.users} onDone={load} />)}>Invite user</Button>
      </PageHead>
      <div className="grid xl:grid-cols-[360px_1fr] gap-3 items-start">
        <Card title="Users" sub={`${d.users.length} logins · 4 roles`}>
          <ul className="divide-y divide-line -my-1">{d.users.map(u => <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2" data-user-row>
            <Avatar name={u.name} />
            <div className="flex-1 min-w-[150px]"><button type="button" className="text-[12.5px] font-semibold hover:text-acc text-left" onClick={() => openModal(<ActivityModal id={u.id} />)}>{u.name}{u.me ? ' (you)' : ''}</button><div className="text-[11.5px] text-muted truncate">{u.email}{u.employeeId ? ` · ${u.employeeId}` : ''}</div></div>
            {/* status, role and actions stay together; on a phone they wrap under the name */}<div className="ml-auto flex flex-wrap justify-end items-center gap-3 max-w-full">{u.invited ? <Pill tone="warn">Invited</Pill> : !u.isActive ? <Pill tone="neu">Deactivated</Pill> : null}
            {u.me ? <span className="text-[11.5px] text-muted">{ROLE_LABEL[u.role]}</span> : <select aria-label={`Role of ${u.name}`} className="field !h-7 !w-[128px] md:!w-[104px] text-[12px]" value={u.role} onChange={ev => setRole(u, ev.target.value)}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}
            {u.me ? null : <button type="button" className="icon-btn !shadow-none" aria-label={`Employee of ${u.name}`} title={u.employeeId ? `Linked to ${u.employeeId}. Change` : 'Not linked to an employee. Link'} onClick={() => openModal(<LinkModal u={u} users={d.users} onDone={load} />)}><Icon name={u.employeeId ? 'link' : 'unlink'} className={u.employeeId ? '' : 'x-warn'} /></button>}
            {u.me ? null : <button type="button" className="icon-btn !shadow-none" aria-label={`${u.isActive ? 'Deactivate' : 'Activate'} ${u.name}`} title={u.isActive ? 'Deactivate (signs them out everywhere)' : 'Activate'} onClick={() => run(() => accessApi.setActive(u.id, !u.isActive))}><Icon name={u.isActive ? 'user-x' : 'user-check'} /></button>}
            {u.invited && !u.me ? <button type="button" className="icon-btn !shadow-none" aria-label={`Remove ${u.name}`} title="Remove the unused invitation" onClick={() => run(() => accessApi.remove(u.id))}><Icon name="user-minus" /></button> : null}</div>
          </li>)}</ul>
        </Card>
        <Card title="Role permissions" sub={edit ? 'Click a cell to switch that role\'s access off, or back on. Access cannot be widened beyond the role policy, and Admin is fixed.' : 'The approved HRMS role policy. Every action is also checked by the server.'} flush action={<Button icon={edit ? 'check' : 'pencil'} onClick={() => setEdit(!edit)}>{edit ? 'Done' : 'Edit roles'}</Button>}>
          <div className="overflow-x-auto scroll-thin"><table className="w-full text-[12.5px]"><thead><tr className="text-[11px] text-muted border-b border-line"><th className="px-4 py-2.5 text-left">Module</th>{d.perms.roles.map(r => <th key={r} className="px-4 py-2.5 whitespace-nowrap">{ROLE_LABEL[r]}</th>)}</tr></thead>
            <tbody>{sections.flatMap(sec => [<tr key={sec}><td colSpan={5} className="px-4 pt-5 pb-2 text-[11px] font-semibold uppercase tracking-[.06em] text-muted">{sec}</td></tr>, ...d.perms.items.filter(m => m.section === sec).map(m => <tr key={m.key} className="border-t border-line"><Td className="font-semibold whitespace-nowrap">{m.label}{m.editable ? null : <span className="block text-[10.5px] text-muted font-normal">fixed by the role policy</span>}</Td>
              {d.perms.roles.map(r => { const c = m.roles[r]; const cell = c.level === '—' ? <span className="text-muted">—</span> : c.off ? <Pill tone="bad">Switched off</Pill> : <Pill tone={tone(c.level)}>{c.level}</Pill>; return <Td key={r} className="text-center">{edit && c.editable ? <button type="button" className="hover:opacity-70" title={c.off ? `Switch back on (${c.level})` : 'Switch off for this role'} onClick={() => toggle(m, r)}>{cell}</button> : cell}</Td>; })}</tr>)])}</tbody>
          </table></div>
          <div className="flex flex-wrap gap-3 px-4 py-4 border-t border-line text-[11.5px] text-muted">{[['Full / All', 'good', 'every record'], ['Team', 'info', 'their reporting line'], ['Own', 'vio', 'only their records'], ['View', 'neu', 'read-only'], ['Approve / Prepare', 'warn', 'can sign off or prepare']].map(([a, t, x]) => <span key={a} className="flex items-center gap-1.5"><Pill tone={t}>{a}</Pill>{x}</span>)}<span className="flex items-center gap-1.5"><Pill tone="bad">Switched off</Pill>refused by the server</span></div>
        </Card>
      </div>
      <div className="grid xl:grid-cols-[1fr_320px] gap-3 mt-3 items-start">
        <Card title="Active sessions" flush sub="Signed-in browsers and API clients that are still valid" action={d.sessions.some(s => !s.current) ? <Button icon="log-out" onClick={() => run(() => accessApi.revokeOthers())}>Sign out all others</Button> : null}>
          {d.sessions.length ? <Table cols={['User', 'Device', 'Address', 'Last active', '']}>{d.sessions.map(s => <tr key={s.id}><Td><PersonCell name={s.name} /><div className="text-[11px] text-muted">{ROLE_LABEL[s.role] || s.role}{s.method !== 'password' ? ` · ${s.method}` : ''}</div></Td><Td>{s.device}</Td><Td className="text-muted">{s.ip}</Td><Td className="whitespace-nowrap">{s.current ? <Pill tone="good">This session</Pill> : when(s.lastSeen)}</Td><Td>{s.current ? null : <Button kind="s !h-7" icon="log-out" onClick={() => endSession(s)}>Sign out</Button>}</Td></tr>)}</Table> : <EmptyRow>No active sessions.</EmptyRow>}
        </Card>
        <Card title="Session and password policy">
          <label htmlFor="idleSel" className="block text-[12px] font-medium mb-1">Sign out after inactivity</label>
          <select id="idleSel" className="field !h-8 text-[12.5px]" value={+d.policy.idleMinutes} onChange={ev => run(() => accessApi.setPolicy(+ev.target.value)).then(r => { if (r) toast('Applies at everyone\'s next request'); })}>{[15, 30, 60, 120].map(m => <option key={m} value={m}>{`${m} minutes`}</option>)}</select>
          <ul className="mt-3 flex flex-col gap-2 text-[12px]">{d.policy.passwordRules.map(t => <li key={t} className="flex gap-2"><Icon name="shield-check" className="w-3.5 h-3.5 x-good mt-0.5 shrink-0" />{t}</li>)}</ul>
        </Card>
      </div>
      <PersonAccess users={d.users.filter(u => !u.me && u.role !== 'ADMIN')} sessions={d.sessions} onEnd={endSession} />
    </>
  );
}

// HR-125: limits for one person on top of their role: screens switched off for them, the devices they are signed in on,
// and the hours they may sign in. GET/PUT /api/access/users/:id/restrictions is still to be added on the server
// (hrms/docs/frontend-api-requests.md); until then the cards say so and Save does not pretend to work.
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const screensFor = role => HR_NAV.flatMap(g => g.i.map(([id, label]) => ({ id, label, group: g.s }))).filter(x => x.id !== 'hr-me' && (!HR_ACCESS[x.id] || HR_ACCESS[x.id].includes(role.toLowerCase())));
function PersonAccess({ users, sessions, onEnd }) {
  const [id, setId] = useState(users[0] ? users[0].id : '');
  const u = users.find(x => x.id === id);
  const [st, setSt] = useState({ loading: true });
  useEffect(() => {
    if (!id) return;
    setSt({ loading: true });
    accessApi.restrictions(id).then(r => setSt({ r: r.item || {} })).catch(err => setSt(serverPending(err) ? { pending: true, r: {} } : { error: errorText(err) }));
  }, [id]);
  if (!users.length) return null;
  const r = st.r || {}, hours = r.loginHours || null, off = new Set(r.screensOff || []);
  const mine = u ? sessions.filter(s => s.email && s.email === u.email) : [];
  const save = body => {
    if (st.pending) { toast(PENDING_TEXT); return; }
    act(() => accessApi.setRestrictions(id, { screensOff: [...off], loginHours: hours, devices: r.devices || { trustedOnly: false }, ...body }))
      .then(x => { if (x) setSt({ r: (x && x.item) || { ...r, ...body } }); });
  };
  const toggleScreen = sid => { const n = new Set(off); n.has(sid) ? n.delete(sid) : n.add(sid); if (st.pending) { toast(PENDING_TEXT); return; } save({ screensOff: [...n] }); };
  const saveHours = ev => {
    ev.preventDefault();
    const f = ev.currentTarget.elements;
    if (!f.limit.checked) return save({ loginHours: null });
    const days = DAYS.filter(dd => f['d-' + dd].checked);
    if (!days.length) return toast('Choose at least one day');
    if (f.from.value >= f.to.value) return toast('The end time must be after the start time');
    save({ loginHours: { days, from: f.from.value, to: f.to.value } });
  };
  return (
    <div className="mt-3" data-person-access="">
      <Card title="Access for one person" sub="Narrow what one person can do beyond their role. Admin accounts are never limited." action={<select aria-label="Choose a user" className="field !h-8 !w-auto text-[12.5px]" value={id} onChange={ev => setId(ev.target.value)}>{users.map(x => <option key={x.id} value={x.id}>{x.name} · {ROLE_LABEL[x.role]}</option>)}</select>}>
        {st.pending ? <div className="rounded-[10px] t-warn p-3 text-[12.5px] mb-3 flex items-center gap-2"><Icon name="construction" className="w-4 h-4" />Saving these limits needs the server update that is still being built. You can look around; nothing is saved yet.</div> : null}
        {st.error ? <p className="x-bad text-[12.5px]">{st.error}</p> : st.loading ? <p className="text-[12.5px] text-muted" role="status">Loading…</p> : u ? <div className="grid lg:grid-cols-3 gap-3">
          <div className="panel p-4"><div className="font-semibold text-[13px] mb-1">Screen access</div><p className="text-[11.5px] text-muted mb-2">Screens their role allows. Untick one to hide it from {u.name.split(' ')[0]}.</p>
            <ul className="flex flex-col gap-1">{screensFor(u.role).map(x => <li key={x.id}><label className="flex items-center gap-2 text-[12.5px]"><input type="checkbox" checked={!off.has(x.id)} onChange={() => toggleScreen(x.id)} data-screen={x.id} />{x.label}<span className="text-[11px] text-muted">{x.group}</span></label></li>)}</ul></div>
          <div className="panel p-4"><div className="font-semibold text-[13px] mb-1">Devices</div><p className="text-[11.5px] text-muted mb-2">Where {u.name.split(' ')[0]} is signed in now.</p>
            {mine.length ? <ul className="divide-y divide-line">{mine.map(s => <li key={s.id} className="flex items-center gap-2 py-2 text-[12.5px]"><Icon name={/mobile|android|iphone/i.test(s.device) ? 'smartphone' : 'monitor'} className="w-4 h-4 text-muted" /><div className="flex-1 min-w-0"><div className="truncate">{s.device}</div><div className="text-[11px] text-muted">{s.ip} · {when(s.lastSeen)}</div></div><Button kind="s !h-7" icon="log-out" onClick={() => onEnd(s)}>Sign out</Button></li>)}</ul> : <p className="text-[12.5px] text-muted">Not signed in anywhere.</p>}
            <label className="flex items-start gap-2 text-[12.5px] mt-3"><input type="checkbox" className="mt-0.5" checked={!!(r.devices && r.devices.trustedOnly)} onChange={ev => save({ devices: { trustedOnly: ev.target.checked } })} />Only approved devices may sign in; a new device needs Admin to allow it</label>
            {r.devices && r.devices.known && r.devices.known.length ? <><div className="text-[11.5px] font-semibold text-muted mt-3 mb-1">Devices used to sign in</div><ul className="divide-y divide-line">{r.devices.known.map(dv => <li key={dv.id} className="flex items-center gap-2 py-1.5 text-[12px]"><div className="flex-1 min-w-0"><div className="truncate">{dv.label}</div><div className="text-[11px] text-muted">{`last ${when(dv.lastSeen)}`}{dv.allowed ? '' : ' · waiting for approval'}</div></div>{dv.allowed ? null : <Button kind="p !h-7" icon="check" onClick={() => act(() => accessApi.allowDevice(id, dv.id)).then(x => { if (x && x.item) setSt({ r: x.item }); })}>Allow</Button>}<IconButton icon="trash-2" label={`Remove ${dv.label}`} onClick={() => act(() => accessApi.removeDevice(id, dv.id)).then(x => { if (x && x.item) setSt({ r: x.item }); })} /></li>)}</ul></> : null}</div>
          <form className="panel p-4" onSubmit={saveHours} key={id + JSON.stringify(hours)}><div className="font-semibold text-[13px] mb-1">Login hours</div><p className="text-[11.5px] text-muted mb-2">Outside these hours sign-in is refused.</p>
            <label className="flex items-center gap-2 text-[12.5px] mb-2"><input type="checkbox" name="limit" defaultChecked={!!hours} />Limit sign-in to set hours</label>
            <div className="flex flex-wrap gap-1.5 mb-2">{DAYS.map(dd => <label key={dd} className="inline-flex items-center gap-1 text-[12px] rounded-[8px] bg-[rgb(var(--fill))] px-2 py-1"><input type="checkbox" name={'d-' + dd} defaultChecked={hours ? hours.days.includes(dd) : dd !== 'Sun'} />{dd}</label>)}</div>
            <div className="grid grid-cols-2 gap-2"><label className="block text-[12px]"><span className="block mb-1 font-medium">From</span><input type="time" name="from" className="field !h-8" defaultValue={hours ? hours.from : '08:00'} /></label><label className="block text-[12px]"><span className="block mb-1 font-medium">To</span><input type="time" name="to" className="field !h-8" defaultValue={hours ? hours.to : '20:00'} /></label></div>
            <div className="flex justify-end mt-3"><button type="submit" className="btn btn-p !h-8"><Icon name="save" />Save hours</button></div></form>
        </div> : null}
      </Card>
    </div>
  );
}
