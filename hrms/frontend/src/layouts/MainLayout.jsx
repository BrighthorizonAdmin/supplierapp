import { useState, useEffect } from 'react';
import { Outlet, useLocation, useMatches } from 'react-router-dom';
import Sidebar from '../components/Sidebar/Sidebar.jsx';
import Navbar from '../components/Navbar/Navbar.jsx';
import { useStore, getDB } from '../store/store.js';
import { signOut } from '../store/session.js';
import { loadNotifications } from '../store/sync.js';
import Icon from '../components/common/Icon.jsx';

// Sign out after the inactivity time set under Users & access (checked every 30 s, like the original)
let ticks = 0, lastAct = Date.now();
function useIdleSignOut() {
  useEffect(() => {
    const touch = () => { lastAct = Date.now(); };
    const evs = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    evs.forEach(ev => document.addEventListener(ev, touch, { passive: true, capture: true }));
    const t = setInterval(() => {
      const mins = (getDB().settings && getDB().settings.idle) || 30;
      if (Date.now() - lastAct > mins * 60000) { lastAct = Date.now(); signOut(`Signed out after ${mins} minutes of inactivity`); return; }
      // new notifications for the bell, once a minute while the page is in use
      if (++ticks % 2 === 0 && document.visibilityState === 'visible') loadNotifications().catch(() => {}); // quiet: no message if a refresh fails
    }, 30000);
    return () => { clearInterval(t); evs.forEach(ev => document.removeEventListener(ev, touch, { capture: true })); };
  }, []);
}

// Sidebar + top bar + scrolling page area, same structure as shell() in the original.
export default function MainLayout() {
  const { role, loading } = useStore();
  const loc = useLocation();
  const m = useMatches().filter(x => x.handle).pop();
  const route = (m && m.handle.nav) || loc.pathname.split('/')[1];
  const title = m && m.handle.title;
  const [menuOpen, setMenuOpen] = useState(false);
  useIdleSignOut();
  useEffect(() => { setMenuOpen(false); document.body.dataset.mod = 'hr'; }, [loc.pathname]);
  useEffect(() => { const main = document.querySelector('main.overflow-y-auto'); if (main) main.scrollTop = 0; }, [loc.pathname]);
  return (
    <div className="h-full flex">
      <div id="backdrop" className={`${menuOpen ? '' : 'hidden'} lg:hidden fixed inset-0 bg-black/30 z-30`} onClick={() => setMenuOpen(false)} />
      <Sidebar route={route} open={menuOpen} />
      <div className="flex-1 min-w-0 flex flex-col relative">
        <Navbar route={route} title={title} onMenu={() => setMenuOpen(true)} />
        {/* keyed by page and role: a new page (or role) starts fresh, like the original re-render */}
        <main className="flex-1 overflow-y-auto scroll-thin"><div key={loc.pathname + role} className="p-4 sm:p-5 lg:px-7 lg:py-6 max-w-[1440px] mx-auto fade-in">
          {loading ? <div role="status" className="mb-3 text-[11.5px] text-muted flex items-center gap-1.5"><Icon name="loader" className="w-3.5 h-3.5 animate-spin" />Loading from the server…</div> : null}
          <Outlet />
        </div></main>
      </div>
    </div>
  );
}
