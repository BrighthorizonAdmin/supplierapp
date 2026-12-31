import { useEffect, useState } from 'react';
import api from '../../../services/api';

// Every active product of one category (the list endpoint gives at most 100 at a time)
const loadProducts = async (category) => {
  const all = [];
  for (let page = 1; ; page += 1) {
    const { data } = await api.get('/products', { params: { category, isActive: true, limit: 100, page } });
    all.push(...(data.data || []));
    if (!data.pagination?.hasNextPage) return all.sort((a, b) => a.name.localeCompare(b.name));
  }
};

/** Printer type, then a product of that type. `onChange` gets the product, or null. */
export default function ProductPicker({ product, onChange, disabled }) {
  const [categories, setCategories] = useState([]);
  const [category, setCategory] = useState('');
  const [products, setProducts] = useState(null); // null while loading
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/products/categories').then(({ data }) => setCategories(data.data || []))
      .catch(() => setError('Could not load the printer types'));
  }, []);

  useEffect(() => {
    if (!category) return undefined;
    let stale = false;
    setProducts(null); setError('');
    loadProducts(category).then((list) => { if (!stale) setProducts(list); })
      .catch(() => { if (!stale) { setProducts([]); setError('Could not load the products'); } });
    return () => { stale = true; };
  }, [category]);

  let hint = 'Select a product…';
  if (!category) hint = 'Select the printer type first';
  else if (!products) hint = 'Loading…';
  else if (!products.length) hint = 'No products of this type';

  return (
    <>
      <label className="block">
        <span className="label">Printer type *</span>
        <select className="input w-full" value={category} disabled={disabled} onChange={(e) => { setCategory(e.target.value); onChange(null); }}>
          <option value="">Select a type…</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="label">Product *</span>
        <select className="input w-full" value={product?._id || ''} disabled={disabled || !products?.length}
          onChange={(e) => onChange(products.find((p) => p._id === e.target.value) || null)}>
          <option value="">{hint}</option>
          {(products || []).map((p) => <option key={p._id} value={p._id}>{p.name}{p.sku ? ` (${p.sku})` : ''}</option>)}
        </select>
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </>
  );
}
