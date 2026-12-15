// Buvvas CRM — masters behind quotations: Products, Price Lists and Quotation Templates (CRM's own, not the supplier's).
import { useState } from 'react';
import { I, Pill, Btn, Card, Dlg, OB, Ofr } from './kit';
import { crmApi, errMsg, isQuietError } from '../crmApi';
import { UOMS, money } from './QuoteParts';

const useFail = (toast) => (e) => { if (!isQuietError(e)) toast(errMsg(e)); };

/* ── Products ── */
const ProductDlg = ({ p, onClose, onSave, toast }) => {
  const [f, setF] = useState({ code: '', name: '', description: '', category: '', uom: 'Unit(s)', price: 0, gst: 18, hsn: '', active: true, ...(p || {}) });
  const s = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  return (
    <Dlg title={p ? `Edit ${p.name}` : 'Create Product'} onClose={onClose} foot={<><OB t="Save & Close" cls="p" onClick={() => (f.name.trim() ? onSave({ ...f, price: Number(f.price) || 0, gst: Number(f.gst) || 0 }) : toast('Enter the product name'))} /><OB t="Discard" onClick={onClose} /></>}>
      <input className="otitle" placeholder="Product name, e.g. Ginesys POS Site Annual Subscription" aria-label="Product name" value={f.name} onChange={s('name')} />
      <div className="ogrid" style={{ marginTop: 12 }}>
        <div>
          <Ofr label="Internal Reference" id="pc"><input className="oin" id="od-pc" value={f.code} onChange={s('code')} placeholder="e.g. POS-SITE" /></Ofr>
          <Ofr label="Category" id="pcat"><input className="oin" id="od-pcat" value={f.category} onChange={s('category')} placeholder="e.g. License Fees" /></Ofr>
          <Ofr label="Unit of Measure" id="pu"><select className="oin" id="od-pu" value={f.uom} onChange={s('uom')}>{[...new Set([...UOMS, f.uom])].map((u) => <option key={u}>{u}</option>)}</select></Ofr>
          <Ofr label="Active" id="pa"><input type="checkbox" id="od-pa" style={{ accentColor: 'var(--acc)' }} checked={!!f.active} onChange={s('active')} /></Ofr>
        </div>
        <div>
          <Ofr label="Sales Price" id="pp" help="Excluding GST"><input className="oin" id="od-pp" type="number" min="0" step="any" value={f.price} onChange={s('price')} /></Ofr>
          <Ofr label="GST %" id="pg"><select className="oin" id="od-pg" value={f.gst} onChange={s('gst')}>{[0, 5, 12, 18, 28].map((g) => <option key={g} value={g}>{g}%</option>)}</select></Ofr>
          <Ofr label="HSN / SAC" id="ph"><input className="oin" id="od-ph" value={f.hsn} onChange={s('hsn')} /></Ofr>
        </div>
      </div>
      <textarea className="oin" rows={3} style={{ marginTop: 10 }} placeholder="Description printed on the quotation…" value={f.description} onChange={s('description')} />
    </Dlg>
  );
};

export const ProductsMaster = ({ list, setList, canWrite, toast }) => {
  const [dlg, setDlg] = useState(null);
  const fail = useFail(toast);
  return (
    <Card t="Products" sub="What we sell. Used on quotation lines with their price, unit and GST." fl act={canWrite && <Btn t="Create" ic="plus" k="p" onClick={() => setDlg({})} />}>
      {list.length ? (
        <div className="tw"><table className="tbl">
          <thead><tr><th>Reference</th><th>Name</th><th>Category</th><th>UoM</th><th className="r">Sales Price</th><th className="r">GST</th><th>HSN / SAC</th><th>Status</th>{canWrite && <th style={{ width: 70 }} />}</tr></thead>
          <tbody>{list.map((p) => (
            <tr key={p._id} className={canWrite ? 'click' : ''} onClick={() => canWrite && setDlg({ p })}>
              <td><span className="mono">{p.code || '—'}</span></td><td><b>{p.name}</b>{p.description && <div className="sm muted" style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.description}</div>}</td>
              <td>{p.category}</td><td>{p.uom}</td><td className="r num">{money(p.price)}</td><td className="r">{p.gst}%</td><td>{p.hsn}</td>
              <td>{p.active === false ? <Pill t="Archived" /> : <Pill t="Active" tone="good" />}</td>
              {canWrite && <td onClick={(e) => e.stopPropagation()}><span className="row" style={{ gap: 2 }}><button type="button" className="ib" style={{ width: 26, height: 26 }} title="Edit" aria-label={`Edit ${p.name}`} onClick={() => setDlg({ p })}><I n="pencil" /></button><button type="button" className="ib" style={{ width: 26, height: 26 }} title="Remove" aria-label={`Remove ${p.name}`} onClick={async () => { try { const r = await crmApi.removeProduct(p._id); setList((l) => (r.archived ? l.map((x) => (x._id === p._id ? { ...x, active: false } : x)) : l.filter((x) => x._id !== p._id))); toast(r.archived ? `${p.name} is used on quotations, so it was archived` : `${p.name} removed`); } catch (e) { fail(e); } }}><I n="trash-2" /></button></span></td>}
            </tr>
          ))}</tbody>
        </table></div>
      ) : <div className="empty">No products yet. Click Create to add the first one.</div>}
      {dlg && <ProductDlg p={dlg.p} toast={toast} onClose={() => setDlg(null)} onSave={async (b) => {
        try { const x = dlg.p ? await crmApi.updateProduct(dlg.p._id, b) : await crmApi.createProduct(b); setList((l) => (dlg.p ? l.map((y) => (y._id === x._id ? x : y)) : [...l, x].sort((a, c) => a.name.localeCompare(c.name)))); setDlg(null); toast(`${x.name} saved`); } catch (e) { fail(e); }
      }} />}
    </Card>
  );
};

/* ── Price Lists ── */
const PriceListDlg = ({ pl, products, onClose, onSave, toast }) => {
  const [f, setF] = useState({ name: pl?.name || '', discount: pl?.discount || 0, active: pl ? pl.active !== false : true, items: (pl?.items || []).map((i) => ({ product: i.product?._id || i.product, price: i.price })) });
  const setItem = (k, patch) => setF((x) => ({ ...x, items: x.items.map((it, j) => (j === k ? { ...it, ...patch } : it)) }));
  return (
    <Dlg title={pl ? `Edit ${pl.name}` : 'Create Price List'} onClose={onClose} foot={<><OB t="Save & Close" cls="p" onClick={() => (f.name.trim() ? onSave({ ...f, discount: Number(f.discount) || 0, items: f.items.filter((i) => i.product).map((i) => ({ product: i.product, price: Number(i.price) || 0 })) }) : toast('Enter the price list name'))} /><OB t="Discard" onClick={onClose} /></>}>
      <input className="otitle" placeholder="Price list name, e.g. Dealer" aria-label="Price list name" value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} />
      <div style={{ marginTop: 12 }}>
        <Ofr label="Discount on list price" id="pld" help="Used for every product without a special price below"><input className="oin" id="od-pld" type="number" min="0" max="100" step="any" value={f.discount} onChange={(e) => setF((x) => ({ ...x, discount: e.target.value }))} /><span className="muted">%</span></Ofr>
        <Ofr label="Active" id="pla"><input type="checkbox" id="od-pla" style={{ accentColor: 'var(--acc)' }} checked={f.active} onChange={(e) => setF((x) => ({ ...x, active: e.target.checked }))} /></Ofr>
      </div>
      <div className="osec">Special prices</div>
      <div className="olist" style={{ border: 0 }}><table>
        <thead><tr><th>Product</th><th>List price</th><th>Price on this list</th><th /></tr></thead>
        <tbody>
          {f.items.map((it, k) => { const p = products.find((x) => x._id === it.product); return (
            <tr key={k} style={{ cursor: 'default' }}>
              <td><select className="oin" value={it.product} onChange={(e) => { const np = products.find((x) => x._id === e.target.value); setItem(k, { product: e.target.value, price: np ? np.price : it.price }); }} aria-label="Product"><option value="">Choose…</option>{products.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}</select></td>
              <td className="num">{p ? money(p.price) : '—'}</td>
              <td><input className="oin num" type="number" min="0" step="any" value={it.price} onChange={(e) => setItem(k, { price: e.target.value })} aria-label="Price" /></td>
              <td><button type="button" className="oib" onClick={() => setF((x) => ({ ...x, items: x.items.filter((_, j) => j !== k) }))} aria-label="Remove line"><I n="x" /></button></td>
            </tr>
          ); })}
          <tr style={{ cursor: 'default' }}><td colSpan={4}><a style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => setF((x) => ({ ...x, items: [...x.items, { product: '', price: 0 }] }))}>Add a line</a></td></tr>
        </tbody>
      </table></div>
    </Dlg>
  );
};

export const PriceListsMaster = ({ list, setList, products, canWrite, toast }) => {
  const [dlg, setDlg] = useState(null);
  const fail = useFail(toast);
  return (
    <Card t="Price Lists" sub="Chosen on a quotation. A product's price comes from its special price here, otherwise the list price less the list's discount." fl act={canWrite && <Btn t="Create" ic="plus" k="p" onClick={() => setDlg({})} />}>
      {list.length ? (
        <div className="tw"><table className="tbl">
          <thead><tr><th>Name</th><th className="r">Discount</th><th>Special prices</th><th>Status</th>{canWrite && <th style={{ width: 70 }} />}</tr></thead>
          <tbody>{list.map((pl) => (
            <tr key={pl._id} className={canWrite ? 'click' : ''} onClick={() => canWrite && setDlg({ pl })}>
              <td><b>{pl.name}</b></td><td className="r">{pl.discount || 0}%</td>
              <td>{(pl.items || []).length ? (pl.items || []).slice(0, 3).map((i) => `${i.product?.name || '?'} ${money(i.price)}`).join(', ') + ((pl.items || []).length > 3 ? ` +${pl.items.length - 3} more` : '') : <span className="muted">None</span>}</td>
              <td>{pl.active === false ? <Pill t="Archived" /> : <Pill t="Active" tone="good" />}</td>
              {canWrite && <td onClick={(e) => e.stopPropagation()}><span className="row" style={{ gap: 2 }}><button type="button" className="ib" style={{ width: 26, height: 26 }} title="Edit" aria-label={`Edit ${pl.name}`} onClick={() => setDlg({ pl })}><I n="pencil" /></button><button type="button" className="ib" style={{ width: 26, height: 26 }} title="Remove" aria-label={`Remove ${pl.name}`} onClick={async () => { try { await crmApi.removePriceList(pl._id); setList((l) => l.filter((x) => x._id !== pl._id)); toast(`${pl.name} removed`); } catch (e) { fail(e); } }}><I n="trash-2" /></button></span></td>}
            </tr>
          ))}</tbody>
        </table></div>
      ) : <div className="empty">No price lists yet. Without one, quotations use each product's list price.</div>}
      {dlg && <PriceListDlg pl={dlg.pl} products={products.filter((p) => p.active !== false)} toast={toast} onClose={() => setDlg(null)} onSave={async (b) => {
        try { const x = dlg.pl ? await crmApi.updatePriceList(dlg.pl._id, b) : await crmApi.createPriceList(b); setList((l) => (dlg.pl ? l.map((y) => (y._id === x._id ? x : y)) : [...l, x])); setDlg(null); toast(`${x.name} saved`); } catch (e) { fail(e); }
      }} />}
    </Card>
  );
};

/* ── Quotation Templates ── */
const TemplateDlg = ({ tp, products, onClose, onSave, toast }) => {
  const [f, setF] = useState({ name: tp?.name || '', validityDays: tp?.validityDays ?? 30, terms: tp?.terms || '', lines: (tp?.lines || []).map((l) => ({ kind: l.kind, product: l.product?._id || l.product || '', description: l.description || '', qty: l.qty || 1 })) });
  const setLine = (k, patch) => setF((x) => ({ ...x, lines: x.lines.map((l, j) => (j === k ? { ...l, ...patch } : l)) }));
  const add = (kind) => setF((x) => ({ ...x, lines: [...x.lines, { kind, product: '', description: '', qty: 1 }] }));
  return (
    <Dlg title={tp ? `Edit ${tp.name}` : 'Create Quotation Template'} size="lg" onClose={onClose} foot={<><OB t="Save & Close" cls="p" onClick={() => (f.name.trim() ? onSave({ ...f, validityDays: Number(f.validityDays) || 0 }) : toast('Enter the template name'))} /><OB t="Discard" onClick={onClose} /></>}>
      <input className="otitle" placeholder="Template name, e.g. Annual SaaS Subscription" aria-label="Template name" value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} />
      <div style={{ marginTop: 12 }}><Ofr label="Quotation validity" id="tv"><input className="oin" id="od-tv" type="number" min="0" value={f.validityDays} onChange={(e) => setF((x) => ({ ...x, validityDays: e.target.value }))} /><span className="muted">days</span></Ofr></div>
      <div className="osec">Default lines</div>
      <div className="olist" style={{ border: 0 }}><table>
        <thead><tr><th>Product / Section / Note</th><th>Quantity</th><th /></tr></thead>
        <tbody>
          {f.lines.map((l, k) => (
            <tr key={k} style={{ cursor: 'default' }}>
              <td>{l.kind === 'product'
                ? <select className="oin" value={l.product} onChange={(e) => setLine(k, { product: e.target.value })} aria-label="Product"><option value="">Choose a product…</option>{products.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
                : <input className="oin" style={l.kind === 'section' ? { fontWeight: 700 } : { fontStyle: 'italic' }} value={l.description} placeholder={l.kind === 'section' ? 'Section name' : 'Note'} onChange={(e) => setLine(k, { description: e.target.value })} aria-label={l.kind} />}</td>
              <td>{l.kind === 'product' && <input className="oin num" type="number" min="0" step="any" value={l.qty} onChange={(e) => setLine(k, { qty: e.target.value })} aria-label="Quantity" />}</td>
              <td><button type="button" className="oib" onClick={() => setF((x) => ({ ...x, lines: x.lines.filter((_, j) => j !== k) }))} aria-label="Remove line"><I n="x" /></button></td>
            </tr>
          ))}
          <tr style={{ cursor: 'default' }}><td colSpan={3}><span className="row" style={{ gap: 14 }}><a style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => add('product')}>Add a product</a><a style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => add('section')}>Add a section</a><a style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => add('note')}>Add a note</a></span></td></tr>
        </tbody>
      </table></div>
      <div className="osec">Terms and conditions</div>
      <textarea className="oin" rows={8} value={f.terms} placeholder="Term of the agreement, payment terms, bank details…" onChange={(e) => setF((x) => ({ ...x, terms: e.target.value }))} />
    </Dlg>
  );
};

export const TemplatesMaster = ({ list, setList, products, canWrite, toast }) => {
  const [dlg, setDlg] = useState(null);
  const fail = useFail(toast);
  return (
    <Card t="Quotation Templates" sub="Chosen on a quotation: fills the terms and conditions, validity and default lines." fl act={canWrite && <Btn t="Create" ic="plus" k="p" onClick={() => setDlg({})} />}>
      {list.length ? (
        <div className="tw"><table className="tbl">
          <thead><tr><th>Name</th><th className="r">Validity</th><th>Default lines</th><th>Terms</th>{canWrite && <th style={{ width: 70 }} />}</tr></thead>
          <tbody>{list.map((tp) => (
            <tr key={tp._id} className={canWrite ? 'click' : ''} onClick={() => canWrite && setDlg({ tp })}>
              <td><b>{tp.name}</b></td><td className="r">{tp.validityDays || 0} days</td><td>{(tp.lines || []).length}</td>
              <td><span className="sm muted" style={{ display: 'block', maxWidth: 380, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tp.terms || '—'}</span></td>
              {canWrite && <td onClick={(e) => e.stopPropagation()}><span className="row" style={{ gap: 2 }}><button type="button" className="ib" style={{ width: 26, height: 26 }} title="Edit" aria-label={`Edit ${tp.name}`} onClick={() => setDlg({ tp })}><I n="pencil" /></button><button type="button" className="ib" style={{ width: 26, height: 26 }} title="Remove" aria-label={`Remove ${tp.name}`} onClick={async () => { try { await crmApi.removeTemplate(tp._id); setList((l) => l.filter((x) => x._id !== tp._id)); toast(`${tp.name} removed`); } catch (e) { fail(e); } }}><I n="trash-2" /></button></span></td>}
            </tr>
          ))}</tbody>
        </table></div>
      ) : <div className="empty">No templates yet.</div>}
      {dlg && <TemplateDlg tp={dlg.tp} products={products.filter((p) => p.active !== false)} toast={toast} onClose={() => setDlg(null)} onSave={async (b) => {
        try { const x = dlg.tp ? await crmApi.updateTemplate(dlg.tp._id, b) : await crmApi.createTemplate(b); setList((l) => (dlg.tp ? l.map((y) => (y._id === x._id ? x : y)) : [...l, x])); setDlg(null); toast(`${x.name} saved`); } catch (e) { fail(e); }
      }} />}
    </Card>
  );
};
