import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { fetchFlashSales, updateFlashSale, deleteFlashSale } from '../flashSaleSlice';
import { Plus, Zap, Pencil, Trash2, ToggleLeft, ToggleRight } from 'lucide-react';

const fmtDate = (d) => d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

const isLive = (fs) => {
  if (!fs.isEnabled) return false;
  const now = new Date();
  if (new Date(fs.startDate) > now) return false;
  return !fs.endDate || now <= new Date(fs.endDate); // no endDate = runs until manually disabled
};

const FlashSaleCard = ({ flashSale, onEdit, onToggle, onDelete }) => {
  const live = isLive(flashSale);
  return (
    <div className={`bv-item ${!flashSale.isEnabled ? 'off' : ''}`}>
      <div className="flex items-center gap-3 min-w-0">
        <div className="bv-sico" style={{ '--ch': live ? 'var(--bv-c4)' : 'var(--bv-muted)' }}>
          <Zap size={16} />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <b className="text-[13.5px] font-semibold" style={{ color: 'var(--bv-ink)' }}>{flashSale.title}</b>
            {live
              ? <span className="bv-pill good">LIVE</span>
              : <span className="bv-pill">{flashSale.isEnabled ? 'Scheduled' : 'Off'}</span>}
          </div>
          <p className="text-[12px] mt-0.5" style={{ color: 'var(--bv-muted)' }}>
            <span className="bv-pill info" style={{ marginRight: 6 }}>{flashSale.discountPercent}% off</span>
            {flashSale.scope === 'all' ? 'All products' : `${(flashSale.productIds || []).length} products, ${(flashSale.categories || []).length} categories`}
          </p>
          <p className="bv-mono text-[11px] mt-1" style={{ color: 'var(--bv-muted)' }}>
            {fmtDate(flashSale.startDate)} – {flashSale.endDate ? fmtDate(flashSale.endDate) : 'until disabled'}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1.5 flex-none">
        <button
          onClick={() => onToggle(flashSale)}
          title={flashSale.isEnabled ? 'Disable' : 'Enable'}
          className={`bv-ibtn ${flashSale.isEnabled ? 'good' : ''}`}
        >
          {flashSale.isEnabled ? <ToggleRight size={16} /> : <ToggleLeft size={16} />}
        </button>
        <button onClick={() => onEdit(flashSale._id)} className="bv-btn s">
          <Pencil size={12} /> Edit
        </button>
        <button onClick={() => onDelete(flashSale._id)} title="Delete" className="bv-ibtn bad">
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
};

const FlashSaleListPage = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { list, loading } = useSelector((s) => s.flashSale);

  useEffect(() => { dispatch(fetchFlashSales()); }, [dispatch]);

  const handleToggle = (flashSale) => {
    dispatch(updateFlashSale({ id: flashSale._id, isEnabled: !flashSale.isEnabled }));
  };

  const handleDelete = (id) => {
    if (window.confirm('Delete this flash sale?')) dispatch(deleteFlashSale(id));
  };

  return (
    <div className="bv-page">
      <div className="bv-phead">
        <div className="bv-pico"><Zap size={20} /></div>
        <div className="flex-1 min-w-0">
          <h1>Flash Sale</h1>
          <p>Only one flash sale can be live at a time. When live, the discount auto-applies at checkout on the Buvvas website for a customer's first order.</p>
        </div>
        <button onClick={() => navigate('/flash-sales/new')} className="bv-btn p">
          <Plus size={14} /> New Flash Sale
        </button>
      </div>

      <div className="bv-card bv-listcard fit">
        {loading ? (
          <div className="bv-scroll flex items-center justify-center h-64">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2" style={{ borderColor: 'var(--bv-acc)' }} />
          </div>
        ) : list.length === 0 ? (
          <div className="bv-empty">
            <Zap size={22} />
            No flash sales yet
          </div>
        ) : (
          <div className="bv-scroll">
            {list.map((fs) => (
              <FlashSaleCard
                key={fs._id}
                flashSale={fs}
                onEdit={(id) => navigate(`/flash-sales/${id}/edit`)}
                onToggle={handleToggle}
                onDelete={handleDelete}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default FlashSaleListPage;
