import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import {
  Users, ShoppingCart, DollarSign, Package, RotateCcw,
  AlertTriangle, TrendingUp, AlertCircle, ArrowRight,
  ChevronRight, FileText, UserCheck, ShieldAlert, Plus, FilePen, Trash2,
  BadgeCheck, CheckCircle2, XCircle, Ban, Undo2, CircleDot,
} from 'lucide-react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import {
  fetchKPIs, fetchSalesChart, fetchTopDealers, fetchRecentOrders, fetchRecentActivity, setChartPeriod,
} from '../dashboardSlice';
import KPICard from '../../../components/ui/KPICard';
import StatusBadge from '../../../components/ui/StatusBadge';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { usePermission } from '../../../routes/ProtectedRoute';
import { LOW_STOCK_THRESHOLD } from '../../../utils/stockLevels';

const CHART_PERIODS = [
  { value: 'week',  label: 'Last 7 days' },
  { value: 'month', label: 'This month' },
  { value: 'year',  label: 'This year' },
];

const ORDER_STATUS_CLASS = {
  pending:    'badge-solid-amber',
  confirmed:  'badge-solid-blue',
  processing: 'badge-solid-purple',
  shipped:    'badge-solid-blue',
  delivered:  'badge-solid-green',
  cancelled:  'badge-solid-red',
  draft:      'badge-solid-gray',
};

// ₹1.42 Cr / ₹39.4 L / ₹45K / ₹500 — Indian number units, as used across the business.
const fmtMoney = (v) => {
  const n = Number(v) || 0;
  if (n >= 1_00_00_000) return `₹${(n / 1_00_00_000).toFixed(2)} Cr`;
  if (n >= 1_00_000) return `₹${(n / 1_00_000).toFixed(1)} L`;
  if (n >= 1_000) return `₹${(n / 1_000).toFixed(0)}K`;
  return `₹${n.toLocaleString('en-IN')}`;
};

// Render trend chip — green for positive, red for negative
const Trend = ({ value, label }) => {
  if (value === null || value === undefined) return null;
  const positive = value >= 0;
  return (
    <span className={`text-xs font-semibold ${positive ? 'text-green-600' : 'text-red-500'}`}>
      {positive ? '↑' : '↓'} {Math.abs(value)}% {label}
    </span>
  );
};

// Activity feed wording for audit log entries.
const ACTION_VERBS = {
  create: 'created', update: 'updated', delete: 'deleted', approve: 'approved', reject: 'rejected',
  suspend: 'suspended', confirm: 'confirmed', cancel: 'cancelled', allocate: 'allocated stock for',
  refund: 'refunded', logCall: 'logged a call on', requestDocuments: 'requested documents for',
  advancePipeline: 'moved forward', request_update: 'requested an update on',
  password_change: 'changed the password of', password_reset: 'reset the password of',
  'serial-soft-delete': 'removed a serial from', 'serial-restore': 'restored a serial on',
};
const ENTITY_LABELS = {
  dealer: 'dealer', order: 'order', payment: 'payment', return: 'return', product: 'product',
  inventory: 'inventory item', user: 'user', invoice: 'invoice', warehouse: 'warehouse',
  retailOrder: 'retail order', marketingLead: 'marketing lead', flashSale: 'flash sale',
};
const ACTION_ICONS = {
  create: { icon: Plus, tone: 'bg-blue-100 text-blue-600' },
  update: { icon: FilePen, tone: 'bg-amber-50 text-amber-600' },
  delete: { icon: Trash2, tone: 'bg-red-50 text-red-600' },
  approve: { icon: BadgeCheck, tone: 'bg-emerald-50 text-emerald-600' },
  confirm: { icon: CheckCircle2, tone: 'bg-emerald-50 text-emerald-600' },
  reject: { icon: XCircle, tone: 'bg-red-50 text-red-600' },
  cancel: { icon: Ban, tone: 'bg-red-50 text-red-600' },
  suspend: { icon: Ban, tone: 'bg-red-50 text-red-600' },
  refund: { icon: Undo2, tone: 'bg-violet-50 text-violet-600' },
};

const DashboardPage = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { kpis, salesChart, topDealers, recentOrders, activity, chartPeriod } = useSelector(
    (s) => s.dashboard
  );
  const { hasPermission } = usePermission();

  useEffect(() => {
    dispatch(fetchKPIs());
    dispatch(fetchSalesChart(chartPeriod));
    dispatch(fetchTopDealers());
    dispatch(fetchRecentActivity(25));
    if (hasPermission('orders:read')) {
      dispatch(fetchRecentOrders());
    }
  }, [dispatch, chartPeriod]);

  const feed = (activity || []).filter((entry) => !['login', 'logout'].includes(entry.action)).slice(0, 7);

  return (
    <div className="space-y-6 pb-6">

      {/* ── Row 1: Revenue + Inventory + Orders + Dealers ──────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard
          title="Year Revenue"
          value={fmtMoney(kpis?.yearRevenue)}
          icon={DollarSign}
          color="green"
          subtitle={<Trend value={kpis?.yearRevTrend} label="vs last year" />}
        />
        <KPICard
          title="Inventory Value"
          value={fmtMoney(kpis?.inventoryValue)}
          icon={Package}
          color="red"
        />
        <KPICard
          title="Total Orders"
          value={(kpis?.totalOrders ?? 0).toLocaleString()}
          icon={ShoppingCart}
          color="blue"
          subtitle={<Trend value={kpis?.ordersTrend} label="vs last month" />}
        />
        <KPICard
          title="Active Dealers"
          value={(kpis?.activeDealers ?? 0).toLocaleString()}
          icon={Users}
          color="orange"
          subtitle={
            (kpis?.serviceRequests ?? 0) > 0
              ? `${kpis.serviceRequests} service request${kpis.serviceRequests > 1 ? 's' : ''} pending`
              : 'No open service requests'
          }
        />
      </div>

      {/* ── Row 2: KYC + Total Dealers + Returns + Outstanding ─────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard
          title="Pending KYCs"
          value={(kpis?.pendingApprovals ?? 0).toLocaleString()}
          icon={AlertTriangle}
          color="yellow"
          subtitle={
            (kpis?.pendingApprovals ?? 0) > 0
              ? `${kpis.pendingApprovals} dealer${kpis.pendingApprovals > 1 ? 's' : ''} need review`
              : 'All dealers reviewed'
          }
        />
        <KPICard
          title="Total Dealers"
          value={(kpis?.totalDealers ?? 0).toLocaleString()}
          icon={UserCheck}
          color="blue"
          subtitle={<Trend value={kpis?.dealersTrend} label="vs last month" />}
        />
        <KPICard
          title="Pending Returns"
          value={(kpis?.pendingReturns ?? 0).toLocaleString()}
          icon={RotateCcw}
          color="red"
        />
        <KPICard
          title="Overdue Invoices"
          value={(kpis?.overdueInvoices ?? 0).toLocaleString()}
          icon={TrendingUp}
          color="purple"
          subtitle={
            (kpis?.overdueAmount ?? 0) > 0
              ? `${fmtMoney(kpis.overdueAmount)} outstanding`
              : undefined
          }
        />
      </div>

      {/* ── Main content: Chart + Table | Alerts + Actions ────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">

        {/* Left column (2/3) */}
        <div className="lg:col-span-2 space-y-5">

          {/* Revenue chart */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-800">Revenue Forecast</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  This month: <span className="font-semibold text-slate-600">{fmtMoney(kpis?.monthRevenue)}</span>
                  {kpis?.revenueTrend !== null && kpis?.revenueTrend !== undefined && (
                    <span className={`ml-2 font-semibold ${kpis.revenueTrend >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                      {kpis.revenueTrend >= 0 ? '↑' : '↓'}{Math.abs(kpis.revenueTrend)}% vs last month
                    </span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-1">
                {CHART_PERIODS.map((p) => (
                  <button
                    key={p.value}
                    onClick={() => dispatch(setChartPeriod(p.value))}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      chartPeriod === p.value
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={salesChart} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#3b82f6" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false}
                  tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`}
                />
                <Tooltip
                  contentStyle={{ borderRadius: 10, border: 'none', boxShadow: '0 4px 20px rgba(0,0,0,0.1)', fontSize: 12 }}
                  formatter={(v) => [`₹${v.toLocaleString('en-IN')}`, 'Revenue']}
                />
                <Area type="monotone" dataKey="revenue" stroke="#3b82f6" strokeWidth={2.5} fill="url(#revGrad)" dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {/* Recent Orders table */}
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-800">Recent Orders</h2>
              <button
                onClick={() => navigate('/orders')}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1"
              >
                View All <ChevronRight size={14} />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50/70">
                    <th className="text-left px-5 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wide">Order ID</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wide">Dealer</th>
                    <th className="text-left px-4 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wide">Date</th>
                    <th className="text-right px-4 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wide">Amount</th>
                    <th className="text-center px-5 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wide">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {recentOrders.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center py-8 text-slate-400 text-sm">
                        No recent orders
                      </td>
                    </tr>
                  ) : (
                    recentOrders.map((order) => (
                      <tr
                        key={order._id}
                        className="hover:bg-slate-50/60 cursor-pointer transition-colors"
                        onClick={() => navigate(`/orders/${order._id}`)}
                      >
                        <td className="px-5 py-3.5 font-mono text-xs font-semibold text-blue-600">
                          #{order._id?.slice(-6).toUpperCase()}
                        </td>
                        <td className="px-4 py-3.5 text-slate-700 font-medium">
                          {order.dealerId?.businessName || order.dealerId?.name || '—'}
                        </td>
                        <td className="px-4 py-3.5 text-slate-400 text-xs">
                          {order.createdAt ? format(new Date(order.createdAt), 'dd MMM yyyy') : '—'}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold text-slate-700">
                          ₹{(order.netAmount || order.total || order.totalAmount || 0).toLocaleString('en-IN')}
                        </td>
                        <td className="px-5 py-3.5 text-center">
                          <span className={ORDER_STATUS_CLASS[order.status?.toLowerCase()] || 'badge-solid-gray'}>
                            {order.status?.toUpperCase()}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Live team activity */}
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-800">Live Team Activity</h2>
              {hasPermission('audit:read') && (
                <button onClick={() => navigate('/audit')} className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1">
                  Analytics <ChevronRight size={14} />
                </button>
              )}
            </div>
            {feed.length === 0 ? (
              <p className="text-center py-8 text-slate-400 text-sm">No recent activity</p>
            ) : (
              <ul className="divide-y divide-slate-50">
                {feed.map((entry) => {
                  const { icon: Icon, tone } = ACTION_ICONS[entry.action] || { icon: CircleDot, tone: 'bg-slate-100 text-slate-500' };
                  return (
                    <li key={entry._id} className="flex items-center gap-3 px-5 py-3">
                      <span className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${tone}`}><Icon size={15} /></span>
                      <p className="flex-1 min-w-0 text-sm text-slate-600">
                        <span className="font-semibold text-slate-800">{entry.performedBy?.name || 'System'}</span>{' '}
                        {ACTION_VERBS[entry.action] || entry.action} {ENTITY_LABELS[entry.entity] || entry.entity}
                        {entry.entityId ? ` #${String(entry.entityId).slice(-6).toUpperCase()}` : ''}
                      </p>
                      <span className="text-xs text-slate-400 whitespace-nowrap">
                        {entry.createdAt ? `${formatDistanceToNowStrict(new Date(entry.createdAt))} ago` : ''}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Right column (1/3) */}
        <div className="space-y-5">

          {/* Alerts */}
          <div className="card overflow-hidden">
            <div className="flex items-center gap-2 px-5 py-4 border-b border-slate-100">
              <AlertCircle size={17} className="text-red-500 flex-shrink-0" />
              <h2 className="text-base font-bold text-slate-800">Alerts</h2>
            </div>
            <div className="divide-y divide-slate-50">

              {/* Out of stock */}
              {(kpis?.outOfStockAlerts ?? 0) > 0 ? (
                <div className="flex items-center gap-3 px-5 py-3.5 bg-red-50/80">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-red-800 truncate">Out of Stock</p>
                    <p className="text-xs text-red-500 mt-0.5">{kpis.outOfStockAlerts} product{kpis.outOfStockAlerts > 1 ? 's' : ''} with zero stock</p>
                  </div>
                  <button
                    onClick={() => navigate('/inventory?status=out-of-stock')}
                    className="text-xs font-bold text-red-700 hover:text-red-800 whitespace-nowrap underline underline-offset-2"
                  >
                    Restock
                  </button>
                </div>
              ) : null}

              {/* Low stock */}
              {(kpis?.lowStockAlerts ?? 0) > 0 ? (
                <div className="flex items-center gap-3 px-5 py-3.5 bg-amber-50/70">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-amber-800 truncate">Low Stock Warning</p>
                    <p className="text-xs text-amber-600 mt-0.5">{kpis.lowStockAlerts} item{kpis.lowStockAlerts > 1 ? 's' : ''} with {LOW_STOCK_THRESHOLD} pieces or fewer</p>
                  </div>
                  <button
                    onClick={() => navigate('/inventory?status=low-stock')}
                    className="text-xs font-bold text-amber-700 hover:text-amber-800 whitespace-nowrap underline underline-offset-2"
                  >
                    Restock
                  </button>
                </div>
              ) : null}

              {/* All-clear when both are zero */}
              {(kpis?.outOfStockAlerts ?? 0) === 0 && (kpis?.lowStockAlerts ?? 0) === 0 && (
                <div className="flex items-center gap-3 px-5 py-3.5">
                  <p className="text-sm text-slate-400">No stock alerts</p>
                </div>
              )}

              {/* Delayed shipments */}
              {(kpis?.delayedOrders ?? 0) > 0 ? (
                <div
                  className="flex items-center gap-3 px-5 py-3.5 bg-amber-50/60 cursor-pointer hover:bg-amber-50"
                  onClick={() => navigate('/orders?status=processing')}
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-amber-700 truncate">Delayed Shipments</p>
                    <p className="text-xs text-amber-500 mt-0.5">
                      {kpis.delayedOrders} order{kpis.delayedOrders > 1 ? 's' : ''} stuck &gt; 3 days
                    </p>
                  </div>
                  <ArrowRight size={15} className="text-amber-500 flex-shrink-0" />
                </div>
              ) : (
                <div className="flex items-center gap-3 px-5 py-3.5">
                  <p className="text-sm text-slate-400">No delayed shipments</p>
                </div>
              )}

              {/* Overdue invoices */}
              {(kpis?.overdueInvoices ?? 0) > 0 && hasPermission('invoices:read') && (
                <div
                  className="flex items-center gap-3 px-5 py-3.5 bg-orange-50/60 cursor-pointer hover:bg-orange-50"
                  onClick={() => navigate('/invoices')}
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-orange-700 truncate">Overdue Invoices</p>
                    <p className="text-xs text-orange-400 mt-0.5">
                      {kpis.overdueInvoices} invoice{kpis.overdueInvoices > 1 ? 's' : ''} past due
                      {kpis.overdueAmount > 0 ? ` · ${fmtMoney(kpis.overdueAmount)}` : ''}
                    </p>
                  </div>
                  <ArrowRight size={15} className="text-orange-500 flex-shrink-0" />
                </div>
              )}

              {/* Warranty claims */}
              {(kpis?.warrantyPending ?? 0) > 0 && (
                <div
                  className="flex items-center gap-3 px-5 py-3.5 bg-blue-50/60 cursor-pointer hover:bg-blue-50"
                  onClick={() => navigate('/warranty')}
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-blue-700 truncate">Warranty Claims</p>
                    <p className="text-xs text-blue-400 mt-0.5">
                      {kpis.warrantyPending} claim{kpis.warrantyPending > 1 ? 's' : ''} awaiting review
                    </p>
                  </div>
                  <ArrowRight size={15} className="text-blue-500 flex-shrink-0" />
                </div>
              )}
            </div>
          </div>

          {/* Pending Actions */}
          <div className="card overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">Pending Actions</p>
            </div>
            <div className="p-4 space-y-3">

              {/* New invoice */}
              {hasPermission('invoices:write') && (
                <button
                  onClick={() => navigate('/invoices/new')}
                  className="w-full flex items-center gap-3 p-3.5 rounded-xl border border-slate-100 hover:border-green-200 hover:bg-green-50/40 transition-all text-left group"
                >
                  <div className="w-9 h-9 rounded-xl bg-green-100 flex items-center justify-center flex-shrink-0 group-hover:bg-green-200 transition-colors">
                    <Plus size={16} className="text-green-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-700">New Invoice</p>
                    <p className="text-xs text-slate-400 mt-0.5">Create a sales invoice</p>
                  </div>
                  <ArrowRight size={15} className="text-slate-300 group-hover:text-green-500 flex-shrink-0 transition-colors" />
                </button>
              )}

              {/* Review KYC */}
              <button
                onClick={() => navigate('/onboarding')}
                className="w-full flex items-center gap-3 p-3.5 rounded-xl border border-slate-100 hover:border-blue-200 hover:bg-blue-50/40 transition-all text-left group"
              >
                <div className="w-9 h-9 rounded-xl bg-blue-100 flex items-center justify-center flex-shrink-0 group-hover:bg-blue-200 transition-colors">
                  <FileText size={16} className="text-blue-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-700">Review KYC Docs</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {(kpis?.pendingApprovals ?? 0) > 0
                      ? `${kpis.pendingApprovals} dealer${kpis.pendingApprovals > 1 ? 's' : ''} awaiting approval`
                      : 'No pending approvals'}
                  </p>
                </div>
                <ArrowRight size={15} className="text-slate-300 group-hover:text-blue-500 flex-shrink-0 transition-colors" />
              </button>

              {/* Service Requests */}
              {(kpis?.serviceRequests ?? 0) > 0 && (
                <button
                  onClick={() => navigate('/support')}
                  className="w-full flex items-center gap-3 p-3.5 rounded-xl border border-slate-100 hover:border-amber-200 hover:bg-amber-50/40 transition-all text-left group"
                >
                  <div className="w-9 h-9 rounded-xl bg-amber-100 flex items-center justify-center flex-shrink-0 group-hover:bg-amber-200 transition-colors">
                    <AlertTriangle size={16} className="text-amber-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-700">Open Service Requests</p>
                    <p className="text-xs text-slate-400 mt-0.5">{kpis.serviceRequests} request{kpis.serviceRequests > 1 ? 's' : ''} need attention</p>
                  </div>
                  <ArrowRight size={15} className="text-slate-300 group-hover:text-amber-500 flex-shrink-0 transition-colors" />
                </button>
              )}

              {/* Pending Returns */}
              {(kpis?.pendingReturns ?? 0) > 0 && (
                <button
                  onClick={() => navigate('/returns')}
                  className="w-full flex items-center gap-3 p-3.5 rounded-xl border border-slate-100 hover:border-red-200 hover:bg-red-50/40 transition-all text-left group"
                >
                  <div className="w-9 h-9 rounded-xl bg-red-100 flex items-center justify-center flex-shrink-0 group-hover:bg-red-200 transition-colors">
                    <RotateCcw size={16} className="text-red-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-700">Process Returns</p>
                    <p className="text-xs text-slate-400 mt-0.5">{kpis.pendingReturns} return{kpis.pendingReturns > 1 ? 's' : ''} need review</p>
                  </div>
                  <ArrowRight size={15} className="text-slate-300 group-hover:text-red-500 flex-shrink-0 transition-colors" />
                </button>
              )}

              {/* Warranty Claims */}
              {(kpis?.warrantyPending ?? 0) > 0 && (
                <button
                  onClick={() => navigate('/warranty')}
                  className="w-full flex items-center gap-3 p-3.5 rounded-xl border border-slate-100 hover:border-blue-200 hover:bg-blue-50/40 transition-all text-left group"
                >
                  <div className="w-9 h-9 rounded-xl bg-blue-100 flex items-center justify-center flex-shrink-0 group-hover:bg-blue-200 transition-colors">
                    <ShieldAlert size={16} className="text-blue-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-700">Warranty Claims</p>
                    <p className="text-xs text-slate-400 mt-0.5">{kpis.warrantyPending} claim{kpis.warrantyPending > 1 ? 's' : ''} pending review</p>
                  </div>
                  <ArrowRight size={15} className="text-slate-300 group-hover:text-blue-500 flex-shrink-0 transition-colors" />
                </button>
              )}
            </div>
          </div>

          {/* Top Dealers */}
          {topDealers.length > 0 && (
            <div className="card overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="text-base font-bold text-slate-800">Top Dealers</h2>
              </div>
              <div className="p-4 space-y-3">
                {topDealers.slice(0, 4).map((dealer, i) => (
                  <div key={dealer._id} className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center flex-shrink-0">
                      {i + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-700 truncate">{dealer.businessName}</p>
                      <p className="text-xs text-slate-400">₹{(dealer.totalRevenue || 0).toLocaleString('en-IN')}</p>
                    </div>
                    <span className="badge-blue text-xs">{dealer.pricingTier}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default DashboardPage;
