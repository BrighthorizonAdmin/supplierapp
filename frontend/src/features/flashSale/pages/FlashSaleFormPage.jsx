import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useParams } from 'react-router-dom';
import { fetchFlashSaleById, createFlashSale, updateFlashSale, clearSelectedFlashSale } from '../flashSaleSlice';
import { fetchProducts, fetchCategories } from '../../products/productSlice';
import { ArrowLeft, Zap } from 'lucide-react';

// datetime-local inputs need "YYYY-MM-DDTHH:mm" in local time — toISOString()
// would shift to UTC and drift the displayed time from what was actually set.
const toDateTimeInput = (d) => {
  if (!d) return '';
  const date = new Date(d);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const FlashSaleFormPage = () => {
  const { id } = useParams();
  const isEdit = !!id;
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { selected } = useSelector((s) => s.flashSale);
  const { list: products, categories } = useSelector((s) => s.product);

  const { register, handleSubmit, watch, reset, formState: { errors, isSubmitting } } = useForm({
    defaultValues: { scope: 'all', isEnabled: false, productIds: [], categories: [] },
  });
  const scope = watch('scope');
  const v = watch(); // UI only: shown in the summary card on the right
  const showDate = (s) => (s ? new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

  useEffect(() => {
    dispatch(fetchProducts({ limit: 200 }));
    dispatch(fetchCategories());
    if (isEdit) dispatch(fetchFlashSaleById(id));
    return () => dispatch(clearSelectedFlashSale());
  }, [dispatch, id, isEdit]);

  useEffect(() => {
    if (isEdit && selected) {
      reset({
        title: selected.title,
        discountPercent: selected.discountPercent,
        startDate: toDateTimeInput(selected.startDate),
        endDate: toDateTimeInput(selected.endDate),
        isEnabled: selected.isEnabled,
        scope: selected.scope || 'all',
        productIds: (selected.productIds || []).map((p) => (typeof p === 'string' ? p : p._id)),
        categories: selected.categories || [],
      });
    }
  }, [selected, isEdit, reset]);

  const onSubmit = async (data) => {
    // The datetime-local inputs give back a plain "no timezone" string
    // (e.g. "2026-08-10T16:05"), which a server running in a different
    // timezone than the browser would misinterpret as its own local time.
    // Converting to an ISO string here bakes in an explicit UTC offset, so
    // the moment means the same thing no matter where the backend runs.
    const toUtcIso = (localDateTimeStr) => localDateTimeStr ? new Date(localDateTimeStr).toISOString() : null;
    const payload = {
      title: data.title,
      discountPercent: Number(data.discountPercent),
      startDate: toUtcIso(data.startDate),
      endDate: toUtcIso(data.endDate),
      isEnabled: data.isEnabled,
      scope: data.scope,
      productIds: data.scope === 'selected' ? data.productIds : [],
      categories: data.scope === 'selected' ? data.categories : [],
    };
    const action = isEdit
      ? await dispatch(updateFlashSale({ id, ...payload }))
      : await dispatch(createFlashSale(payload));
    if (!action.error) navigate('/flash-sales');
  };

  return (
    <div className="bv-page">
      <div className="bv-phead">
        <button type="button" onClick={() => navigate('/flash-sales')} className="bv-ibtn" title="Back to Flash Sales">
          <ArrowLeft size={15} />
        </button>
        <div className="bv-pico"><Zap size={18} /></div>
        <div className="flex-1 min-w-0">
          <h1>{isEdit ? 'Edit Flash Sale' : 'New Flash Sale'}</h1>
          <p>Set the discount, when it runs and which products it covers.</p>
        </div>
        <button type="button" onClick={() => navigate('/flash-sales')} className="bv-btn s">
          Cancel
        </button>
        <button type="submit" form="flash-sale-form" disabled={isSubmitting} className="bv-btn p">
          <Zap size={13} /> {isSubmitting ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Flash Sale'}
        </button>
      </div>

      <form id="flash-sale-form" onSubmit={handleSubmit(onSubmit)} className="bv-g12">
        <div className="bv-col">
        <div className="bv-card bv-form">
        <div className="bv-form-h">
          <b>Flash sale details</b>
          <p>Name, discount and the time it runs.</p>
        </div>

        <div className="bv-form-b">
          <div className="bv-grid2">
            <div>
              <label className="bv-lbl">Title</label>
              <input {...register('title', { required: 'Required' })} className="bv-input" placeholder="e.g. Diwali Flash Sale" />
              {errors.title && <p className="bv-err">{errors.title.message}</p>}
            </div>

            <div>
              <label className="bv-lbl">Discount %</label>
              <input
                type="number" min={1} max={100}
                {...register('discountPercent', { required: 'Required', min: 1, max: 100 })}
                className="bv-input" placeholder="10"
              />
              {errors.discountPercent && <p className="bv-err">Enter a value between 1 and 100</p>}
            </div>
          </div>

          <div className="bv-grid2">
            <div>
              <label className="bv-lbl">Start Date & Time</label>
              <input type="datetime-local" {...register('startDate', { required: 'Required' })} className="bv-input" />
            </div>
            <div>
              <label className="bv-lbl">End Date & Time (optional)</label>
              <input type="datetime-local" {...register('endDate')} className="bv-input" />
              <p className="bv-hint">Leave blank to run until you disable it manually.</p>
            </div>
          </div>
        </div>
        </div>

        <div className="bv-card bv-form">
        <div className="bv-form-h">
          <b>Applies to</b>
          <p>Choose all products, or pick categories and products.</p>
        </div>
        <div className="bv-form-b">
          <div>
            <div className="bv-choice">
              <label>
                <input type="radio" value="all" {...register('scope')} /> All products
              </label>
              <label>
                <input type="radio" value="selected" {...register('scope')} /> Specific products / categories
              </label>
            </div>
          </div>

          {scope === 'selected' && (
            <div className="bv-sect">
              <div>
                <label className="bv-lbl">Categories</label>
                <select multiple {...register('categories')} className="bv-input h-28">
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="bv-lbl">Products</label>
                <select multiple {...register('productIds')} className="bv-input h-32">
                  {products.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </select>
              </div>
            </div>
          )}

          <label className="bv-check">
            <input type="checkbox" {...register('isEnabled')} />
            Enable this flash sale (turns off any other live flash sale)
          </label>
        </div>
        </div>
        </div>

        <div className="bv-col">
          <div className="bv-card bv-form">
            <div className="bv-form-h">
              <b>Summary</b>
              <p>Updates as you fill the form.</p>
            </div>
            <div className="bv-sum">
              <div className="bv-sum-hero">
                <div className="bv-sico" style={{ '--ch': 'var(--bv-c4)', width: 38, height: 38 }}><Zap size={18} /></div>
                <div className="min-w-0">
                  <div className="bv-sum-big">{v.discountPercent ? `${v.discountPercent}% off` : '—% off'}</div>
                  <div className="bv-sum-t">{v.title || 'Untitled flash sale'}</div>
                </div>
              </div>
              <dl>
                <dt>Starts</dt><dd>{showDate(v.startDate) || 'Not set'}</dd>
                <dt>Ends</dt><dd>{v.endDate ? showDate(v.endDate) : 'Until disabled'}</dd>
                <dt>Applies to</dt>
                <dd>{v.scope === 'selected'
                  ? `${(v.categories || []).length} categories, ${(v.productIds || []).length} products`
                  : 'All products'}</dd>
                <dt>Status</dt>
                <dd>{v.isEnabled ? <span className="bv-pill good">Enabled on save</span> : <span className="bv-pill">Off</span>}</dd>
              </dl>
              <div className="bv-note">
                Only one flash sale can be live at a time. When live, the discount auto-applies at checkout on the Buvvas website for a customer's first order.
              </div>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
};

export default FlashSaleFormPage;
