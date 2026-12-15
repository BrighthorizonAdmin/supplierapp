import { useEffect, useMemo, useState } from 'react';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { Bell, BellRing, Loader2, Mail, Search, Send, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../../services/api';
import Pagination from '../../../components/ui/Pagination';
import { usePermission } from '../../../routes/ProtectedRoute';

// Visitors of buvvas.com who accepted "Offers & notifications" cookies.
// Recorded by the website (backend: modules/websiteVisitors). A notification goes
// out as a browser push (if the visitor allowed it) and an email (if the visitor
// signed in or entered an email at checkout).

const REACH = [
  ['', 'Everyone'],
  ['push', 'Browser push allowed'],
  ['email', 'Has email'],
  ['none', "Can't be notified"],
];

const fmtDate = (d) => (d ? format(new Date(d), 'dd MMM yyyy, hh:mm a') : '—');
const ago = (d) => (d ? `${formatDistanceToNowStrict(new Date(d))} ago` : '');

function sourceOf(v) {
  if (v.utm?.source) return [v.utm.source, v.utm.medium, v.utm.campaign].filter(Boolean).join(' / ');
  if (v.referrer) {
    try { return new URL(v.referrer).hostname.replace(/^www\./, ''); } catch { return v.referrer; }
  }
  return 'Direct';
}

const canReach = (v, pushReady) => (pushReady && v.push?.enabled) || Boolean(v.email);

function NotifyModal({ target, matched, pushReady, onClose, onSent }) {
  const [form, setForm] = useState({ title: '', message: '', url: '/' });
  const [sending, setSending] = useState(false);
  const isAll = Boolean(target.all);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const send = async (e) => {
    e.preventDefault();
    setSending(true);
    try {
      const { data } = isAll
        ? await api.post('/website-visitors/notify-all', { ...form, search: target.search })
        : await api.post(`/website-visitors/${target._id}/notify`, form);
      if (isAll) {
        const s = data.data;
        toast.success(`Sent to ${s.matched - s.failed} of ${s.matched} visitors (${s.push} push, ${s.email} email)`);
      } else {
        const r = data.data;
        const parts = [r.push === 'sent' && 'browser push', r.email === 'sent' && 'email'].filter(Boolean);
        if (parts.length) toast.success(`Sent by ${parts.join(' and ')}`);
        else toast.error('Could not deliver — the visitor may have turned notifications off');
      }
      onSent();
      onClose();
    } catch {
      // The api interceptor already shows the error.
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form onSubmit={send} role="dialog" aria-modal="true" aria-labelledby="notify-title" className="card w-full max-w-lg p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="notify-title" className="text-lg font-semibold text-slate-900">
              {isAll ? 'Send notification to all' : 'Send notification'}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {isAll
                ? `${matched} visitor${matched === 1 ? '' : 's'}${target.search ? ` matching “${target.search}”` : ''} who can be reached.`
                : `To ${target.name || 'Guest visitor'}${target.email ? ` · ${target.email}` : ''}`}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 p-2" aria-label="Close"><X size={18} /></button>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <label className="label" htmlFor="n-title">Title</label>
            <input id="n-title" className="input" maxLength={120} required value={form.title} onChange={set('title')} placeholder="e.g. Diwali offer on receipt printers" />
          </div>
          <div>
            <label className="label" htmlFor="n-message">Message</label>
            <textarea id="n-message" className="input min-h-[96px]" maxLength={500} required value={form.message} onChange={set('message')} placeholder="e.g. Get 10% off all 3-inch printers this week." />
          </div>
          <div>
            <label className="label" htmlFor="n-url">Opens this page</label>
            <input id="n-url" className="input" value={form.url} onChange={set('url')} placeholder="/products or https://buvvas.com/…" />
            <p className="mt-1 text-xs text-slate-500">A buvvas.com page. Leave “/” for the homepage.</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            Delivered as a <b>browser notification</b> to visitors who allowed it{pushReady ? '' : ' (not set up on the server yet)'} and as an <b>email</b> to visitors with an email address.
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={onClose} className="btn-secondary inline-flex items-center justify-center gap-2 text-sm">Cancel</button>
          <button type="submit" disabled={sending} className="btn-primary inline-flex items-center justify-center gap-2 text-sm">
            {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            {isAll ? 'Send to all' : 'Send'}
          </button>
        </div>
      </form>
    </div>
  );
}

const WebsiteCookiesPage = () => {
  const { hasPermission } = usePermission();
  const canWrite = hasPermission('visitors:write');
  const [filters, setFilters] = useState({ search: '', reach: '', page: 1 });
  const [searchInput, setSearchInput] = useState('');
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [summary, setSummary] = useState({ visitors: 0, push: 0, email: 0, signedIn: 0 });
  const [pushReady, setPushReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [notifyTarget, setNotifyTarget] = useState(null);
  const [reachableCount, setReachableCount] = useState(0);

  // Search as you type (debounced).
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === searchInput.trim() ? f : { ...f, search: searchInput.trim(), page: 1 })), 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api.get('/website-visitors', { params: { ...filters, limit: 25 }, signal: controller.signal })
      .then(({ data }) => {
        setRows(data.data || []);
        setPagination(data.pagination);
        setSummary(data.summary || { visitors: 0, push: 0, email: 0, signedIn: 0 });
        setPushReady(Boolean(data.pushReady));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [filters, refreshKey]);

  const startIndex = useMemo(() => ((pagination?.page || 1) - 1) * (pagination?.limit || 25), [pagination]);

  const openSendAll = async () => {
    // How many of the current search can actually be reached (push or email).
    try {
      const [push, email] = await Promise.all([
        api.get('/website-visitors', { params: { search: filters.search, reach: 'push', limit: 1 } }),
        api.get('/website-visitors', { params: { search: filters.search, reach: 'email', limit: 1 } }),
      ]);
      setReachableCount(Math.max(pushReady ? push.data.pagination.total : 0, email.data.pagination.total));
    } catch { setReachableCount(0); }
    setNotifyTarget({ all: true, search: filters.search });
  };

  const removeVisitor = async (v) => {
    if (!window.confirm(`Delete the record for ${v.name || 'this guest visitor'}? This cannot be undone.`)) return;
    try {
      await api.delete(`/website-visitors/${v._id}`);
      toast.success('Visitor record deleted');
      setRefreshKey((k) => k + 1);
    } catch { /* toast shown by api */ }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Cookies</h1>
          <p className="text-sm text-slate-500 mt-0.5">Visitors of buvvas.com who accepted offers &amp; notifications cookies</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input w-64 pl-9"
            placeholder="Search name, email, phone, city…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label="Search visitors"
          />
        </div>
        <select className="input w-52" value={filters.reach} onChange={(e) => setFilters((f) => ({ ...f, reach: e.target.value, page: 1 }))} aria-label="Filter by how visitors can be reached">
          {REACH.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        {canWrite && (
          <button type="button" className="btn-primary inline-flex items-center justify-center gap-2 text-sm" onClick={openSendAll} disabled={!summary.push && !summary.email}>
            <BellRing size={16} /> Send to all
          </button>
        )}
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <span className="badge-blue px-3 py-1.5 text-sm">{summary.visitors} visitors accepted</span>
        <span className="badge-green gap-1.5 px-3 py-1.5 text-sm"><Bell size={14} /> {summary.push} allow browser push</span>
        <span className="badge-purple gap-1.5 px-3 py-1.5 text-sm"><Mail size={14} /> {summary.email} with email</span>
        <span className="badge-gray px-3 py-1.5 text-sm">{summary.signedIn} signed in</span>
        {!pushReady && <span className="badge-yellow px-3 py-1.5 text-sm">Browser push is not set up on this server (VAPID keys missing) — email only</span>}
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-[1500px] w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">User name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Device</th>
                <th className="px-4 py-3">Browser</th>
                <th className="px-4 py-3">First visit</th>
                <th className="px-4 py-3">Last visit</th>
                <th className="px-4 py-3 text-right">Visits</th>
                <th className="px-4 py-3 text-right">Pages viewed</th>
                <th className="px-4 py-3">Last page</th>
                <th className="px-4 py-3">Came from</th>
                <th className="px-4 py-3">Notifications</th>
                <th className="px-4 py-3 text-right">Sent</th>
                {canWrite && <th className="px-4 py-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={16} className="px-4 py-16 text-center text-slate-500"><Loader2 className="mx-auto animate-spin" /></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={16} className="px-4 py-16 text-center text-slate-500">
                  {filters.search || filters.reach ? 'No visitors match this search.' : 'No visitors yet. Visitors appear here after they accept cookies on buvvas.com.'}
                </td></tr>
              ) : rows.map((v, i) => (
                <tr key={v._id} className="align-top hover:bg-slate-50/60">
                  <td className="px-4 py-3 text-slate-500">{startIndex + i + 1}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{v.name || 'Guest'}</div>
                    {!v.name && <div className="text-xs text-slate-400">ID {v.visitorId.slice(0, 8)}</div>}
                  </td>
                  <td className="px-4 py-3">{v.email || <span className="text-slate-400">—</span>}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{v.phone || <span className="text-slate-400">—</span>}</td>
                  <td className="px-4 py-3">{[v.city, v.state, v.pincode].filter(Boolean).join(', ') || <span className="text-slate-400">—</span>}</td>
                  <td className="px-4 py-3 whitespace-nowrap capitalize">{[v.device?.kind, v.device?.os].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{v.device?.browser || '—'}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{fmtDate(v.firstSeenAt)}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{fmtDate(v.lastSeenAt)}<div className="text-xs text-slate-400">{ago(v.lastSeenAt)}</div></td>
                  <td className="px-4 py-3 text-right tabular-nums">{v.visitCount || 0}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{v.pageViewCount || 0}</td>
                  <td className="px-4 py-3 max-w-[220px]">
                    <a href={`https://buvvas.com${v.lastPage || '/'}`} target="_blank" rel="noreferrer" className="text-sm font-medium text-primary-600 hover:underline block truncate" title={(v.recentPages || []).map((p) => p.path).join('\n')}>
                      {v.lastPage || '/'}
                    </a>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{sourceOf(v)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      <span className={v.push?.enabled && pushReady ? 'badge-green' : 'badge-gray gap-1.5'}><Bell size={12} /> Push {v.push?.enabled ? 'on' : 'off'}</span>
                      <span className={v.email ? 'badge-purple gap-1.5' : 'badge-gray gap-1.5'}><Mail size={12} /> Email {v.email ? 'yes' : 'no'}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {v.notificationsSent || 0}
                    {v.lastNotifiedAt && <div className="text-xs text-slate-400">{ago(v.lastNotifiedAt)}</div>}
                  </td>
                  {canWrite && (
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          className="btn-primary inline-flex items-center justify-center gap-2 whitespace-nowrap px-3 py-1.5 text-xs"
                          disabled={!canReach(v, pushReady)}
                          title={canReach(v, pushReady) ? 'Send a notification to this visitor' : 'This visitor has not allowed browser notifications and has no email'}
                          onClick={() => setNotifyTarget(v)}
                        >
                          <Send size={14} /> Send notification
                        </button>
                        <button type="button" className="rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 p-2 text-slate-400 hover:text-red-600" onClick={() => removeVisitor(v)} aria-label={`Delete ${v.name || 'guest'} record`}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination pagination={pagination} onPageChange={(page) => setFilters((f) => ({ ...f, page }))} />
      </div>

      {notifyTarget && (
        <NotifyModal
          target={notifyTarget}
          matched={reachableCount}
          pushReady={pushReady}
          onClose={() => setNotifyTarget(null)}
          onSent={() => setRefreshKey((k) => k + 1)}
        />
      )}
    </div>
  );
};

export default WebsiteCookiesPage;
