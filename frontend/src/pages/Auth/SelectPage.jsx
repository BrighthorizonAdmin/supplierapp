import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../store/store.js';
import { MODS, TODAY } from '../../data/constants.js';
import { signOut } from '../../store/session.js';
import Icon from '../../components/common/Icon.jsx';
import Pill from '../../components/common/Pill.jsx';
import Tile from '../../components/common/Tile.jsx';
import Avatar from '../../components/common/Avatar.jsx';
import Logo from '../../components/common/Logo.jsx';
import { ThemeButton } from './LoginPage.jsx';

const ACCS = { crm: ['0 113 227', 'linear-gradient(150deg,#3277d6,#1e56ad)'], hr: ['88 86 214', 'linear-gradient(150deg,#6d6bd9,#4946b2)'], fin: ['218 88 0', 'linear-gradient(150deg,#d6862f,#b05a06)'] };
// HR figures come from the server; Sales CRM and Finance have no backend in this project, so they show no numbers
const statsFor = (k, db) => {
  if (k !== 'hr') return [];
  const st = db.dash && db.dash.stats;
  return [[st ? `${st.present}/${st.teamSize}` : '—', 'present today'], [String(st ? st.pendingLeaveApprovals : db.leaves.filter(l => l.status === 'Pending').length), 'leave requests'], [String(db.emp.filter(e => e.st !== 'Exited').length), 'employees']];
};

// Workspace picker after sign-in. Sales CRM and Finance are outside this React app; their cards open a note that says so.
function ModCard({ k }) {
  const m = MODS[k], { db } = useStore(), stats = statsFor(k, db);
  return (
    <Link to={`/${k}-dashboard`} className="group panel !rounded-[18px] overflow-hidden flex flex-col hover:-translate-y-0.5 hover:shadow-2xl transition duration-300" style={{ '--acc': ACCS[k][0] }}>
      <div className="relative h-28 p-4 flex items-start justify-between text-white" style={{ background: ACCS[k][1] }}>
        <span className="w-11 h-11 rounded-[12px] grid place-items-center bg-white/20 ring-1 ring-white/30 backdrop-blur"><Icon name={m.icon} className="w-5 h-5" /></span>
        <span className="w-7 h-7 rounded-full grid place-items-center bg-white/20 group-hover:bg-white group-hover:text-[rgb(var(--acc))] transition"><Icon name="arrow-up-right" className="w-3.5 h-3.5" /></span>
        <span className="absolute left-4 bottom-3 font-display text-[22px] font-bold" style={{ letterSpacing: '-.03em' }}>{m.full}</span>
      </div>
      <div className="p-4 flex flex-col gap-4 flex-1">
        <p className="text-[12.5px] text-muted">{m.desc}</p>
        {stats.length ? null : <div className="text-[11.5px] text-muted mt-auto">Not part of this project's backend.</div>}<div className="grid grid-cols-3 gap-2 mt-auto">{stats.map(([v, l]) => <div key={l} className="rounded-[10px] bg-ink/[.04] p-2.5"><div className="font-display text-[15px] font-bold num">{v}</div><div className="text-[10.5px] text-muted leading-tight mt-0.5">{l}</div></div>)}</div>
      </div>
    </Link>
  );
}

export default function SelectPage() {
  const { user } = useStore();
  const hr = new Date().getHours();
  useEffect(() => { delete document.body.dataset.mod; }, []);
  return (
    <div className="min-h-full flex flex-col">
      <header className="h-12 px-4 sm:px-6 flex items-center justify-between glass sticky top-0 z-10 shadow-[0_.5px_0_var(--hair)]">
        <Logo />
        <div className="flex items-center gap-2.5">
          <div className="text-right hidden sm:block leading-tight"><div className="text-[12.5px] font-semibold">{user.name}</div><div className="text-[10.5px] text-muted">{[user.role, user.loc].filter(Boolean).join(' · ')}</div></div>
          <Avatar name={user.name} className="w-8 h-8 text-[11px]" />
          <ThemeButton />
          <button type="button" className="icon-btn" aria-label="Sign out" onClick={() => signOut('You are signed out')}><Icon name="log-out" /></button>
        </div>
      </header>
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-10 fade-in">
        <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-muted">{new Date(TODAY + 'T00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        <h1 className="font-display text-[34px] font-bold mt-1" style={{ letterSpacing: '-.03em' }}>{`Good ${hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening'}, ${(user.name || '').split(' ')[0]}.`}</h1>
        <p className="text-[13px] text-muted mt-1">Choose a workspace. You can switch at any time from the sidebar.</p>
        <div className="grid md:grid-cols-3 gap-4 mt-7"><ModCard k="crm" /><ModCard k="hr" /><ModCard k="fin" /></div>
        <div className="panel mt-4 divide-y divide-line">
          <div className="flex items-center gap-3 px-4 py-3"><Tile icon="package" color="gray" size="w-8 h-8" iconClass="w-4 h-4" /><div className="flex-1"><div className="font-semibold text-[13px]">Commerce dashboard</div><div className="text-[12px] text-muted">Your existing app: products, inventory, dealers, B2B and retail orders</div></div><Pill tone="neu">Existing app</Pill></div>
          <Link to="/admin-access" className="flex items-center gap-3 px-4 py-2 hover:bg-ink/[.02]"><Tile icon="shield-check" color="green" size="w-8 h-8" iconClass="w-4 h-4" /><div className="flex-1"><div className="font-semibold text-[13px]">Users &amp; access</div><div className="text-[12px] text-muted">Roles, permissions and data scope (own, team, all) across every workspace</div></div><Icon name="chevron-right" className="w-4 h-4 text-muted" /></Link>
        </div>
        <p className="text-[11.5px] text-muted mt-5 flex items-center gap-1.5"><Icon name="info" className="w-3.5 h-3.5" />What you can open inside HR depends on your role ({user.label || 'Employee'}), which the server decides.</p>
      </main>
    </div>
  );
}
