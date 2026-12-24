import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { FileText, HelpCircle, Image as ImageIcon, Link2, ListChecks, Plus, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useParams } from 'react-router-dom';
import ReactQuill from 'react-quill-new';
import 'react-quill-new/dist/quill.snow.css';
import {
  createProduct, updateProduct, fetchProductById,
  uploadProductImages, deleteProductImage, setPrimaryImage,
} from '../productSlice';
import { fetchHsnCategories } from '../../hsn/hsnSlice';
import { useEffect, useState, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import Modal from '../../../components/ui/Modal';
import ProductDatasheetField from '../components/ProductDatasheetField';
import ProductSpecsEditor from '../components/ProductSpecsEditor';
import { getProductImageUrl } from '../../../utils/productImage';
import { STOCK_STATUS_META, getStockStatus } from '../../../utils/stockLevels';
import { productListUrl } from './ProductListPage';

const toPreviewUrl = (image) => getProductImageUrl(image);

const DESCRIPTION_MODULES = {
  toolbar: [
    [{ header: [2, 3, false] }],
    ['bold', 'italic', 'underline'],
    [{ list: 'ordered' }, { list: 'bullet' }],
    ['link'],
    ['clean'],
  ],
};

const SEO_LIMITS = { metaTitle: 70, metaDescription: 320, h1: 160, h2: 200 };
const MAX_FAQS = 30;

const FORM_TABS = [
  { key: 'details', label: 'Details', icon: ListChecks },
  { key: 'content', label: 'Description', icon: FileText },
  { key: 'specs',   label: 'Specifications', icon: SlidersHorizontal },
  { key: 'seo',     label: 'SEO & images', icon: Search },
  { key: 'faqs',    label: 'FAQs', icon: HelpCircle },
];

const stripHtml = (html = '') => String(html).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

const decodeDescriptionMarkup = (text = '') => text.replace(
  /&lt;(\/?)(p|ul|ol|li|strong|b|em|i|u|br|h2|h3|a)\b([\s\S]*?)&gt;/gi,
  '<$1$2$3>'
);

// Character counter shown beside SEO inputs.
const CharCount = ({ value = '', max, ideal }) => {
  const n = String(value || '').length;
  const cls = n > max ? 'text-red-600' : ideal && n > ideal ? 'text-amber-600' : 'text-slate-400';
  return <span className={`text-xs tabular-nums ${cls}`}>{n}/{max}</span>;
};

const descriptionForEditor = (description = '') => {
  const decodedDescription = decodeDescriptionMarkup(description);
  if (!decodedDescription || /<\w[\s\S]*>/.test(decodedDescription)) return decodedDescription;
  return decodedDescription
    .split(/\r?\n/)
    .map((line) => `<p>${line ? line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : '<br>'}</p>`)
    .join('');
};

const normalizeDescriptionLists = (html = '') => {
  const decodedHtml = decodeDescriptionMarkup(html);
  const doc = new DOMParser().parseFromString(decodedHtml, 'text/html');
  Array.from(doc.querySelectorAll('ol, ul')).reverse().forEach((list) => {
    const items = Array.from(list.children).filter((child) => child.tagName === 'LI');
    if (!items.some((item) => item.hasAttribute('data-list'))) return;

    const fragment = doc.createDocumentFragment();
    let activeType = '';
    let activeList;
    items.forEach((item) => {
      const type = item.getAttribute('data-list') === 'bullet' ? 'ul' : 'ol';
      if (type !== activeType) {
        activeList = doc.createElement(type);
        fragment.appendChild(activeList);
        activeType = type;
      }

      const normalizedItem = item.cloneNode(true);
      normalizedItem.removeAttribute('data-list');
      normalizedItem.removeAttribute('class');
      normalizedItem.querySelectorAll('.ql-ui').forEach((marker) => marker.remove());
      activeList.appendChild(normalizedItem);
    });
    list.replaceWith(fragment);
  });
  return doc.body.innerHTML;
};

// ─── Image Upload Component ───────────────────────────────────────────────────
const ImageUploader = ({ images, onChange, onDeleteExisting, onSetPrimaryExisting }) => {
  const fileInputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const processFiles = useCallback(
    (files) => {
      const valid = Array.from(files).filter((f) => f.type.startsWith('image/'));
      if (!valid.length) return;
      const readers = valid.map(
        (file) =>
          new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) =>
              resolve({
                id:        `new-${Date.now()}-${Math.random()}`,
                file,
                fileName:  file.name,
                preview:   e.target.result,
                isPrimary: false,
                isNew:     true,
              });
            reader.readAsDataURL(file);
          })
      );
      Promise.all(readers).then((newImgs) => {
        const merged = [...images, ...newImgs];
        if (!merged.some((img) => img.isPrimary)) merged[0].isPrimary = true;
        onChange(merged);
      });
    },
    [images, onChange]
  );

  const handleFiles = (e) => processFiles(e.target.files);
  const handleDrop  = (e) => { e.preventDefault(); setDragging(false); processFiles(e.dataTransfer.files); };

  const handleSetPrimaryNew = (id) => {
    onChange(images.map((img) => ({ ...img, isPrimary: img.isNew && img.id === id })));
  };
  const handleRemoveNew = (id) => {
    const filtered = images.filter((img) => img.id !== id);
    if (filtered.length && !filtered.some((img) => img.isPrimary)) filtered[0].isPrimary = true;
    onChange(filtered);
  };
  const handleDeleteExisting = async (img) => {
    setDeleting(img.fileName);
    await onDeleteExisting(img.fileName);
    setDeleting(null);
  };
  const handleSetPrimaryExisting = async (img) => {
    await onSetPrimaryExisting(img.fileName);
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`border-2 border-dashed rounded-lg p-5 text-center cursor-pointer transition-colors
          ${dragging ? 'border-primary-500 bg-primary-50' : 'border-gray-300 hover:border-primary-400 hover:bg-gray-50'}`}
      >
        <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFiles} />
        <div className="flex flex-col items-center gap-1.5 text-gray-500">
          <svg className="w-7 h-7 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
              d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
          </svg>
          <p className="text-sm">
            <span className="font-medium text-primary-600">Click to upload</span>
            <span className="text-gray-500"> or drag &amp; drop</span>
          </p>
          <p className="text-xs text-gray-400">PNG, JPG, WEBP up to 10MB</p>
        </div>
      </div>

      {images.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {images.map((img) => (
            <div
              key={img.id}
              className={`relative group rounded-lg overflow-hidden border-2 transition-all
                ${img.isPrimary ? 'border-primary-500 ring-2 ring-primary-200' : 'border-gray-200 hover:border-gray-300'}
                ${deleting === img.fileName ? 'opacity-40 pointer-events-none' : ''}`}
            >
              <img src={img.preview} alt={img.fileName} className="w-full h-20 object-cover bg-gray-100" />
              {img.isPrimary && (
                <span className="absolute top-1 left-1 bg-primary-500 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded">
                  Primary
                </span>
              )}
              {deleting === img.fileName && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                </div>
              )}
              <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                {!img.isPrimary && (
                  <button type="button" title="Set as primary"
                    onClick={() => img.isNew ? handleSetPrimaryNew(img.id) : handleSetPrimaryExisting(img)}
                    className="bg-white text-gray-800 rounded p-1.5 hover:bg-primary-50 hover:text-primary-600 transition-colors">
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.562.562 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z" />
                    </svg>
                  </button>
                )}
                <button type="button" title="Remove"
                  onClick={() => img.isNew ? handleRemoveNew(img.id) : handleDeleteExisting(img)}
                  className="bg-white text-gray-800 rounded p-1.5 hover:bg-red-50 hover:text-red-600 transition-colors">
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                  </svg>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {images.length > 0 && (
        <p className="text-xs text-gray-400">
          {images.length} image{images.length > 1 ? 's' : ''} · hover to set primary or remove
        </p>
      )}
    </div>
  );
};

// ─── Interface Option Row (inside a group) ────────────────────────────────────
const InterfaceOptionRow = ({ option, isDefault, onSetDefault, onRemove }) => (
  <div className={`flex items-center gap-3 px-3 py-2 rounded-lg border text-sm
    ${isDefault ? 'border-primary-400 bg-primary-50' : 'border-gray-200 bg-white'}`}
  >
    <button type="button" title="Set as default" onClick={onSetDefault}
      className={`w-4 h-4 rounded-full border-2 flex-shrink-0 transition-colors
        ${isDefault ? 'border-primary-500 bg-primary-500' : 'border-gray-300 hover:border-primary-400'}`}
    />
    <span className="font-medium text-gray-800 flex-1">{option.label}</span>
    {option.additionalPrice > 0
      ? <span className="text-green-700 font-semibold text-xs">+₹{option.additionalPrice.toLocaleString('en-IN')}</span>
      : <span className="text-gray-400 text-xs">No extra cost</span>
    }
    {option.sku && <span className="text-xs text-gray-400">SKU: {option.sku}</span>}
    {isDefault && (
      <span className="text-xs bg-primary-100 text-primary-700 px-1.5 py-0.5 rounded font-semibold">Default</span>
    )}
    <button type="button" onClick={onRemove}
      className="text-gray-400 hover:text-red-500 transition-colors ml-1" title="Remove">
      ✕
    </button>
  </div>
);

// ─── Single Interface Group Editor ────────────────────────────────────────────
const InterfaceGroupEditor = ({ group, onUpdate, onRemoveGroup }) => {
  const [newLabel,           setNewLabel]           = useState('');
  const [newAdditionalPrice, setNewAdditionalPrice] = useState('');
  const [newSku,             setNewSku]             = useState('');
  const [error,              setError]              = useState('');

  const addOption = () => {
    setError('');
    if (!newLabel.trim()) { setError('Option label is required.'); return; }
    const price = parseFloat(newAdditionalPrice);
    if (newAdditionalPrice === '' || isNaN(price) || price < 0) {
      setError('Enter a valid additional price (0 for no extra cost).'); return;
    }
    if (group.options.some(o => o.label.toLowerCase() === newLabel.trim().toLowerCase())) {
      setError('An option with this label already exists in this group.'); return;
    }
    const option = {
      label:           newLabel.trim(),
      additionalPrice: price,
      sku:             newSku.trim() || '',
      isDefault:       group.options.length === 0,
    };
    onUpdate({ ...group, options: [...group.options, option] });
    setNewLabel(''); setNewAdditionalPrice(''); setNewSku('');
  };

  const removeOption = (idx) => {
    const updated = group.options.filter((_, i) => i !== idx);
    if (group.options[idx].isDefault && updated.length > 0) updated[0] = { ...updated[0], isDefault: true };
    onUpdate({ ...group, options: updated });
  };

  const setDefault = (idx) => {
    onUpdate({ ...group, options: group.options.map((o, i) => ({ ...o, isDefault: i === idx })) });
  };

  return (
    <div className="border border-gray-200 rounded-xl p-4 space-y-3 bg-white shadow-sm">
      {/* Group header */}
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <label className="label text-xs mb-1">
            Interface Group Name
            <span className="text-xs font-normal text-gray-400 ml-2">e.g. Magnetic Stripe Reader</span>
          </label>
          <input
            type="text"
            className="input"
            placeholder="e.g. Magnetic Stripe Reader"
            value={group.name}
            onChange={e => onUpdate({ ...group, name: e.target.value })}
          />
        </div>
        <button
          type="button"
          onClick={onRemoveGroup}
          title="Remove this group"
          className="mt-5 p-2 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors flex-shrink-0"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        </button>
      </div>

      {/* Add option row */}
      <div className="bg-gray-50 rounded-lg p-3 space-y-2">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Add Option</p>
        <div className="grid grid-cols-3 gap-2">
          <input
            type="text"
            className="input col-span-1"
            placeholder="Label *  e.g. With MSR"
            value={newLabel}
            onChange={e => { setNewLabel(e.target.value); setError(''); }}
          />
          <input
            type="number"
            className="input col-span-1"
            placeholder="Additional Price * (0 = free)"
            min="0"
            step="0.01"
            value={newAdditionalPrice}
            onChange={e => { setNewAdditionalPrice(e.target.value); setError(''); }}
          />
          <input
            type="text"
            className="input col-span-1"
            placeholder="SKU suffix (optional)"
            value={newSku}
            onChange={e => setNewSku(e.target.value)}
          />
        </div>
        {error && <p className="text-red-500 text-xs">{error}</p>}
        <button type="button" onClick={addOption} className="btn-primary inline-flex items-center justify-center gap-2 text-sm text-sm py-1.5 px-4">
          + Add Option
        </button>
      </div>

      {/* Options list */}
      {group.options.length > 0 && (
        <div className="space-y-1.5">
          {group.options.map((opt, idx) => (
            <InterfaceOptionRow
              key={idx}
              option={opt}
              isDefault={opt.isDefault}
              onSetDefault={() => setDefault(idx)}
              onRemove={() => removeOption(idx)}
            />
          ))}
          <p className="text-xs text-gray-400">
            · "Additional Price" adds on top of the product base price. Use 0 for the standard option.
            <br />· The default option is pre-selected in the dealer app.
          </p>
        </div>
      )}
    </div>
  );
};

// ─── Multi-Interface Groups Manager ──────────────────────────────────────────
const InterfaceGroupsManager = ({ interfaceGroups, onInterfaceGroupsChange }) => {
  const addGroup = () => {
    onInterfaceGroupsChange([...interfaceGroups, { name: '', options: [] }]);
  };

  const updateGroup = (idx, updated) => {
    onInterfaceGroupsChange(interfaceGroups.map((g, i) => (i === idx ? updated : g)));
  };

  const removeGroup = (idx) => {
    onInterfaceGroupsChange(interfaceGroups.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-4">
      {interfaceGroups.length === 0 && (
        <div className="text-center py-6 bg-gray-50 rounded-xl border-2 border-dashed border-gray-200">
          <p className="text-sm text-gray-500 mb-1">No interface groups added yet.</p>
          <p className="text-xs text-gray-400">
            Add groups like "Magnetic Stripe Reader" or "Second Display", each with their own options.
          </p>
        </div>
      )}

      {interfaceGroups.map((group, idx) => (
        <InterfaceGroupEditor
          key={idx}
          group={group}
          onUpdate={(updated) => updateGroup(idx, updated)}
          onRemoveGroup={() => removeGroup(idx)}
        />
      ))}

      <button
        type="button"
        onClick={addGroup}
        className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border-2 border-dashed
          border-primary-300 text-primary-600 text-sm font-semibold hover:bg-primary-50 transition-colors"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
        </svg>
        Add Interface Group
      </button>

      {interfaceGroups.length > 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-blue-700 space-y-1">
          <p className="font-semibold">How pricing works with multiple interfaces:</p>
          <p>Final price = Base Price + additional price from each selected option</p>
          <p className="text-blue-500">
            Example: Base ₹40,000 + MSR ₹500 + 11.6" Screen ₹1,200 = <strong>₹41,700</strong>
          </p>
        </div>
      )}
    </div>
  );
};

// A labelled form field. Defined here, not inside the form: a component created on every
// render is a new component each time, so React rebuilds the input and it loses focus.
const F = ({ register, errors, label, name, type = 'text', required = false, options, step }) => (
  <div>
    <label className="label">{label}{required && <span className="text-red-500">*</span>}</label>
    {options ? (
      <select className="input" {...register(name, { required: required && 'Required' })}>
        {options.map((o) => <option key={o.value || o} value={o.value || o}>{o.label || o}</option>)}
      </select>
    ) : (
      <input
        type={type}
        step={step}
        inputMode={type === 'number' ? 'decimal' : undefined}
        className="input"
        {...register(name, {
          required: required && 'Required',
          ...(type === 'number' ? { setValueAs: (v) => (v === '' || v == null ? '' : parseFloat(v)) } : {}),
        })}
      />
    )}
    {errors[name] && <p className="text-red-500 text-xs mt-1">{errors[name]?.message}</p>}
  </div>
);

// ─── Main Form ────────────────────────────────────────────────────────────────
const ProductFormPage = () => {
  const { id } = useParams();
  const dispatch  = useDispatch();
  const navigate  = useNavigate();
  const { selected, loading } = useSelector((s) => s.product);
  const hsnCategories = useSelector((s) => s.hsn.list);
const TAX_OPTIONS = [0, 5, 12, 18, 28];

  const [productImages,   setProductImages]   = useState([]);
  const [interfaceGroups, setInterfaceGroups] = useState([]);
  const [hsnValue,        setHsnValue]        = useState('');
  const [tab,             setTab]             = useState('details');
  const [altTexts,        setAltTexts]        = useState({});
  const [altDirty,        setAltDirty]        = useState(false);
  const descriptionEditorRef = useRef(null);
  const aboutProductEditorRef = useRef(null);

  const { register, handleSubmit, reset, watch, setValue, getValues, control, formState: { errors, isDirty } } = useForm({
    defaultValues: {
      isActive: true, isFeatured: false, description: '', aboutProduct: '',
      seo: { metaTitle: '', metaDescription: '', h1: '', h2: '' }, faqs: [], technicalSpecs: [],
    },
  });
  const { fields: faqFields, append: appendFaq, remove: removeFaq, move: moveFaq } = useFieldArray({ control, name: 'faqs' });
  const specArray = useFieldArray({ control, name: 'technicalSpecs' });
  const categoryValue = watch('category');
  const seoValues = watch('seo') || {};
  const nameValue = watch('name');
  const descriptionValue = watch('description');
  const isActiveValue = watch('isActive');
  const isFeaturedValue = watch('isFeatured');
  const { ref: catRef, onChange: catRhfChange, ...catRest } = register('category', { required: 'Required' });

  const isEdit = !!id;

  const handleRichTextPaste = (event, editorRef) => {
    const clipboardText = event.clipboardData?.getData('text/plain') || '';
    const pastedMarkup = decodeDescriptionMarkup(clipboardText);
    if (!/<\/?(?:p|ul|ol|li|strong|b|em|i|u|br|h2|h3|a)\b/i.test(pastedMarkup)) return;

    const editor = editorRef.current?.getEditor();
    if (!editor) return;

    event.preventDefault();
    event.stopPropagation();
    const selection = editor.getSelection(true);
    const index = selection?.index ?? editor.getLength() - 1;
    if (selection?.length) editor.deleteText(index, selection.length, 'user');
    editor.clipboard.dangerouslyPasteHTML(index, pastedMarkup, 'user');
  };

  useEffect(() => {
    dispatch(fetchHsnCategories());
    if (isEdit) dispatch(fetchProductById(id));
  }, [dispatch, id, isEdit]);

  useEffect(() => {
    if (isEdit && selected) {
      const cat = hsnCategories.find(c => c.name === selected.category);
      setHsnValue(selected.hsnCode || cat?.hsnCode || '');
      reset({
        ...selected,
        description: descriptionForEditor(selected.description),
        aboutProduct: descriptionForEditor(selected.aboutProduct),
        isFeatured: selected.isFeatured === true,
        stockDate:      selected.openingStockDate
                          ? new Date(selected.openingStockDate).toISOString().split('T')[0]
                          : '',
        stockQty:       selected.openingStockQty        || 0,
        specWeight:     selected.specifications?.weight     || '',
        specDimensions: selected.specifications?.dimensions || '',
        specColor:      selected.specifications?.color      || '',
        seo: {
          metaTitle:       selected.seo?.metaTitle       || '',
          metaDescription: selected.seo?.metaDescription || '',
          h1:              selected.seo?.h1              || '',
          h2:              selected.seo?.h2              || '',
        },
        faqs: (selected.faqs || []).map((f) => ({ question: f.question || '', answer: f.answer || '' })),
        technicalSpecs: (selected.technicalSpecs || []).map((s) => ({ key: s.key || '', value: s.value || '', unit: s.unit || '' })),
      });
      setAltTexts(Object.fromEntries((selected.images || []).map((img) => [img.fileName, img.altText || ''])));
      setAltDirty(false);

      setProductImages(
        (selected.images || []).map((img, i) => ({
          id:        `existing-${i}-${img.fileName}`,
          fileName:  img.fileName,
          filePath:  img.filePath,
          preview:   toPreviewUrl(img),
          isPrimary: img.isPrimary,
          isNew:     false,
        }))
      );

      setInterfaceGroups(selected.interfaceGroups || []);
    }
  }, [selected, isEdit, reset]);

  // If categories loaded after the product, fill HSN from category master
  useEffect(() => {
    if (isEdit && selected && hsnCategories.length > 0 && !hsnValue) {
      const cat = hsnCategories.find(c => c.name === selected.category);
      if (cat?.hsnCode) setHsnValue(cat.hsnCode);
    }
  }, [hsnCategories]);

  // ── API handlers for existing images ──────────────────────────────────────
  const handleDeleteExisting = async (fileName) => {
    const res = await dispatch(deleteProductImage({ id, fileName }));
    if (!res.error) {
      setProductImages(
        (res.payload?.images || []).map((img, i) => ({
          id:        `existing-${i}-${img.fileName}`,
          fileName:  img.fileName,
          filePath:  img.filePath,
          preview:   toPreviewUrl(img),
          isPrimary: img.isPrimary,
          isNew:     false,
        }))
      );
      toast.success('Image deleted');
    }
  };

  const handleSetPrimaryExisting = async (fileName) => {
    const res = await dispatch(setPrimaryImage({ id, fileName }));
    if (!res.error) {
      setProductImages((prev) =>
        prev.map((img) => ({ ...img, isPrimary: img.fileName === fileName }))
      );
      toast.success('Primary image updated');
    }
  };

  // ── Form submit ───────────────────────────────────────────────────────────
  const onSubmit = async (data) => {
    const newFiles = productImages.filter((img) => img.isNew);
    if (isEdit && !isDirty && !altDirty && newFiles.length === 0) {
      toast('No changes to save.', { icon: 'ℹ️' });
      return;
    }

    const { stockDate, stockQty, specWeight, specDimensions, specColor, isActive, ...productData } = data;
    productData.isActive = isActiveValue;
    productData.isFeatured = isFeaturedValue;
    productData.description = normalizeDescriptionLists(productData.description);
    productData.aboutProduct = normalizeDescriptionLists(productData.aboutProduct);

    // Optional discount limits: blank = use Settings default (sent as null)
    ['minDiscount', 'maxDiscount'].forEach((k) => {
      const v = productData[k];
      productData[k] = v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v);
    });
    if (productData.minDiscount != null && productData.maxDiscount != null
        && productData.minDiscount > productData.maxDiscount) {
      toast.error('Min discount cannot be more than max discount.');
      return;
    }
    if ([productData.minDiscount, productData.maxDiscount].some((v) => v != null && (v < 0 || v > 100))) {
      toast.error('Discount must be between 0 and 100%.');
      return;
    }

    if (!isEdit) {
      productData.openingStockDate = stockDate || undefined;
      productData.openingStockQty  = Number(stockQty) || 0;
    }
    productData.specifications = {
      weight:     specWeight     || '',
      dimensions: specDimensions || '',
      color:      specColor      || '',
    };

    productData.interfaceGroups = interfaceGroups;
    productData.faqs = (productData.faqs || [])
      .map((f) => ({ question: (f.question || '').trim(), answer: (f.answer || '').trim() }))
      .filter((f) => f.question || f.answer);
    productData.technicalSpecs = (productData.technicalSpecs || [])
      .map((s) => ({ key: (s.key || '').trim(), value: (s.value || '').trim(), unit: (s.unit || '').trim() }))
      .filter((s) => s.key || s.value);
    delete productData.images;
    if (isEdit) productData.imageAltTexts = altTexts;

    const action = isEdit ? updateProduct({ id, ...productData }) : createProduct(productData);
    const res    = await dispatch(action);
    if (res.error) return;

    const productId = isEdit ? id : res.payload._id;

    if (newFiles.length > 0) {
      const uploadRes = await dispatch(uploadProductImages({
        id:    productId,
        files: newFiles.map((img) => img.file),
      }));
      if (uploadRes.error) return;
    }

    navigate(productListUrl());
  };

  // Jump to the tab holding the first invalid field.
  const onInvalid = (formErrors) => {
    if (formErrors.technicalSpecs) setTab('specs');
    else if (formErrors.seo) setTab('seo');
    else if (formErrors.faqs) setTab('faqs');
    else setTab('details');
    toast.error('Please fix the highlighted fields');
  };

  const savedImages = productImages.filter((img) => !img.isNew);
  const unsavedImages = productImages.filter((img) => img.isNew);
  const tabBadge = {
    seo: ['metaTitle', 'metaDescription', 'h1', 'h2'].filter((k) => seoValues[k]).length,
    faqs: faqFields.length,
    specs: specArray.fields.length,
  };
  const previewTitle = seoValues.metaTitle || (nameValue ? `${nameValue} | Buvvas` : 'Product title | Buvvas');
  const previewDescription = seoValues.metaDescription || stripHtml(descriptionValue).slice(0, 160) || 'Meta description shown in search results.';


  return (
    <Modal isOpen={true} onClose={() => navigate(productListUrl())} title={isEdit ? 'Edit Product' : 'Add New Product'} size="xl">
      <form onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-5">
        {/* ── Tabs ── */}
        <div className="-mt-1 flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-1" role="tablist">
          {FORM_TABS.map(({ key, label, icon: Icon }) => {
            const active = tab === key;
            const badge = tabBadge[key];
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(key)}
                className={`flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors ${
                  active ? 'bg-white font-semibold text-primary-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon size={15} />
                {label}
                {badge > 0 && (
                  <span className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${active ? 'bg-primary-100 text-primary-700' : 'bg-slate-200 text-slate-600'}`}>{badge}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* ══ Details ══ */}
        <div className={tab === 'details' ? 'space-y-5' : 'hidden'}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

          {/* ── Left ── */}
          <div className="flex flex-col gap-4">
            <F register={register} errors={errors} label="Product Name" name="name" required />
            <div>
              <label className="label">Category<span className="text-red-500">*</span></label>
              <select
                className="input"
                ref={catRef}
                {...catRest}
                onChange={(e) => {
                  catRhfChange(e);
                  const cat = hsnCategories.find(c => c.name === e.target.value);
                  const hsn = cat?.hsnCode || '';
                  setHsnValue(hsn);
                  setValue('hsnCode', hsn, { shouldDirty: true });
                }}
              >
                <option value="">Select category</option>
                {hsnCategories.map(c => (
                  <option key={c._id} value={c.name}>{c.name}</option>
                ))}
              </select>
              {errors.category && <p className="text-red-500 text-xs mt-1">{errors.category.message}</p>}
            </div>
            <F register={register} errors={errors} label="MRP"          name="mrp"       type="number" step="0.01" />
            <div>
              <label className="label">Tax Rate</label>
              <select
                className="input"
                {...register('taxRate', { setValueAs: (v) => (v === '' ? '' : parseFloat(v)) })}
              >
                <option value="">Select Tax Rate</option>
                {TAX_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option === 0 ? 'Nil (0%)' : `${option}%`}
                  </option>
                ))}
              </select>
            </div>
           
            {/* <F label="Tax"          name="taxRate"   type="number" /> */}
            <F register={register} errors={errors} label="Base Price"   name="basePrice" type="number" step="0.01" required />
            <div>
              <div className="grid grid-cols-2 gap-3">
                <F register={register} errors={errors} label="Min Discount (%)" name="minDiscount" type="number" step="0.01" />
                <F register={register} errors={errors} label="Max Discount (%)" name="maxDiscount" type="number" step="0.01" />
              </div>
              <p className="text-xs text-gray-400 mt-1">Allowed discount on Quotes for this product. The dealer's limit also applies; the stricter one wins. Leave blank for no product limit.</p>
            </div>
            <div>
              <F register={register} errors={errors} label="Buvvas Price" name="buvvasPrice" type="number" step="0.01" />
              <p className="text-xs text-gray-400 mt-1">Customer-facing price shown on the Buvvas Ecommerce site. Leave blank to fall back to Base Price.</p>
            </div>
            <div className="flex-1 flex flex-col">
              <label className="label mb-1">
                Product Images
                <span className="text-xs font-normal text-gray-400 ml-2">(multiple · ⭐ = primary)</span>
              </label>
              <div className="flex-1">
                <ImageUploader
                  images={productImages}
                  onChange={setProductImages}
                  onDeleteExisting={handleDeleteExisting}
                  onSetPrimaryExisting={handleSetPrimaryExisting}
                />
              </div>
            </div>
            <ProductDatasheetField productId={isEdit ? id : null} initial={isEdit ? selected?.datasheet : null} />
          </div>

          {/* ── Right ── */}
          <div className="flex flex-col gap-4">
            <F register={register} errors={errors} label="SKU Code" name="sku" />
            <div>
              <label className="label">HSN Code</label>
              <input
                type="text"
                className="input"
                value={hsnValue}
                onChange={(e) => {
                  setHsnValue(e.target.value);
                  setValue('hsnCode', e.target.value, { shouldDirty: true });
                }}
              />
            </div>
            <F register={register} errors={errors} label="MOQ"      name="moq" type="number" />
            {/* Opening Stock fields hidden — openingStockQty defaults to 0 on creation */}
            {/* <div>
              <label className="label">
                Opening Stock
                {isEdit && <span className="ml-2 text-xs text-gray-400">(read-only)</span>}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input type="date" className="input" {...register('stockDate')} />
                <input type="number" placeholder="Quantity" className="input" {...register('stockQty', { valueAsNumber: true })} />
              </div>
            </div> */}

            {isEdit && (() => {
              const cur  = Math.max(0, selected?.currentStockQty ?? 0);
              const open = selected?.openingStockQty ?? 0;
              // App-wide rule: 0 = out of stock, 1–15 = low stock, more = in stock.
              const status = {
                'out-of-stock': { label: STOCK_STATUS_META['out-of-stock'].label, cls: 'bg-red-100 text-red-700 border-red-200' },
                'low-stock': { label: STOCK_STATUS_META['low-stock'].label, cls: 'bg-amber-100 text-amber-700 border-amber-200' },
                'in-stock': { label: STOCK_STATUS_META['in-stock'].label, cls: 'bg-green-100 text-green-700 border-green-200' },
              }[getStockStatus(cur)];
              return (
                <div>
                  <label className="label">Current Stock Quantity</label>
                  <div className="flex items-center gap-3 px-3 py-2 rounded-lg border border-gray-200 bg-blue-50">
                    <span className="text-2xl font-bold text-blue-700">{cur}</span>
                    <span className="text-sm text-gray-500">units on hand</span>
                    <span className={`ml-auto text-xs font-semibold px-2.5 py-1 rounded-full border ${status.cls}`}>
                      {status.label}
                    </span>
                  </div>
                </div>
              );
            })()}

            <div>
              <p className="label">Specification</p>
              <div className="space-y-2">
                <div className="relative">
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    placeholder="Weight (kg) e.g. 0.5"
                    className="input pr-10"
                    {...register('specWeight', { valueAsNumber: true })}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 pointer-events-none">kg</span>
                </div>
                <input
                  type="text"
                  placeholder="Dimensions e.g. 30×20×10 cm"
                  className="input"
                  {...register('specDimensions')}
                />
                <select className="input" {...register('specColor')}>
                  <option value="">Color/Variant</option>
                  <option value="red">Red</option>
                  <option value="blue">Blue</option>
                  <option value="green">Green</option>
                  <option value="black">Black</option>
                  <option value="white">White</option>
                  <option value="yellow">Yellow</option>
                </select>
              </div>
            </div>
            {/* ── Status toggle ── */}
            <div className="flex items-center justify-between px-3 py-2.5 rounded-lg border border-gray-200 bg-gray-50">
              <div>
                <p className="text-sm font-medium text-gray-700">Product Status</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {isActiveValue ? 'Visible to dealers' : 'Hidden from dealers'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setValue('isActive', !isActiveValue, { shouldDirty: true })}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${isActiveValue ? 'bg-green-500' : 'bg-gray-300'}`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${isActiveValue ? 'translate-x-6' : 'translate-x-1'}`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between px-3 py-2.5 rounded-lg border border-gray-200 bg-gray-50">
              <div>
                <p className="text-sm font-medium text-gray-700">Featured Deals</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {isFeaturedValue ? 'Shown in featured deals' : 'Hidden from featured deals'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(isFeaturedValue)}
                aria-label="Show product in featured deals"
                onClick={() => setValue('isFeatured', !isFeaturedValue, { shouldDirty: true })}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${isFeaturedValue ? 'bg-green-500' : 'bg-gray-300'}`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${isFeaturedValue ? 'translate-x-6' : 'translate-x-1'}`}
                />
              </button>
            </div>

            <div className="flex-1 flex flex-col gap-3">
              <div>
                <label className="label">Warranty Period</label>
                <input className="input" placeholder="e.g. 1 Year, 6 Months, 2 Years" {...register('warrantyPeriod')} />
              </div>
            </div>
          </div>

        </div>

        {/* ── Interface Groups Section (full width) ── */}
        <div className="border-t border-gray-100 pt-5">
          <div className="flex items-center gap-2 mb-4">
            <h3 className="text-sm font-semibold text-gray-700">Product Interfaces</h3>
            <span className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
              Optional — add multiple selectable interface groups (e.g. MSR, Second Display)
            </span>
          </div>
          <InterfaceGroupsManager
            interfaceGroups={interfaceGroups}
            onInterfaceGroupsChange={setInterfaceGroups}
          />
        </div>
        </div>

        {/* ══ Description ══ */}
        <div className={tab === 'content' ? 'space-y-2' : 'hidden'}>
              <div className="flex-1 flex flex-col">
                <label className="label">Description</label>
                <p className="text-xs text-gray-400 mb-2">Use H2/H3 for sub-headings, bold, lists and the link tool for internal links (e.g. <code className="rounded bg-slate-100 px-1">/products/receipt-printers</code>).</p>
                <div onPasteCapture={(event) => handleRichTextPaste(event, descriptionEditorRef)}>
                  <Controller
                    name="description"
                    control={control}
                    render={({ field }) => (
                      <ReactQuill
                        ref={descriptionEditorRef}
                        theme="snow"
                        value={field.value || ''}
                        onChange={field.onChange}
                        modules={DESCRIPTION_MODULES}
                        placeholder="Enter product description..."
                        className="bg-white [&_.ql-container]:min-h-[200px] [&_.ql-container]:text-sm"
                      />
                    )}
                  />
                </div>
                <div className="mt-4">
                  <label className="label">About this product</label>
                  <p className="text-xs text-gray-400 mb-2">Shown in the website’s Product overview section, separate from the description above.</p>
                  <div onPasteCapture={(event) => handleRichTextPaste(event, aboutProductEditorRef)}>
                    <Controller
                      name="aboutProduct"
                      control={control}
                      render={({ field }) => (
                        <ReactQuill
                          ref={aboutProductEditorRef}
                          theme="snow"
                          value={field.value || ''}
                          onChange={field.onChange}
                          modules={DESCRIPTION_MODULES}
                          placeholder="Enter the product overview..."
                          className="bg-white [&_.ql-container]:min-h-[200px] [&_.ql-container]:text-sm"
                        />
                      )}
                    />
                  </div>
                </div>
              </div>
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-primary-100 bg-primary-50/60 px-3 py-2.5 text-xs text-slate-600">
            <Link2 size={14} className="mt-0.5 flex-shrink-0 text-primary-600" />
            <span>Internal links: select text, click the link icon and enter a site path such as <code className="rounded bg-white px-1">/products/…</code> or <code className="rounded bg-white px-1">/category/…</code>. External links open in a new tab automatically.</span>
          </div>
        </div>

        {/* ══ SEO & images ══ */}
        <div className={tab === 'seo' ? 'space-y-5' : 'hidden'}>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Search preview</p>
            <p className="truncate text-sm text-emerald-700">buvvas.com › products › {(nameValue || 'product').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}</p>
            <p className="truncate text-lg leading-snug text-[#1a0dab]">{previewTitle}</p>
            <p className="line-clamp-2 text-sm text-slate-600">{previewDescription}</p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <div className="flex items-center justify-between">
                <label className="label">Meta title</label>
                <CharCount value={seoValues.metaTitle} max={SEO_LIMITS.metaTitle} ideal={60} />
              </div>
              <input
                className="input"
                placeholder={nameValue ? `${nameValue} | Buvvas` : 'e.g. 80mm Thermal Receipt Printer | Buvvas'}
                {...register('seo.metaTitle', { maxLength: { value: SEO_LIMITS.metaTitle, message: `Keep it within ${SEO_LIMITS.metaTitle} characters` } })}
              />
              {errors.seo?.metaTitle ? <p className="mt-1 text-xs text-red-500">{errors.seo.metaTitle.message}</p>
                : <p className="mt-1 text-xs text-slate-400">Shown in the browser tab and search results. 50–60 characters works best. Blank uses the product name.</p>}
            </div>
            <div className="md:col-span-2">
              <div className="flex items-center justify-between">
                <label className="label">Meta description</label>
                <CharCount value={seoValues.metaDescription} max={SEO_LIMITS.metaDescription} ideal={160} />
              </div>
              <textarea
                rows={3}
                className="input resize-y"
                placeholder="A one or two sentence summary that makes people click."
                {...register('seo.metaDescription', { maxLength: { value: SEO_LIMITS.metaDescription, message: `Keep it within ${SEO_LIMITS.metaDescription} characters` } })}
              />
              {errors.seo?.metaDescription ? <p className="mt-1 text-xs text-red-500">{errors.seo.metaDescription.message}</p>
                : <p className="mt-1 text-xs text-slate-400">120–160 characters is ideal. Blank uses the start of the description.</p>}
            </div>
            <div>
              <div className="flex items-center justify-between">
                <label className="label">H1 heading</label>
                <CharCount value={seoValues.h1} max={SEO_LIMITS.h1} />
              </div>
              <input
                className="input"
                placeholder={nameValue || 'Main heading on the product page'}
                {...register('seo.h1', { maxLength: { value: SEO_LIMITS.h1, message: `Keep it within ${SEO_LIMITS.h1} characters` } })}
              />
              {errors.seo?.h1 ? <p className="mt-1 text-xs text-red-500">{errors.seo.h1.message}</p>
                : <p className="mt-1 text-xs text-slate-400">The page's main heading. Blank uses the product name.</p>}
            </div>
            <div>
              <div className="flex items-center justify-between">
                <label className="label">H2 sub-heading</label>
                <CharCount value={seoValues.h2} max={SEO_LIMITS.h2} />
              </div>
              <input
                className="input"
                placeholder="e.g. Fast, reliable billing for retail counters"
                {...register('seo.h2', { maxLength: { value: SEO_LIMITS.h2, message: `Keep it within ${SEO_LIMITS.h2} characters` } })}
              />
              {errors.seo?.h2 ? <p className="mt-1 text-xs text-red-500">{errors.seo.h2.message}</p>
                : <p className="mt-1 text-xs text-slate-400">Shown under the H1. Add more H2/H3 inside the description.</p>}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-5">
            <div className="mb-3 flex items-center gap-2">
              <ImageIcon size={16} className="text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-800">Image ALT text</h3>
              <span className="text-xs text-slate-400">Describe each image for search engines and screen readers.</span>
            </div>
            {savedImages.length === 0 && unsavedImages.length === 0 && (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-400">
                No images yet. Upload them in the Details tab.
              </p>
            )}
            <div className="space-y-2">
              {savedImages.map((img) => (
                <div key={img.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-2">
                  <img src={img.preview} alt={altTexts[img.fileName] || img.fileName} className="h-14 w-14 flex-shrink-0 rounded-lg bg-slate-100 object-cover" />
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex items-center gap-2">
                      <span className="truncate text-xs text-slate-500">{img.fileName}</span>
                      {img.isPrimary && <span className="badge-blue">Primary</span>}
                    </div>
                    <input
                      className="input py-1.5"
                      maxLength={250}
                      placeholder={nameValue ? `e.g. ${nameValue} front view` : 'Describe this image'}
                      value={altTexts[img.fileName] || ''}
                      onChange={(e) => { setAltTexts((prev) => ({ ...prev, [img.fileName]: e.target.value })); setAltDirty(true); }}
                    />
                  </div>
                </div>
              ))}
              {unsavedImages.length > 0 && (
                <p className="text-xs text-slate-400">
                  {unsavedImages.length} new image{unsavedImages.length > 1 ? 's' : ''} will get ALT text fields after you save the product.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* ══ Technical specifications ══ */}
        <div className={tab === 'specs' ? '' : 'hidden'}>
          <ProductSpecsEditor
            {...specArray}
            register={register}
            getValues={getValues}
            errors={errors}
            category={categoryValue}
            productId={id}
          />
        </div>

        {/* ══ FAQs ══ */}
        <div className={tab === 'faqs' ? 'space-y-4' : 'hidden'}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">Frequently asked questions</h3>
              <p className="text-xs text-slate-400">Shown on the product page and published as FAQ rich results.</p>
            </div>
            <button
              type="button"
              disabled={faqFields.length >= MAX_FAQS}
              onClick={() => appendFaq({ question: '', answer: '' })}
              className="btn-secondary inline-flex items-center justify-center gap-2 text-sm"
            >
              <Plus size={15} /> Add FAQ
            </button>
          </div>

          {faqFields.length === 0 ? (
            <button
              type="button"
              onClick={() => appendFaq({ question: '', answer: '' })}
              className="flex w-full flex-col items-center gap-1 rounded-xl border border-dashed border-slate-300 px-4 py-8 text-sm text-slate-500 hover:border-primary-300 hover:bg-primary-50/40"
            >
              <HelpCircle size={22} className="text-slate-400" />
              No FAQs yet. Click to add the first question.
            </button>
          ) : (
            <div className="space-y-3">
              {faqFields.map((field, index) => {
                const err = errors.faqs?.[index];
                return (
                  <div key={field.id} className="rounded-xl border border-slate-200 bg-white p-3">
                    <div className="mb-2 flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary-50 text-xs font-semibold text-primary-700">{index + 1}</span>
                      <span className="flex-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Question</span>
                      <button type="button" disabled={index === 0} onClick={() => moveFaq(index, index - 1)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30" title="Move up">↑</button>
                      <button type="button" disabled={index === faqFields.length - 1} onClick={() => moveFaq(index, index + 1)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30" title="Move down">↓</button>
                      <button type="button" onClick={() => removeFaq(index)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Remove FAQ">
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <input
                      className="input"
                      placeholder="e.g. Does this printer support 58mm paper?"
                      {...register(`faqs.${index}.question`, {
                        maxLength: { value: 300, message: 'Keep the question within 300 characters' },
                        validate: (v, all) => (!!v?.trim() || !all.faqs?.[index]?.answer?.trim()) || 'Add the question for this answer',
                      })}
                    />
                    {err?.question && <p className="mt-1 text-xs text-red-500">{err.question.message}</p>}
                    <textarea
                      rows={3}
                      className="input mt-2 resize-y"
                      placeholder="Answer"
                      {...register(`faqs.${index}.answer`, {
                        maxLength: { value: 3000, message: 'Keep the answer within 3000 characters' },
                        validate: (v, all) => (!!v?.trim() || !all.faqs?.[index]?.question?.trim()) || 'Add an answer for this question',
                      })}
                    />
                    {err?.answer && <p className="mt-1 text-xs text-red-500">{err.answer.message}</p>}
                  </div>
                );
              })}
            </div>
          )}
        </div>


        {/* ── Actions ── */}
        <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
          <button type="button" onClick={() => navigate(productListUrl())} className="btn-secondary inline-flex items-center justify-center gap-2 text-sm">Cancel</button>
          <button type="submit" disabled={loading} className="btn-primary inline-flex items-center justify-center gap-2 text-sm">
            {loading ? 'Saving...' : isEdit ? 'Update Product' : 'Add Product'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default ProductFormPage;