import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { fetchOrders, cancelOrder, fetchOrderById, confirmOrder } from '../orderSlice';
import Pagination from '../../../components/ui/Pagination';
import {
  Search, Download, Eye,
  Clock, Truck, CheckCircle, XCircle, ShoppingBag, Package, ShoppingCart,
} from 'lucide-react';
import { format } from 'date-fns';
import api from '../../../services/api';
import { useMemo } from 'react';

// ─── Type tabs ────────────────────────────────────────────────────────────────
const TYPE_TABS = [
  { id: 'all',  label: 'All Orders'    },
  { id: 'b2b',  label: 'Dealer(B2B)'   },
  { id: 'b2c',  label: 'Buvvas Orders' },
];

// ─── Status filter tabs ───────────────────────────────────────────────────────
const STATUS_TABS = [
  { id: '', label: 'All' },
  { id: 'pending', label: 'New Orders' },
  { id: 'confirmed', label: 'Confirmed' },
  // { id: 'processing', label: 'Processing' },
  { id: 'shipped', label: 'Shipped' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'cancelled', label: 'Cancelled' },
];
// ─── Type badge ───────────────────────────────────────────────────────────────
const TypeBadge = ({ type }) => {
  const isBuvvas = type === 'b2c';
  return (
    <span className={`bv-pill ${isBuvvas ? 'bad' : 'info'}`}>
      {isBuvvas ? 'Buvvas' : 'B2B'}
    </span>
  );
};

// ─── Priority badge ───────────────────────────────────────────────────────────
const PRIORITY_CLS = {
  urgent: 'bad',
  high:   'warn',
  normal: 'good',
};
const PriorityBadge = ({ priority = 'Normal' }) => (
  <span className={`bv-pill capitalize ${
    PRIORITY_CLS[priority.toLowerCase()] || PRIORITY_CLS.normal
  }`}>
    {priority}
  </span>
);

// ─── Status cell ─────────────────────────────────────────────────────────────
const STATUS_CLS = {
  confirmed:  'bv-pill info',
  processing: 'bv-pill vio',
  shipped:    'bv-pill vio',
  delivered:  'bv-pill good',
  cancelled:  'bv-pill bad',
};
const StatusCell = ({ order, onView, onReject, onConfirm }) => {
  if (order.status === 'pending') {
    return (
      <div className="flex flex-col gap-0.5">
        <button
          // onClick={() => onView(order)}
          onClick={() => onConfirm(order._id)}
          className="text-xs font-semibold text-primary-600 hover:underline text-left"
        >
          Accept Order
        </button>
        <button
          onClick={() => onReject(order._id)}
          className="text-xs font-semibold text-red-500 hover:underline text-left"
        >
          Reject Order
        </button>
      </div>
    );
  }
  const cls = STATUS_CLS[order.status] || 'bv-pill';
  return (
    <span className={`${cls} capitalize`}>
      {order.status}
    </span>
  );
};

// ─── New dealer-app order ────────────────────────────────────────────────────
// Placed in the dealer app and still waiting to be accepted or rejected here.
// The highlight goes away by itself once the status moves on from pending.
const isNewDealerOrder = (order) =>
  order.status === 'pending' && order.orderType !== 'b2c' && Boolean(order.dbeOrderId || order.dealerOrderNumber);

const NewOrderBadge = () => (
  <span className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-amber-400 text-white align-middle">
    <span className="relative flex h-1.5 w-1.5">
      <span className="absolute inline-flex h-full w-full rounded-full bg-white opacity-75 motion-safe:animate-ping" />
      <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
    </span>
    New
  </span>
);

// ─── Row action menu ──────────────────────────────────────────────────────────
const RowActions = ({ row, onView }) => (
  <button
    onClick={() => onView(row)}
    className="p-1.5 rounded-lg hover:bg-primary-50 text-slate-400 hover:text-primary-600 transition-colors"
  >
    <Eye size={15} />
  </button>
);

// ─── Stats card ───────────────────────────────────────────────────────────────
// UI only: `ch` is the card's colour (CRM style KPI card). The old colour props are kept but no longer used.
const StatCard = ({ label, value, icon: Icon, ch = '--bv-acc' }) => (
  <div className="bv-card bv-kpi" style={{ '--ch': `var(${ch})` }}>
    <div className="flex items-start justify-between">
      <p className="l">{label}</p>
      <span className="bv-sico"><Icon size={15} /></span>
    </div>
    <p className="v">{value ?? "—"}</p>
  </div>
);
// ─── Main page ────────────────────────────────────────────────────────────────
const OrderListPage = () => {
  const dispatch  = useDispatch();
  const navigate  = useNavigate();
  const { list, pagination, loading } = useSelector((s) => s.order);

  const isValidObjectId = (id) => /^[0-9a-fA-F]{24}$/.test(id);
  const goToOrder = (id) => {
    if (!isValidObjectId(id._id)) {
      toast.error('Cannot open order details – invalid ID.');
      return;
    }
    navigate(`/orders/${id._id}`);
  };
  const [page,        setPage]        = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search,      setSearch]      = useState('');
  // only pass one argument here; default to showing all orders
  const [typeTab,     setTypeTab]     = useState('all');
  const [statusTab,   setStatusTab]   = useState('');
  const [exporting,   setExporting]   = useState(false);
  const [counts,      setCounts]      = useState({
    confirmed: 0, processing: 0, shipped: 0, delivered: 0, cancelled: 0,
    total: 0, pending: 0,
  });

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Enter') {
      setSearch(searchInput);
      setPage(1);
    }
  };

  // Derive counts from the current list (no extra API call needed)
  useEffect(() => {
  if (!list) return;

  // filter orders according to active type tab so stats match the table
  let arr = list;
  if (typeTab === 'b2b') arr = arr.filter(o => o.orderType === 'b2b');
  else if (typeTab === 'b2c') arr = arr.filter(o => o.orderType === 'b2c');

  const newCounts = {
    confirmed: 0,
    processing: 0,
    shipped: 0,
    delivered: 0,
    cancelled: 0,
    pending: 0,
    total: arr.length,
  };

  arr.forEach((order) => {
    const status = order.status?.toLowerCase();

    if (newCounts.hasOwnProperty(status)) {
      newCounts[status] += 1;
    }
  });

  setCounts(newCounts);
}, [list, typeTab]);

const filteredOrders = useMemo(() => {
  if (!list) return [];

  let result = list;

  // type filter
  if (typeTab === "b2b") {
    result = result.filter(o => o.orderType?.toLowerCase() === "b2b");
  } else if (typeTab === "b2c") {
    result = result.filter(o => o.orderType?.toLowerCase() === "b2c");
  }

  // status filter
  if (statusTab) {
    result = result.filter(
      order => order.status?.toLowerCase() === statusTab.toLowerCase()
    );
  }

  return result;
}, [list, statusTab, typeTab]);
  const handleExport = async () => {
    setExporting(true);
    try {
      const params = { page: 1, limit: 10000 };
      if (statusTab)         params.status    = statusTab;
      if (search)            params.search    = search;
      if (typeTab === 'b2b') params.orderType = 'b2b';
      if (typeTab === 'b2c') params.orderType = 'b2c';

      const res = await api.get('/orders', { params });
      const orders = res.data.orders || res.data.data || [];

      const isRetail = typeTab === 'b2c';

      // Headers mirror exactly the visible table columns (excluding Actions)
      const headers = isRetail
        ? ['Order ID', 'Type', 'Customer', 'Date', 'Time', 'Items', 'Amount', 'Payment', 'Status']
        : ['Order ID', 'Dealer / Customer', 'Date', 'Time', 'Items', 'Amount', 'Payment', 'Priority', 'Status'];

      const rows = orders.map((o) => {
        const date   = format(new Date(o.createdAt), 'yyyy-MM-dd');
        const time   = format(new Date(o.createdAt), 'hh:mm a');
        // Match table: orderNumber first, then orderId suffix, then _id suffix
        const orderId = `Order #${o.orderNumber || o.orderId?.slice(-4) || o._id?.slice(-4)}`;
        const amount  = (o.netAmount || 0).toLocaleString('en-IN');
        const items   = `${o.items?.length ?? 0} Items`;

        if (isRetail) {
          // Mirrors B2C table columns: ORDER ID, TYPE, CUSTOMER, DATE & TIME, ITEMS, AMOUNT, PAYMENT, STATUS
          return [
            orderId,
            o.orderType || 'b2c',
            o.customerId?.name || o.customerName || o.dealerId?.businessName || o.dealerId?.name || '—',
            date, time, items, amount,
            o.paymentMethod || o.pricingTier || '—',
            o.status || '—',
          ];
        }

        // Mirrors B2B / All table columns: ORDER ID, DEALER, DATE & TIME, ITEMS, AMOUNT, PAYMENT, PRIORITY, STATUS
        return [
          orderId,
          o.orderType === 'b2c' ? (o.customerId?.name || o.customerName || '—') : (o.dealerId?.businessName || o.dealerId?.name || '—'),
          date, time, items, amount,
          o.paymentMethod || o.pricingTier || '—',
          o.priority || 'Normal',
          o.status || '—',
        ];
      });

      const escape = (v) => `"${String(v).replace(/"/g, '""')}"`;
      const csv = [headers, ...rows].map((r) => r.map(escape).join(',')).join('\n');

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = `orders-${typeTab}-${format(new Date(), 'yyyy-MM-dd')}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Export failed', err);
    } finally {
      setExporting(false);
    }
  };

  // Fetch orders list
  useEffect(() => {
    const params = { page, limit: 20 };
    if (statusTab)         params.status    = statusTab;
    if (search)            params.search    = search;
    if (typeTab === 'b2b') params.orderType = 'b2b';
    if (typeTab === 'b2c') params.orderType = 'b2c';
    dispatch(fetchOrders(params));
  }, [dispatch, page, statusTab, search, typeTab]);

  return (
    <div className="bv-page">

      {/* ── Header ── */}
      <div className="bv-phead">
        <span className="bv-pico"><ShoppingCart size={20} /></span>
        <div className="flex-1 min-w-[220px]">
          <h1>Order Management</h1>
          <p>Track and manage all dealer and Buvvas Ecommerce orders</p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Type tab group */}
          <div className="bv-seg">
            {TYPE_TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => { setTypeTab(t.id); setPage(1); }}
                className={typeTab === t.id ? 'on' : ''}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            onClick={handleExport}
            disabled={exporting}
            className="bv-btn p"
          >
            <Download size={14} /> {exporting ? 'Exporting...' : 'Export'}
          </button>
        </div>
      </div>

      {/* ── Stats row ── */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <StatCard label="Total Orders" value={counts.total} icon={ShoppingBag} ch="--bv-c1" />
        <StatCard label="Confirmed" value={counts.confirmed} icon={Package} ch="--bv-c3" />
        <StatCard label="Processing" value={counts.processing} icon={Clock} ch="--bv-c4" />
        <StatCard label="Shipped" value={counts.shipped} icon={Truck} ch="--bv-c7" />
        <StatCard label="Delivered" value={counts.delivered} icon={CheckCircle} ch="--bv-good" />
        <StatCard label="Cancelled" value={counts.cancelled} icon={XCircle} ch="--bv-bad" />
      </div>

      {/* ── Table card ── */}
      <div className="bv-card bv-listcard">

        {/* Search + status tabs */}
        <div className="flex items-center gap-3 px-3.5 py-3 flex-wrap" style={{ borderBottom: '1px solid var(--bv-line)' }}>
          <div className="bv-search w-72">
            <Search size={14} className="flex-none" />
            <input
              type="text"
              placeholder="Search Order ID, Dealer name..."
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                if (e.target.value === '') { setSearch(''); setPage(1); }
              }}
              onKeyDown={handleSearchKeyDown}
            />
          </div>

          <div className="bv-seg">
            {STATUS_TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => { setStatusTab(t.id); setPage(1); }}
                className={statusTab === t.id ? 'on' : ''}
              >
                {t.label}
                {t.id === 'pending' && counts.pending > 0 ? `(${counts.pending})` : ''}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        {loading ? (
          <div className="bv-scroll flex items-center justify-center" style={{ minHeight: 192 }}>
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
          </div>
        ) : typeTab === 'b2c' ? (
          /* ── Retail (B2C) table ── */
          <div className="bv-scroll">
            <table className="bv-tbl">
              <thead>
                <tr>
                  {['ORDER ID','TYPE','CUSTOMER','DATE & TIME','ITEMS','AMOUNT','PAYMENT','STATUS'].map((h) => (
                    <th key={h}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-14 text-center text-slate-400">No orders found</td>
                  </tr>
                ) : filteredOrders.map((order) => (
                  <tr key={order._id} onClick={() => goToOrder(order)} className="click">

                    {/* Order ID */}
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-slate-800">
                        Order #{order.orderNumber || order._id?.slice(-4)}
                      </p>
                    </td>

                    {/* Type badge */}
                    <td className="px-4 py-3.5">
                      <TypeBadge type={order.orderType || 'b2c'} />
                    </td>

                    {/* Customer */}
                    <td className="px-4 py-3.5 font-medium text-slate-700">
                      {order.customerId?.name || order.customerName || order.dealerId?.businessName || '—'}
                    </td>

                    {/* Date & Time */}
                    <td className="px-4 py-3.5">
                      <p className="text-slate-700 leading-snug">
                        {format(new Date(order.createdAt), 'yyyy-MM-dd')}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {format(new Date(order.createdAt), 'hh:mm a')}
                      </p>
                    </td>

                    {/* Items */}
                    <td className="px-4 py-3.5 text-slate-600">
                      {order.items?.length ?? 0} Items
                    </td>

                    {/* Amount */}
                    <td className="px-4 py-3.5 font-semibold text-slate-800">
                      ₹{(order.netAmount || 0).toLocaleString('en-IN')}
                    </td>

                    {/* Payment */}
                    <td className="px-4 py-3.5 text-slate-600 capitalize">
                      {order.paymentMethod || order.pricingTier || '—'}
                    </td>

                    {/* Status */}
                    <td className="px-4 py-3.5">
                      <StatusCell order={order} onView={goToOrder} onConfirm={(id) => dispatch(confirmOrder(id))} onReject={(id) => dispatch(cancelOrder({ id, reason: 'Rejected by admin' }))} />
                    </td>
 
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          /* ── Dealer (B2B) / All table ── */
          <div className="bv-scroll">
            <table className="bv-tbl">
              <thead>
                <tr>
                  {['ORDER ID','DEALER / CUSTOMER','DATE & TIME','ITEMS','AMOUNT','PAYMENT','PRIORITY','STATUS'].map((h) => (
                    <th key={h}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-14 text-center text-slate-400">No orders found</td>
                  </tr>
                ) : filteredOrders.map((order) => { const isNew = isNewDealerOrder(order); return (
                  <tr
                    key={order._id}
                    onClick={() => goToOrder(order)}
                    className={`transition-colors cursor-pointer ${isNew ? 'bg-amber-50 hover:bg-amber-100' : 'hover:bg-slate-50'}`}
                    title={isNew ? 'New order from the dealer app — waiting to be accepted' : undefined}
                  >

                    {/* Order ID */}
                    <td className={`px-4 py-3.5 ${isNew ? 'border-l-4 border-amber-400' : ''}`}>
                      <button
                        onClick={() => navigate(`/orders/${order._id}`)}
                        className="text-left"
                      >
                        <p className="font-semibold text-slate-800 hover:text-primary-600 transition-colors">
                          {order.orderNumber}
                          {isNew && <NewOrderBadge />}
                          {order.returns?.some((r) => r.status === 'refunded') && (
                            <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-red-100 text-red-500">
                              Returned
                            </span>
                          )}
                        </p>
                        {order.dealerOrderNumber && (
                          <p className="text-xs text-slate-400 mt-0.5">
                            {order.orderType === 'b2c' ? 'Website' : 'Dealer'}: {order.dealerOrderNumber}
                          </p>
                        )}
                      </button>
                    </td>

                    {/* Dealer — or, for Buvvas website orders, the customer */}
                    <td className="px-4 py-3.5 font-medium text-slate-700">
                      {order.orderType === 'b2c' ? (
                        <>
                          {order.customerId?.name || order.customerName || '—'}
                          <p className="text-xs font-normal text-slate-400">Customer{order.customerPhone ? ` · ${order.customerPhone}` : ''}</p>
                        </>
                      ) : (
                        <>
                          {order.dealerId?.businessName || order.dealerId?.name || '—'}
                          {/* Who placed it in the dealer app — owner or team member */}
                          {order.placedBy?.type && (
                            <p className="text-xs font-normal text-slate-400">
                              Placed by: {order.placedBy.type === 'team'
                                ? `${order.placedBy.name || 'Team member'} (Team)`
                                : 'Owner'}
                              {order.placedBy.type === 'team' && order.placedBy.phone ? ` · ${order.placedBy.phone}` : ''}
                            </p>
                          )}
                        </>
                      )}
                    </td>

                    {/* Date & Time */}
                    <td className="px-4 py-3.5">
                      <p className="text-slate-700 leading-snug">
                        {format(new Date(order.createdAt), 'yyyy-MM-dd')}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {format(new Date(order.createdAt), 'hh:mm a')}
                      </p>
                    </td>

                    {/* Items */}
                    <td className="px-4 py-3.5 text-slate-600">
                      {order.items?.length ?? 0} Items
                    </td>

                    {/* Amount */}
                    <td className="px-4 py-3.5 font-semibold text-slate-800">
                      ₹{(order.netAmount || 0).toLocaleString('en-IN')}
                    </td>

                    {/* Payment */}
                    <td className="px-4 py-3.5 text-slate-600 capitalize">
                      {order.paymentMethod || '—'}
                    </td>

                    {/* Priority */}
                    <td className="px-4 py-3.5">
                      <PriorityBadge priority={order.priority || 'Normal'} />
                    </td>

                    {/* Status */}
                    <td className="px-4 py-3.5">
                      <StatusCell order={order} onView={goToOrder} onConfirm={(id) => dispatch(confirmOrder(id))} onReject={(id) => dispatch(cancelOrder({ id, reason: 'Rejected by admin' }))} />
                    </td>

                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
        )}

        <Pagination pagination={pagination} onPageChange={setPage} />
      </div>
    </div>
  );
};

export default OrderListPage;