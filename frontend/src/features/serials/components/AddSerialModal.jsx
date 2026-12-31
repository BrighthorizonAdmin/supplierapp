import { useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../../services/api';
import Modal from '../../../components/ui/Modal';
import ProductPicker from './ProductPicker';

/** Registers a serial that isn't in the system: on an invoice, or in stock without one. */
export default function AddSerialModal({ serial, onClose, onAdded }) {
  const [serialNumber, setSerialNumber] = useState(serial);
  const [product, setProduct] = useState(null);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      const { data } = await api.post('/dispatched-units/add', { serialNumber, productId: product._id, invoiceNumber });
      toast.success(data.message);
      onAdded(data.data.serialNumber);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not add the serial number');
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={() => !saving && onClose()} title="Add serial number">
      <form onSubmit={submit} className="space-y-4">
        <label className="block">
          <span className="label">Serial number *</span>
          <input className="input w-full font-mono uppercase" value={serialNumber} disabled={saving} onChange={(e) => setSerialNumber(e.target.value)} />
        </label>
        <ProductPicker product={product} onChange={setProduct} disabled={saving} />
        <label className="block">
          <span className="label">Invoice number</span>
          <input className="input w-full" value={invoiceNumber} disabled={saving} onChange={(e) => setInvoiceNumber(e.target.value)} />
          <span className="mt-1 block text-xs text-slate-500">Leave empty to add the serial number to stock.</span>
        </label>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="submit" disabled={saving || !product || !serialNumber.trim()} className="btn-primary disabled:opacity-50">{saving ? 'Adding…' : 'Add'}</button>
          <button type="button" onClick={onClose} disabled={saving} className="btn-secondary">Cancel</button>
        </div>
      </form>
    </Modal>
  );
}
