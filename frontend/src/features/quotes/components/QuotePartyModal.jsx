import { useState } from 'react';
import api from '../../../services/api';
import Modal from '../../../components/ui/Modal';

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const Field = ({ id, label, hint, error, required, ...input }) => (
  <div>
    <label className="label" htmlFor={id}>
      {label}{required && <span className="text-red-500"> *</span>}
      {hint && <span className="ml-1 text-xs font-normal text-gray-400">({hint})</span>}
    </label>
    <input id={id} className="input" aria-invalid={Boolean(error)} {...input} />
    {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
  </div>
);

/**
 * "Create Party" popup on the quotation: the customer details of the dealer app's New Quote.
 * Saves the party to the shared party list (also used by Sales Invoice → Add Party) and
 * hands it to onAdded so the quote can use it.
 */
const QuotePartyModal = ({ initialName = '', onClose, onAdded }) => {
  const [form, setForm] = useState({ gstNumber: '', customerName: initialName, companyName: '', phone: '', address: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const CLEAN = {
    gstNumber: (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15),
    phone: (v) => { const d = v.replace(/\D/g, ''); return d.length > 10 ? d.replace(/^(91|0)/, '').slice(0, 10) : d; },
  };
  const bind = (key) => ({
    id: `quote-party-${key}`,
    value: form[key],
    error: errors[key],
    onChange: (e) => {
      const value = CLEAN[key] ? CLEAN[key](e.target.value) : e.target.value;
      setForm((f) => ({ ...f, [key]: value }));
      setErrors((er) => ({ ...er, [key]: '', form: '' }));
    },
  });

  const submit = async (e) => {
    e.preventDefault();
    const found = {};
    if (!form.customerName.trim()) found.customerName = 'Enter the customer name';
    if (form.gstNumber && !GSTIN_RE.test(form.gstNumber)) found.gstNumber = 'Enter a valid 15-character GSTIN';
    if (form.phone && !/^[6-9]\d{9}$/.test(form.phone)) found.phone = 'Enter a valid 10-digit mobile number';
    setErrors(found);
    if (Object.keys(found).length) return;

    // The party is the company when there is one, with the customer as its contact person
    const customer = form.customerName.trim();
    const company = form.companyName.trim();
    setSaving(true);
    try {
      const { data } = await api.post('/invoices/customers', {
        name: company || customer,
        ownerName: company ? customer : '',
        phone: form.phone,
        gstNumber: form.gstNumber,
        address: { street: form.address.trim() },
      });
      onAdded(data.data);
    } catch (err) {
      setErrors({ form: err.response?.data?.message || 'The party could not be saved. Please try again.' });
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Create Party">
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field {...bind('gstNumber')} label="GST Number" hint="optional" placeholder="15-digit GSTIN" />
        <Field {...bind('customerName')} label="Customer Name" required autoFocus maxLength={100} placeholder="Full name" />
        <Field {...bind('companyName')} label="Company Name" hint="optional" maxLength={200} placeholder="Business / company name" />
        <Field {...bind('phone')} label="Phone Number" inputMode="tel" placeholder="10-digit mobile" />
        <Field {...bind('address')} label="Address" hint="optional" maxLength={300} placeholder="Address" />
        {errors.form && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600" role="alert">{errors.form}</p>}
        <div className="flex justify-end gap-3 pt-1">
          <button type="button" onClick={onClose} className="btn-secondary text-sm">Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary text-sm">{saving ? 'Saving…' : 'Save Party'}</button>
        </div>
      </form>
    </Modal>
  );
};

export default QuotePartyModal;
