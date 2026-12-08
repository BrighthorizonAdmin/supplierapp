import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../store/store.js';
import { MODS } from '../../data/constants.js';
import Icon from '../../components/common/Icon.jsx';
import Pill from '../../components/common/Pill.jsx';
import Tile from '../../components/common/Tile.jsx';
import Avatar from '../../components/common/Avatar.jsx';
import Logo from '../../components/common/Logo.jsx';
import { ThemeButton } from './LoginPage.jsx';

const ACCS = { crm: ['0 113 227', 'linear-gradient(150deg,#3277d6,#1e56ad)'], hr: ['88 86 214', 'linear-gradient(150deg,#6d6bd9,#4946b2)'], fin: ['218 88 0', 'linear-gradient(150deg,#d6862f,#b05a06)'] };
const STATS = {
  crm: [['38', 'new leads today'], ['₹1.42 Cr', 'open pipeline'], ['9', 'follow-ups due']],
  hr: [['41/48', 'present today'], ['6', 'leave requests'], ['Review', 'Nov payroll']],
  fin: [['₹74.2 L', 'receivables'], ['12', 'overdue invoices'], ['20 Nov', 'GSTR-3B due']]
};

// Workspace picker after sign-in. Sales CRM and Finance are outside this React app; their cards open a note that says so.
function ModCard({ k }) {
  const m = MODS[k];
  return (
    <Link to={`/${k}-dashboard`} className="group panel !rounded-[18px] overflow-hidden flex flex-col hover:-translate-y-0.5 hover:shadow-2xl transition duration-300" style={{ '--acc': ACCS[k][0] }}>
      <div className="relative h-28 p-4 flex items-start justify-between text-white" style={{ background: ACCS[k][1] }}>
        <span className="w-11 h-11 rounded-[12px] grid place-items-center bg-white/20 ring-1 ring-white/30 backdrop-blur"><Icon name={m.icon} className="w-5 h-5" /></span>
        <span className="w-7 h-7 rounded-full grid place-items-center bg-white/20 group-hover:bg-white group-hover:text-[rgb(var(--acc))] transition"><Icon name="arrow-up-right" className="w-3.5 h-3.5" /></span>
        <span className="absolute left-4 bottom-3 font-display text-[22px] font-bold" style={{ letterSpacing: '-.03em' }}>{m.full}</span>
      </div>
      <div className="p-4 flex flex-col gap-4 flex-1">
        <p className="text-[12.5px] text-muted">{m.desc}</p>
        <div className="grid grid-cols-3 gap-2 mt-auto">{STATS[k].map(([v, l]) => <div key={l} className="rounded-[10px] bg-ink/[.04] p-2.5"><div className="font-display text-[15px] font-bold num">{v}</div><div className="text-[10.5px] text-muted leading-tight mt-0.5">{l}</div></div>)}</div>
      </div>
    </Link>
  );
}

export default function SelectPage() {
  const { user } = useStore();
  useEffect(() => { delete document.body.dataset.mod; }, []);
  return (
    <div className="min-h-full flex flex-col">
      <header className="h-12 px-4 sm:px-6 flex items-center justify-between glass sticky top-0 z-10 shadow-[0_.5px_0_var(--hair)]">
        <Logo />
        <div className="flex items-center gap-2.5">
          <div className="text-right hidden sm:block leading-tight"><div className="text-[12.5px] font-semibold">{user.name}</div><div className="text-[10.5px] text-muted">{`${user.role} · ${user.loc}`}</div></div>
          <Avatar name={user.name} className="w-8 h-8 text-[11px]" />
          <ThemeButton />
          <Link to="/login" className="icon-btn" aria-label="Sign out"><Icon name="log-out" /></Link>
        </div>
      </header>
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-10 fade-in">
        <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-muted">Thursday, 19 November 2026</p>
        <h1 className="font-display text-[34px] font-bold mt-1" style={{ letterSpacing: '-.03em' }}>Good afternoon, Meera.</h1>
        <p className="text-[13px] text-muted mt-1">Choose a workspace. You can switch at any time from the sidebar.</p>
        <div className="grid md:grid-cols-3 gap-4 mt-7"><ModCard k="crm" /><ModCard k="hr" /><ModCard k="fin" /></div>
        <div className="panel mt-4 divide-y divide-line">
          <div className="flex items-center gap-3 px-4 py-3"><Tile icon="package" color="gray" size="w-8 h-8" iconClass="w-4 h-4" /><div className="flex-1"><div className="font-semibold text-[13px]">Commerce dashboard</div><div className="text-[12px] text-muted">Your existing app: products, inventory, dealers, B2B and retail orders</div></div><Pill tone="neu">Existing app</Pill></div>
          <Link to="/admin-access" className="flex items-center gap-3 px-4 py-2 hover:bg-ink/[.02]"><Tile icon="shield-check" color="green" size="w-8 h-8" iconClass="w-4 h-4" /><div className="flex-1"><div className="font-semibold text-[13px]">Users &amp; access</div><div className="text-[12px] text-muted">Roles, permissions and data scope (own, team, all) across every workspace</div></div><Icon name="chevron-right" className="w-4 h-4 text-muted" /></Link>
        </div>
        <p className="text-[11.5px] text-muted mt-5 flex items-center gap-1.5"><Icon name="info" className="w-3.5 h-3.5" />As a Super Admin you see every workspace. A sales executive would see only CRM, plus Leave and Payslips under self-service.</p>
      </main>
    </div>
  );
}
