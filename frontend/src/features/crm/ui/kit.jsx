// Buvvas CRM — React versions of the CRM mockup's small helpers (pill, av, person, btn, head, card, seg, note, bar, dialogs, toast).
// Same markup and class names as the mockup, so the mockup stylesheet (crm-mockup.css) styles them exactly.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard, UserPlus, Target, Columns3, ListChecks, Inbox, Phone, Trophy, Activity, Smartphone, Database, Plug, Handshake, ChevronsUpDown, Check, LayoutGrid, Menu, Bell, Search, ChevronDown, ChevronUp, X, Settings, Upload, Download, Filter, Layers, Star, Trash2, List, Calendar, Table2, BarChart3, Clock, ChevronsLeft, ChevronsRight, ChevronLeft, ChevronRight, AlarmClock, Plus, ShoppingBag, Megaphone, PhoneIncoming, FileSpreadsheet, CalendarDays, Globe, Building2, Contact, Users, Tags, Archive, ArchiveRestore, Copy, Merge, Settings2, CircleX, MessageSquare, Mail, ArrowRightLeft, RotateCcw, PhoneOutgoing, MessageCircle, StickyNote, CalendarPlus, GitCommitHorizontal, Bot, Paperclip, Maximize2, Lock, Send, Pencil, CircleCheck, Camera, Package, SlidersHorizontal, PhoneCall, PhoneOff, MailX, ArrowUp, ArrowDown, Presentation, FileText, Circle, Briefcase, FilePlus, MapPin, Sparkles, Minus, CopyX, SearchCheck, KeyRound, EyeOff, BookOpen, ArrowLeft, IndianRupee, Timer, PhoneMissed, Play, LocateFixed, Route, TriangleAlert, Zap, BellRing, LogIn, Coffee, ExternalLink, Hourglass, ListTodo, Receipt, Printer, Eye, Ban, CreditCard, FileCheck, Save, GripVertical, Heading, Undo2, LifeBuoy, Landmark, Truck,
} from 'lucide-react';

const L = { LayoutDashboard, UserPlus, Target, Columns3, ListChecks, Inbox, Phone, Trophy, Activity, Smartphone, Database, Plug, Handshake, ChevronsUpDown, Check, LayoutGrid, Menu, Bell, Search, ChevronDown, ChevronUp, X, Settings, Upload, Download, Filter, Layers, Star, Trash2, List, Calendar, Table2, BarChart3, Clock, ChevronsLeft, ChevronsRight, ChevronLeft, ChevronRight, AlarmClock, Plus, ShoppingBag, Megaphone, PhoneIncoming, FileSpreadsheet, CalendarDays, Globe, Building2, Contact, Users, Tags, Archive, ArchiveRestore, Copy, Merge, Settings2, CircleX, MessageSquare, Mail, ArrowRightLeft, RotateCcw, PhoneOutgoing, MessageCircle, StickyNote, CalendarPlus, GitCommitHorizontal, Bot, Paperclip, Maximize2, Lock, Send, Pencil, CircleCheck, Camera, Package, SlidersHorizontal, PhoneCall, PhoneOff, MailX, ArrowUp, ArrowDown, Presentation, FileText, Circle, Briefcase, FilePlus, MapPin, Sparkles, Minus, CopyX, SearchCheck, KeyRound, EyeOff, BookOpen, ArrowLeft, IndianRupee, Timer, PhoneMissed, Play, LocateFixed, Route, TriangleAlert, Zap, BellRing, LogIn, Coffee, ExternalLink, Hourglass, ListTodo, Receipt, Printer, Eye, Ban, CreditCard, FileCheck, Save, GripVertical, Heading, Undo2, LifeBuoy, Landmark, Truck };

/* icons: mockup uses lucide names like "user-plus"; same lucide version (0.395.0) */
const pascal = (n) => n.split('-').map((p) => p[0].toUpperCase() + p.slice(1)).join('');
export const I = ({ n, c = '', style, fill }) => {
  const C = L[pascal(n)] || L.Circle;
  return <C className={`ic ${c}`} style={style} fill={fill || 'none'} />;
};

export const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const iso = (d) => { if (!d) return ''; const x = new Date(d); if (Number.isNaN(x.getTime())) return ''; return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
export const TODAY = () => iso(new Date());
export const fdate = (s) => { const v = s && s.length > 10 ? iso(s) : s; if (!v) return ''; const [y, m, d] = v.split('-').map(Number); return `${d} ${MON3[m - 1]} ${y}`; };
export const ftime = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toUpperCase() : '');
// role can be a string or a list (e.g. ['super-admin']) — shown as 'Super Admin'
export const roleLabel = (r) => (Array.isArray(r) ? r : [r]).filter(Boolean).map((x) => String(x).replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())).join(', ');
// date + time, e.g. "1 Dec 2026, 5:30 PM"
export const fdt = (d) => (d ? `${fdate(iso(d))}, ${ftime(d)}` : '');
// assigned more than 4 minutes ago and the salesperson has not acted yet
export const notStartedMin = (x) => { if (!x || !x.assignedAt || x.startedAt || !x.salesperson || x.lost || x.converted) return 0; const m = Math.floor((Date.now() - new Date(x.assignedAt)) / 60000); return m >= 4 ? m : 0; };
// mockup kpi(): label, value, note, tone; colour cycles like the mockup
const KIC = [[/lead/i, 'user-plus'], [/pipeline/i, 'target'], [/won|sold|revenue/i, 'indian-rupee'], [/call/i, 'phone'], [/contact|response|started/i, 'timer'], [/follow/i, 'list-checks'], [/message/i, 'message-circle'], [/missed|waiting/i, 'users']];
const KCOL = ['--c-crm', '--ch-act', '--ch-note', '--c-svc', '--ch-pink', '--ch-call'];
export const Kpi = ({ l, v, n, tone = '', i = 0 }) => { const ic = (KIC.find(([r]) => r.test(l)) || [0, 'activity'])[1]; const c = tone === 'bad' ? '--bad' : tone === 'good' ? '--good' : tone === 'warn' ? '--warn' : KCOL[i % KCOL.length]; return <div className={`card kpi ${tone}`} style={{ '--ch': `var(${c})` }}><div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><div className="l">{l}</div><span className="sico"><I n={ic} /></span></div><div className="v num">{v}</div><div className="n">{n || ''}</div></div>; };
export const ini = (n) => n.replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).map((x) => x[0]).slice(0, 2).join('').toUpperCase();

export const Pill = ({ t, tone = '', ic, children }) => <span className={`pill ${tone}`}>{ic && <I n={ic} />}{t}{children}</span>;

const AVP = ['--c-crm', '--ch-call', '--c-svc', '--ch-note', '--ch-pink', '--ch-act', '--c-fin'];
export const Av = ({ n = '', c = '' }) => {
  const k = AVP[[...n].reduce((a, x) => a + x.charCodeAt(0), 0) % AVP.length];
  return <span className={`av ${c}`} title={n} style={{ background: `color-mix(in srgb,var(${k}) 16%,transparent)`, color: `var(${k})` }}>{n === 'Unassigned' ? '?' : ini(n)}</span>;
};
export const Person = ({ n }) => <span className="row" style={{ gap: 7, whiteSpace: 'nowrap' }}><Av n={n} />{n}</span>;

export const Btn = ({ t, ic, k = 's', ...rest }) => <button type="button" className={`btn ${k}`} {...rest}>{ic && <I n={ic} />}{t}</button>;

export const Head = ({ icon, t, sub, acts }) => (
  <div className="phead">
    <span className="pico"><I n={icon || 'layout-dashboard'} /></span>
    <div style={{ flex: 1, minWidth: 220 }}><h1>{t}</h1>{sub && <p>{sub}</p>}</div>
    <div className="acts">{acts}</div>
  </div>
);

export const Card = ({ t, sub, act, fl, cls = '', children, style }) => (
  <section className={`card ${cls}`} style={style}>
    {t && <header><div><h3>{t}</h3>{sub && <p>{sub}</p>}</div>{act}</header>}
    <div className={`bd ${fl ? 'fl' : ''}`}>{children}</div>
  </section>
);

export const Seg = ({ opts, value, onChange }) => (
  <div className="seg">
    {opts.map((o) => { const [l, v] = Array.isArray(o) ? o : [o, o]; return <button type="button" key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>; })}
  </div>
);

export const Note = ({ tone, ic, children }) => <div className={`note ${tone}`}><I n={ic} /><span>{children}</span></div>;
export const Bar = ({ p, tone = '' }) => <div className={`bar ${tone}`}><i style={{ width: `${Math.max(0, Math.min(100, p || 0))}%` }} /></div>;

// HTML built and escaped by the server (timeline text) — only <b>, <br>, <div class>.
export const Html = ({ h, as: T = 'div', className }) => <T className={className} dangerouslySetInnerHTML={{ __html: h || '' }} />;

/* ── odoo-style centered dialogs (mockup odOpen): .olayer > .omask + .odlg ── */
export const Dlg = ({ title, size = '', onClose, foot, children, z = 1, nofocus }) => {
  const box = useRef(null);
  useEffect(() => { if (nofocus || !box.current) return; const f = box.current.querySelector('.odb input:not([type=radio]):not([type=checkbox]),.odb textarea'); if (f) f.focus(); }, [nofocus]);
  useEffect(() => { const k = (e) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div id="odmodal"><div className="olayer" style={{ zIndex: 90 + z * 2 }}>
      <div className="omask" onClick={onClose} />
      <div ref={box} className={`odlg ${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <header><h3>{title}</h3><button type="button" className="ox" onClick={onClose} aria-label="Close"><I n="x" /></button></header>
        <div className="odb">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div></div>
  );
};
export const OB = ({ t, cls = 's', ...rest }) => <button type="button" className={`obtn ${cls}`} {...rest}>{t}</button>;
export const Ofr = ({ label, id, help, sub, nw, children }) => (
  <div className="ofr"><label htmlFor={id ? `od-${id}` : undefined}>{label}{help && <sup title={help}>?</sup>}{sub && <span>{sub}</span>}</label><div className="ofv" style={nw ? { flexWrap: 'nowrap' } : undefined}>{children}</div></div>
);

/* ── right-side drawer (mockup S.panel) ── */
export const Drawer = ({ title, sub, wide, onClose, foot, children }) => (
  <>
    <div className="drawer-bg" onClick={onClose} />
    <aside className={`drawer ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
      <header><div style={{ flex: 1 }}><h2>{title}</h2>{sub && <p className="muted" style={{ marginTop: 3 }}>{sub}</p>}</div><button type="button" className="ib" onClick={onClose} aria-label="Close"><I n="x" /></button></header>
      <div className="db">{children}</div>
      {foot && <footer>{foot}</footer>}
    </aside>
  </>
);

/* ── toast (mockup #toast) ── */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export const ToastHost = ({ children }) => {
  const [m, setM] = useState('');
  const t = useRef(null);
  const show = useCallback((msg) => { setM(msg); clearTimeout(t.current); t.current = setTimeout(() => setM(''), 3200); }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div id="toast">{m && <div><I n="circle-check" />{m}</div>}</div>
    </ToastCtx.Provider>
  );
};

/* ── popover that closes on outside click (mockup S.od.pop) ── */
export const usePop = () => {
  const [pop, setPop] = useState(null);
  useEffect(() => {
    if (!pop) return undefined;
    const h = (e) => { if (!e.target.closest('[data-pop]')) setPop(null); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [pop]);
  const toggle = (p) => setPop((x) => (x === p ? null : p));
  return [pop, setPop, toggle];
};
