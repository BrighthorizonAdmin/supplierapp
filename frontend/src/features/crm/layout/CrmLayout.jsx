// Buvvas CRM — the CRM mockup's shell (shell() + wsSwitch()): workspace switcher, CRM menu with counts, top bar.
// Own layout for /crm/* so the supplier layout is not touched. 80% scale and fixed frame, same as the mockup.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { I, Av, ToastHost, Drawer, roleLabel } from '../ui/kit';
import { CrmStore, useCrm } from '../store/CrmStore';
import { useCrmAccess, canOpenPage } from '../crmAccess';
import NewLeadAlert from '../ui/NewLeadAlert';
import { usePermission } from '../../../routes/ProtectedRoute';
import '../crm-mockup.css';
import '../crm-layout.css';

// CRM menu, exactly as the mockup's WS.crm.nav
export const CRM_NAV = [
  ['Overview', [['dashboard', 'Dashboard', 'layout-dashboard']]],
  ['Sell', [['leads', 'Leads', 'user-plus'], ['opps', 'Opportunities', 'target'], ['pipeline', 'Pipeline', 'columns-3'], ['quotes', 'Quotations', 'file-text'], ['invoices', 'Invoices', 'receipt'], ['tasks', 'Follow-ups', 'list-checks'], ['inbox', 'Inbox', 'inbox'], ['calls', 'Calls and quality', 'phone']]],
  ['Team', [['team', 'Team performance', 'trophy'], ['targets', 'Targets', 'target'], ['activity', 'Activity', 'activity'], ['mobile', 'Field mobile app', 'smartphone']]],
  ['Setup', [['masters', 'Masters', 'database'], ['sources', 'Lead sources', 'plug']]],
];
const NCOL = ['--c-crm', '--ch-act', '--ch-note', '--c-svc', '--ch-pink', '--ch-call', '--c-fin'];
export const NAVIC = Object.fromEntries(CRM_NAV.flatMap(([, items]) => items.map(([id, , ic]) => [id, ic])));
export const NAVT = Object.fromEntries(CRM_NAV.flatMap(([, items]) => items.map(([id, t]) => [id, t])));

// Workspaces available in this app (the mockup's switcher; Supplier takes you back to the supplier app)
const WSS = [
  { k: 'crm', n: 'Sales CRM', sub: 'Dashboard', icon: 'handshake', c: '--c-crm', to: '/crm/leads', pages: CRM_NAV.flatMap(([, i]) => i.map((x) => x[1])) },
  { k: 'com', n: 'Supplier', sub: 'Dashboard', icon: 'package', c: '--c-com', to: '/dashboard', pages: ['Dashboard', 'Dealers', 'Products', 'Inventory', 'Orders', 'Invoices'] },
  // Service and Finance open the existing supplier pages (supplier layout, workspace menu)
  { k: 'svc', n: 'Service', sub: 'Support tickets', icon: 'life-buoy', c: '--c-svc', to: '/support', perms: ['support:read', 'orders:read'], pages: ['Support Tickets', 'Warranty', 'Warranty lookup'] },
  { k: 'fin', n: 'Finance & Accounts', sub: 'Dashboard', icon: 'landmark', c: '--c-fin', to: '/finance', perms: ['finance:read', 'payments:read'], pages: ['Dashboard', 'Receivables', 'Customer ledger'] },
];

/* page → layout: title for the crumb and the mockup's fit mode (l = list card, f = two columns, h = fixed heading) */
const PageCtx = createContext(() => {});
export const useCrmPage = (title, fit) => {
  const set = useContext(PageCtx);
  useEffect(() => { set({ title, fit }); }, [set, title, fit]);
};

const WsSwitch = () => {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const cur = WSS[0];
  const { hasPermission } = usePermission();
  const list = WSS.filter((w) => !w.perms || w.perms.some((p) => hasPermission(p)));
  // users without the Finance dashboard / support permission land on a page they can open
  const dest = (w) => (w.k === 'fin' && !hasPermission('finance:read') ? '/payments' : w.k === 'svc' && !hasPermission('support:read') ? '/warranty' : w.to);
  return (
    <div className="wsw" ref={ref}>
      <button type="button" className="wscur" style={{ '--wc': `var(${cur.c})` }} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Switch workspace">
        <span className="wsi"><I n={cur.icon} /></span><span className="wsn"><b>{cur.n}</b><small>Buvvas One</small></span><I n="chevrons-up-down" c="wsud" />
      </button>
      {open && (
        <div className="wsmenu" role="menu">
          {list.map((w) => (
            <button type="button" key={w.k} className={`wsitem ${w.k === 'crm' ? 'on' : ''}`} style={{ '--wc': `var(${w.c})` }} onClick={() => { setOpen(false); navigate(dest(w)); }}>
              <span className="wsi"><I n={w.icon} /></span><span className="wsn"><b>{w.n}</b><small>{w.sub}</small></span>{w.k === 'crm' && <I n="check" c="wck" />}
            </button>
          ))}
          <div className="wssep" />
          <button type="button" className="wsitem wsall" onClick={() => { setOpen(false); setAll(true); }}><span className="wsg"><I n="layout-grid" /></span><span className="wsn"><b>All workspaces</b></span></button>
        </div>
      )}
      {all && (
        <Drawer wide title="All workspaces" sub="Pick a workspace. The menu then shows only that workspace and its pages." onClose={() => setAll(false)}>
          <div className="grid g2">
            {list.map((w) => (
              <button type="button" key={w.k} className="card wstile" style={{ '--wc': `var(${w.c})` }} onClick={() => { setAll(false); navigate(dest(w)); }}>
                <span className="wsi"><I n={w.icon} /></span><span><b>{w.n}</b><span className="sm muted" style={{ display: 'block', marginTop: 3 }}>{w.pages.join(' · ')}</span></span>
              </button>
            ))}
          </div>
        </Drawer>
      )}
    </div>
  );
};

const Shell = ({ page }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useSelector((s) => s.auth);
  const unread = useSelector((s) => s.notification?.unreadCount || 0);
  const { leads, opps } = useCrm();
  const [menu, setMenu] = useState(false);
  // left menu: open by default; '<' switches to auto-collapse (opens on hover, closes when the mouse leaves)
  const [autoSide, setAutoSide] = useState(() => localStorage.getItem('crmSideAuto') === '1');
  const [sideHover, setSideHover] = useState(false);
  // menu groups (Sell, Team, Setup) open / close like a dropdown; remembered on this computer
  const [shut, setShut] = useState(() => { try { return JSON.parse(localStorage.getItem('crmNavShut') || '[]'); } catch (e) { return []; } });
  const toggleGrp = (g) => setShut((x) => { const n = x.includes(g) ? x.filter((y) => y !== g) : [...x, g]; localStorage.setItem('crmNavShut', JSON.stringify(n)); return n; });
  const toggleSide = () => { const v = !autoSide; setAutoSide(v); setSideHover(false); localStorage.setItem('crmSideAuto', v ? '1' : '0'); };
  const [vw, setVw] = useState({ w: window.innerWidth, h: window.innerHeight });
  const rootRef = useRef(null);

  // fixed frame: the 80%-scaled CRM is exactly as tall as the window, the window itself never scrolls
  useLayoutEffect(() => {
    const el = rootRef.current;
    const fit = () => {
      if (!el) return;
      el.style.height = `${window.innerHeight}px`;
      const h = el.getBoundingClientRect().height;
      if (h && Math.abs(h - window.innerHeight) > 0.5) el.style.height = `${(window.innerHeight * window.innerHeight) / h}px`;
      setVw({ w: window.innerWidth, h: window.innerHeight });
    };
    document.documentElement.classList.add('bv-lock');
    const reset = () => { window.scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; };
    const onResize = () => { fit(); reset(); };
    fit(); reset();
    const raf = requestAnimationFrame(onResize);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', reset);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); window.removeEventListener('scroll', reset); document.documentElement.classList.remove('bv-lock'); };
  }, []);
  useEffect(() => { setMenu(false); }, [location.pathname]);

  const seg = location.pathname.split('/')[2] || 'dashboard';
  const acc = useCrmAccess();
  // opening the CRM (login, workspace switch): Leads, or the first page this role may open
  const home = ['leads', 'opps', 'quotes', 'invoices', 'dashboard'].find((p) => canOpenPage(acc, p)) || 'tasks';
  const cnt = useMemo(() => ({ leads: leads.filter((n) => !n.archived && !n.lost && !n.converted && n.stage === 'Raw').length, opps: opps.filter((o) => o.stage !== 'Lost' && o.stage !== 'Won').length }), [leads, opps]);

  // the mockup's fitLayout(): only on desktop-sized windows
  let fit = '';
  if (vw.w > 860 && vw.h >= 520) {
    if (page.fit === 'f') fit = vw.w > 1100 ? 'fitf' : 'fith';
    else if (page.fit === 'l') fit = 'fitl';
    else if (page.fit === 'h') fit = 'fith';
  }

  let ni = 0;
  const role = roleLabel(user?.role); // role can be a list, e.g. ['super-admin']
  return (
    <div ref={rootRef} className={`crmx ${fit}`} data-ws="crm">
      <ToastHost>
      <div className={`app ${autoSide ? (sideHover ? 'sidehov' : 'sidec') : ''}`}>
        <aside className={`side ${menu ? 'open' : ''}`} onMouseEnter={() => autoSide && setSideHover(true)} onMouseLeave={() => setSideHover(false)}>
          <WsSwitch />
          <nav className="nav">
            <div>
              {CRM_NAV.map(([s, all]) => [s, all.filter(([id]) => canOpenPage(acc, id))]).filter(([, items]) => items.length).map(([s, items]) => (
                <div key={s} style={{ display: 'contents' }}>
                  {items.length > 1
                    ? <h4 className="navg"><button type="button" aria-expanded={!shut.includes(s)} onClick={() => toggleGrp(s)} title={shut.includes(s) ? `Show the ${s} tabs` : `Hide the ${s} tabs`}><span>{s}</span><I n={shut.includes(s) ? 'chevron-right' : 'chevron-down'} /></button></h4>
                    : <h4>{s}</h4>}
                  {items.filter(([id]) => !shut.includes(s) || seg === id || (autoSide && !sideHover)).map(([id, t, ic]) => (
                    <NavLink key={id} to={`/crm/${id}`} className={() => (seg === id ? 'on' : '')} style={{ '--ch': `var(${NCOL[ni++ % NCOL.length]})` }}>
                      <span className="nico"><I n={ic} /></span><span>{t}</span>{cnt[id] ? <span className="cnt">{cnt[id]}</span> : null}
                    </NavLink>
                  ))}
                </div>
              ))}
            </div>
          </nav>
          <div className="sidebar-tog"><button type="button" className="ib" onClick={toggleSide} title={autoSide ? 'Keep the menu open' : 'Close the menu (opens again on hover)'} aria-label={autoSide ? 'Keep the menu open' : 'Close the menu'}><I n={autoSide ? 'chevron-right' : 'chevron-left'} /></button></div>
          <div className="who"><Av n={user?.name || 'User'} c="lg" /><div style={{ minWidth: 0 }}><div className="b">{user?.name || 'User'}</div><div className="sm muted">{role}</div></div></div>
        </aside>
        <div className="mainwrap">
          <div className="top">
            <button type="button" className="ib menu-btn" onClick={() => setMenu((m) => !m)} aria-label="Menu"><I n="menu" /></button>
            <div className="crumb"><span>CRM / </span><b>{page.title}</b></div><span className="sp" />
            <span className="sm muted hide-s">Signed in as</span>
            <div className="seg"><button type="button" className="on">{role || 'User'}</button></div>
            <button type="button" className="ib" onClick={() => navigate('/changePassword')} title="Change password" aria-label="Change password"><I n="key-round" /></button>
            <button type="button" className="ib" onClick={() => navigate('/notifications/all')} aria-label="Notifications"><I n="bell" />{unread ? <span className="dot">{unread}</span> : null}</button>
          </div>
          <main id="main"><div className="pg">{/^\/crm\/?$/.test(location.pathname) ? <Navigate to={`/crm/${home}`} replace /> : canOpenPage(acc, seg) ? <Outlet /> : (
            <div className="card" style={{ maxWidth: 520, margin: '40px auto', padding: 24, textAlign: 'center' }}>
              <I n="lock" /><h3 style={{ margin: '10px 0 6px' }}>No access</h3>
              <p className="sm muted">Your role does not include this CRM screen. Ask your admin to add it in Role Management.</p>
            </div>
          )}</div></main>
          <NewLeadAlert />
        </div>
      </div>
      </ToastHost>
    </div>
  );
};

const CrmLayout = () => {
  const [page, setPage] = useState({ title: '', fit: '' });
  const set = useCallback((p) => setPage((cur) => (cur.title === p.title && cur.fit === p.fit ? cur : p)), []);
  return (
    <PageCtx.Provider value={set}>
      <CrmStore>
        <Shell page={page} />
      </CrmStore>
    </PageCtx.Provider>
  );
};

export default CrmLayout;
