import { useState, useEffect } from 'react';
import { Outlet, useLocation, useMatches } from 'react-router-dom';
import Sidebar from '../components/Sidebar/Sidebar.jsx';
import Navbar from '../components/Navbar/Navbar.jsx';
import { useStore, getDB } from '../store/store.js';
import { closeModal, toast } from '../utils/ui.js';
import { navigate } from '../utils/nav.js';

// Sign out after the inactivity time set under Users & access (checked every 30 s, like the original)
let lastAct = Date.now();
function useIdleSignOut() {
  useEffect(() => {
    const touch = () => { lastAct = Date.now(); };
    const evs = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    evs.forEach(ev => document.addEventListener(ev, touch, { passive: true, capture: true }));
    const t = setInterval(() => {
      const mins = (getDB().settings && getDB().settings.idle) || 30;
      if (Date.now() - lastAct > mins * 60000) { lastAct = Date.now(); closeModal(); navigate('/login'); setTimeout(() => toast(`Signed out after ${mins} minutes of inactivity`), 60); }
    }, 30000);
    return () => { clearInterval(t); evs.forEach(ev => document.removeEventListener(ev, touch, { capture: true })); };
  }, []);
}

// Sidebar + top bar + scrolling page area, same structure as shell() in the original.
export default function MainLayout() {
  const { role } = useStore();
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
        <main className="flex-1 overflow-y-auto scroll-thin"><div key={loc.pathname + role} className="p-4 sm:p-5 lg:px-7 lg:py-6 max-w-[1440px] mx-auto fade-in"><Outlet /></div></main>
      </div>
    </div>
  );
}
