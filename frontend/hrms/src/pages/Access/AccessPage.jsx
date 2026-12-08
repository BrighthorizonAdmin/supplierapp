import { useStore, getDB, update, audit } from '../../store/store.js';
import { empNames } from '../../utils/hr.js';
import { openModal, toast } from '../../utils/ui.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Table, { Td } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button from '../../components/common/Button.jsx';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';

const ROLES = ['Super Admin', 'Sales Manager', 'Sales Executive', 'HR Manager', 'Finance', 'Support'];
// permissions matrix exactly as the original shows it (CRM and Finance rows are part of the reference table)
const MATRIX = [
  ['CRM', [['Leads & opportunities', ['All', 'Team', 'Own', '—', 'View', 'View']], ['Quotations', ['All', 'Team · approve', 'Own', '—', 'View', '—']], ['Call recordings', ['All', 'Team', 'Own', '—', '—', '—']]]],
  ['HRMS', [['Employee records', ['All', 'Team · view', 'Self', 'All', 'View', 'Self']], ['Leave & attendance', ['All', 'Team · approve', 'Self', 'All', 'Self', 'Self']], ['Check-in / check-out times', ['All · edit', 'View · request fix', 'Own · request fix', 'All · edit', 'Own · request fix', 'Own · request fix']], ['Payroll', ['All', '—', 'Payslip', 'All', 'Approve', 'Payslip']]]],
  ['Finance', [['Invoices & payments', ['All', 'Team · view', 'Own · view', '—', 'All', 'View']], ['Dealer ledger', ['All', 'View', '—', '—', 'All', '—']], ['GST returns', ['All', '—', '—', '—', 'All', '—']]]]
];
const tone = v => v === '—' ? '' : v.startsWith('All') ? 'good' : v.startsWith('Team') ? 'info' : v.startsWith('View') ? 'neu' : v.startsWith('Approve') ? 'warn' : 'vio';
const ACCESS = { 'Sales Executive': 'CRM · HR self-service', 'Sales Manager': 'CRM · HR self-service', 'HR Manager': 'HRMS', Finance: 'Finance · HR approvals', Support: 'CRM (view) · Commerce', 'Super Admin': 'All workspaces' };

function InviteModal() {
  const onSubmit = d => { const name = d.name === 'Someone else' ? d.email.split('@')[0] : d.name; update(db => { db.users.push({ name, role: d.role, access: ACCESS[d.role], status: 'Invited' }); }); return `Invite sent to ${d.email}`; };
  return (
    <Modal title="Invite user" sub="They get an email to set a password. Access follows the role." submit="Send invite" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="name" label="Name" type="select" options={empNames().filter(n => !getDB().users.some(u => u.name === n)).concat(['Someone else'])} />
        <Field name="email" label="Work email" type="email" req ph="name@yourcompany.in" />
        <Field name="role" label="Role" type="select" options={['Sales Executive', 'Sales Manager', 'HR Manager', 'Finance', 'Support', 'Super Admin']} />
      </FieldGrid>
    </Modal>
  );
}

const userToggle = i => { const [n, st] = update(db => { const u = db.users[i]; u.status = u.status === 'Deactivated' ? 'Active' : 'Deactivated'; if (u.status === 'Deactivated') db.sessions = db.sessions.filter(s => s.name !== u.name); audit(db, 'Access', `${u.status === 'Deactivated' ? 'Deactivated' : 'Activated'} the account of ${u.name}`, u.name); return [u.name, u.status]; }); toast(`${n} ${st === 'Deactivated' ? 'deactivated and signed out everywhere' : 'activated'}`); };
const userDel = i => { const n = update(db => db.users.splice(i, 1)[0].name); toast(`${n} removed`); };
const sessEnd = id => { const s = update(db => { const x = db.sessions.find(z => z.id === id); db.sessions = db.sessions.filter(z => z !== x); audit(db, 'Access', `Signed out ${x.name} on ${x.device}`, id); return x; }); toast(`${s.name} signed out on ${s.device}`); };
const sessAll = () => { const n = update(db => { const n = db.sessions.filter(s => !s.current).length; db.sessions = db.sessions.filter(s => s.current); audit(db, 'Access', `Signed out ${n} other sessions`); return n; }); toast(`${n} sessions signed out`); };
const setIdle = v => { update(db => { db.settings.idle = +v; }); toast(`Sessions now end after ${v} minutes of inactivity`); };

export default function AccessPage() {
  const { db } = useStore();
  return (
    <>
      <PageHead title="Users & access" sub="Permissions say what a role can do; scope says whose records it can see: own, team (from the org chart) or all.">
        <Button icon="scroll-text" onClick={() => toast('Audit log: every create, edit and approval is recorded with user and time')}>Audit log</Button>
        <Button kind="p" icon="user-plus" onClick={() => openModal(<InviteModal />)}>Invite user</Button>
      </PageHead>
      <div className="grid xl:grid-cols-[320px_1fr] gap-3 items-start">
        <Card title="Users" sub={`${db.users.length} users · 6 roles`}>
          <ul className="divide-y divide-line -my-1">{db.users.map((u, i) => <li key={u.name + i} className="flex items-center gap-3 py-2"><Avatar name={u.name} /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold">{u.name}</div><div className="text-[11.5px] text-muted">{`${u.role} · ${u.access}`}</div></div>
            {u.status === 'Invited' ? <Pill tone="warn">Invited</Pill> : u.status === 'Deactivated' ? <Pill tone="neu">Deactivated</Pill> : null}
            {i ? <button type="button" className="icon-btn !shadow-none" aria-label={`${u.status === 'Deactivated' ? 'Activate' : 'Deactivate'} ${u.name}`} title={u.status === 'Deactivated' ? 'Activate account' : 'Deactivate account'} onClick={() => userToggle(i)}><Icon name={u.status === 'Deactivated' ? 'user-check' : 'user-x'} /></button> : null}
            {i ? <button type="button" className="icon-btn !shadow-none" aria-label={`Remove ${u.name}`} onClick={() => userDel(i)}><Icon name="user-minus" /></button> : null}
          </li>)}</ul>
        </Card>
        <Card title="Role permissions" flush action={<Button icon="pencil" onClick={() => toast('Role editor: toggle permissions and scope per resource')}>Edit roles</Button>}>
          <div className="overflow-x-auto scroll-thin"><table className="w-full text-[12.5px]"><thead><tr className="text-[11px] text-muted border-b border-line"><th className="px-4 py-2.5 text-left">Resource</th>{ROLES.map(r => <th key={r} className="px-4 py-2.5 whitespace-nowrap">{r}</th>)}</tr></thead>
            <tbody>{MATRIX.flatMap(([mod, rs]) => [<tr key={mod}><td colSpan={ROLES.length + 1} className="px-4 pt-5 pb-2 text-[11px] font-semibold uppercase tracking-[.06em] text-muted">{mod}</td></tr>, ...rs.map(([r, vals]) => <tr key={r} className="border-t border-line"><Td className="font-semibold whitespace-nowrap">{r}</Td>{vals.map((v, k) => <Td key={k} className="text-center">{v === '—' ? <span className="text-muted">—</span> : <Pill tone={tone(v)}>{v}</Pill>}</Td>)}</tr>)])}</tbody></table></div>
          <div className="flex flex-wrap gap-3 px-4 py-4 border-t border-line text-[11.5px] text-muted">{[['All', 'good', 'every record'], ['Team', 'info', 'their reporting line'], ['Own / Self', 'vio', 'only their records'], ['View', 'neu', 'read-only'], ['Approve', 'warn', 'can sign off']].map(([a, t, d]) => <span key={a} className="flex items-center gap-1.5"><Pill tone={t}>{a}</Pill>{d}</span>)}</div>
        </Card>
      </div>
      <div className="grid xl:grid-cols-[1fr_320px] gap-3 mt-3 items-start">
        <Card title="Active sessions" flush sub="Signed-in devices across the web portal and the mobile app" action={db.sessions.some(s => !s.current) ? <Button icon="log-out" onClick={sessAll}>Sign out all others</Button> : null}>
          <Table cols={['User', 'Device', 'Location', 'Last active', '']}>{db.sessions.map(s => <tr key={s.id}><Td><PersonCell name={s.name} /></Td><Td>{s.device}</Td><Td className="text-muted">{s.where}</Td><Td className="whitespace-nowrap">{s.current ? <Pill tone="good">This device</Pill> : s.last}</Td><Td>{s.current ? null : <Button kind="s !h-7" icon="log-out" onClick={() => sessEnd(s.id)}>Sign out</Button>}</Td></tr>)}</Table>
        </Card>
        <Card title="Session and password policy">
          <label htmlFor="idleSel" className="block text-[12px] font-medium mb-1">Sign out after inactivity</label>
          <select id="idleSel" className="field !h-8 text-[12.5px]" value={+db.settings.idle} onChange={ev => setIdle(ev.target.value)}>{[15, 30, 60, 120].map(m => <option key={m} value={m}>{`${m} minutes`}</option>)}</select>
          <ul className="mt-3 flex flex-col gap-2 text-[12px]">{['Passwords are stored hashed and are never visible to admins', 'Reset codes expire after 15 minutes', 'Accounts lock after 5 failed sign-ins', 'Deactivated accounts are signed out on every device'].map(t => <li key={t} className="flex gap-2"><Icon name="shield-check" className="w-3.5 h-3.5 x-good mt-0.5 shrink-0" />{t}</li>)}</ul>
        </Card>
      </div>
    </>
  );
}
