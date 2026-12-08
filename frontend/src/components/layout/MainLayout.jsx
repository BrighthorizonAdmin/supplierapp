import { useLayoutEffect, useRef } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import Footer from './Footer';
import { useSocketEvents } from '../../hooks/useSocketEvents';

const MainLayout = () => {
  useSocketEvents(); // Connect socket and listen to events

  // UI only: the app is shown at 80% scale (see .bv-app in buvvas-theme.css).
  // Keep the scaled frame exactly as tall as the window so the window itself never scrolls.
  const appRef = useRef(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = appRef.current;
      if (!el) return;
      el.style.height = `${window.innerHeight}px`;
      const h = el.getBoundingClientRect().height;
      if (h && Math.abs(h - window.innerHeight) > 0.5) {
        el.style.height = `${(window.innerHeight * window.innerHeight) / h}px`;
      }
    };
    // Lock the browser window itself so only the boxes inside the app scroll.
    document.documentElement.classList.add('bv-lock');
    const reset = () => { window.scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; };
    const onResize = () => { fit(); reset(); };
    fit(); reset();
    const raf = requestAnimationFrame(onResize);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', reset);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', reset);
      document.documentElement.classList.remove('bv-lock');
    };
  }, []);

  return (
    <div ref={appRef} className="bv-app print:block print:h-auto print:overflow-visible">
      <div className="print:hidden flex-none h-full">
        <Sidebar />
      </div>
      <div className="bv-content print:block print:overflow-visible">
        <div className="print:hidden">
          <Topbar />
        </div>
        <main className="bv-main print:p-0 print:overflow-visible">
          <Outlet />
        </main>
        <div className="print:hidden">
          <Footer />
        </div>
      </div>
    </div>
  );
};

export default MainLayout;
