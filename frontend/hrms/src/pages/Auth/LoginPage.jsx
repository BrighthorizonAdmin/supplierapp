import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore, getDB, effectiveTheme, toggleTheme } from '../../store/store.js';
import { openModal, toast } from '../../utils/ui.js';
import Icon from '../../components/common/Icon.jsx';
import Logo from '../../components/common/Logo.jsx';
import { ForgotModal, MfaModal } from '../../components/modals/AuthModals.jsx';

const Line = ({ a, b, bold }) => <div className={`flex justify-between gap-4 ${bold ? 'font-semibold' : ''}`}><span>{a}</span><span className="num">{b}</span></div>;
const Dash = () => <div className="border-t border-dashed border-neutral-400 my-2" />;
export function ThemeButton() {
  useStore(); const d = effectiveTheme() === 'dark';
  return <button type="button" className="icon-btn" data-theme-toggle="" aria-label={`Switch to ${d ? 'light' : 'dark'} theme`} title={`Switch to ${d ? 'light' : 'dark'} theme`} onClick={toggleTheme}><Icon name={d ? 'sun' : 'moon'} /></button>;
}

// Sign-in screen. Mock sign-in, as in the original: no password is checked; two-step verification asks for a code when it is on.
export default function LoginPage() {
  const go = useNavigate();
  useEffect(() => { delete document.body.dataset.mod; }, []);
  const submit = e => { e.preventDefault(); if (getDB().settings && getDB().settings.mfa) { openModal(<MfaModal />); return; } go('/select'); };
  return (
    <div className="min-h-full grid lg:grid-cols-[1.15fr_1fr]">
      <aside className="hidden lg:flex relative overflow-hidden mesh text-white p-10 flex-col justify-between gap-10">
        <Logo light />
        <div className="grid grid-cols-[1fr_auto] gap-10 items-center">
          <div className="max-w-md">
            <p className="text-[11px] font-semibold uppercase tracking-[.2em] text-white/70">CRM · HRMS · Finance</p>
            <h1 className="font-display text-[44px] leading-[1.04] font-bold mt-3" style={{ letterSpacing: '-.035em' }}>Sales, people and money. One workspace.</h1>
            <p className="mt-4 text-[14px] text-white/80 leading-relaxed max-w-sm">Capture leads from IndiaMART, Meta and WhatsApp, call customers from the browser, run payroll and keep every dealer ledger in step with your printer and POS orders.</p>
            <div className="mt-6 flex flex-wrap gap-1.5 text-[11.5px] font-medium">{['Click-to-call', 'WhatsApp Business', 'PF · ESI · PT payroll', 'GST-ready ledgers'].map(t => <span key={t} className="px-2.5 h-6 inline-flex items-center rounded-full bg-white/15 backdrop-blur ring-1 ring-white/20">{t}</span>)}</div>
          </div>
          <div className="receipt w-56 rotate-[3deg] shadow-[0_30px_60px_-15px_rgba(0,0,0,.6)] rounded-t-md p-4 text-[11px] leading-[1.7]">
            <div className="text-center font-semibold tracking-wide">BUVVAS ONE</div>
            <div className="text-center text-[9.5px] text-neutral-500">DAY SUMMARY · 19-11-2026</div>
            <Dash /><Line a="Leads captured" b="38" bold /><Line a="  IndiaMART" b="17" /><Line a="  WhatsApp" b="12" /><Line a="  Meta ads" b="9" />
            <Dash /><Line a="Calls connected" b="214" /><Line a="Quotes sent" b="11" /><Line a="Quote value" b="14,82,600" />
            <Dash /><Line a="Present today" b="41/48" /><Line a="Collections" b="6,40,000" bold />
            <Dash /><div className="text-center text-[9.5px] text-neutral-500">THANK YOU · VISIT AGAIN</div>
          </div>
        </div>
        <p className="text-[11px] text-white/60">Design mockup · all names and figures are sample data</p>
      </aside>
      <main className="relative flex items-center justify-center p-6 sm:p-12 bg-surface"><div className="absolute top-4 right-4"><ThemeButton /></div>
        <form id="loginForm" className="w-full max-w-[340px] fade-in" noValidate onSubmit={submit}>
          <div className="flex justify-center mb-6"><span className="tile tile-solid w-14 h-14 !rounded-[16px]" style={{ background: 'linear-gradient(145deg,#2f74de,#4f4cc4)' }}><Icon name="printer" className="w-7 h-7" /></span></div>
          <h2 className="font-display text-[26px] font-bold text-center">Sign in to Buvvas One</h2>
          <p className="text-[12.5px] text-muted mt-1 text-center">Use your work account. What you see depends on your role.</p>
          <div className="mt-7 rounded-[12px] overflow-hidden ring-1 ring-black/10 dark:ring-white/10">
            <label htmlFor="email" className="sr-only">Work email</label>
            <input id="email" type="email" className="w-full h-11 px-3.5 bg-surface text-[14px] outline-none focus:bg-acc/5" defaultValue="meera.iyer@yourcompany.in" />
            <div className="h-px bg-line" />
            <label htmlFor="password" className="sr-only">Password</label>
            <div className="relative"><input id="password" type="password" className="w-full h-11 px-3.5 pr-12 bg-surface text-[14px] outline-none focus:bg-acc/5" defaultValue="demo-password" />
              <button type="submit" className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full grid place-items-center border border-line text-muted hover:bg-acc hover:text-white hover:border-acc" aria-label="Sign in"><Icon name="arrow-right" className="w-3.5 h-3.5" /></button></div>
          </div>
          <label htmlFor="remember" className="flex items-center justify-center gap-2 text-[12.5px] mt-4"><input id="remember" type="checkbox" defaultChecked className="w-3.5 h-3.5 accent-[rgb(var(--acc))]" /> Keep me signed in</label>
          <button type="submit" className="btn btn-p !h-9 !text-[13px] justify-center w-full mt-5">Continue</button>
          <div className="flex items-center gap-3 my-5 text-[11px] text-muted"><span className="flex-1 h-px bg-line" />or<span className="flex-1 h-px bg-line" /></div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn btn-s justify-center !h-8" onClick={() => toast('Google Workspace sign-in is not wired up in this mockup')}><Icon name="globe" />Google</button>
            <button type="button" className="btn btn-s justify-center !h-8" onClick={() => toast('An OTP would be sent to your registered mobile')}><Icon name="smartphone" />Mobile OTP</button>
          </div>
          <div className="text-center mt-6"><button type="button" className="text-[12.5px] text-acc hover:underline" onClick={() => openModal(<ForgotModal email={document.getElementById('email').value} />)}>Forgot password?</button></div>
          <p className="text-[11px] text-muted mt-8 flex items-center justify-center gap-1.5"><Icon name="lock" className="w-3 h-3" />Role-based access · every action is audit-logged</p>
        </form>
      </main>
    </div>
  );
}
