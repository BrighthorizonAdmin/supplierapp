import { useState } from 'react';
import api from '../../../services/api';
import Modal from '../../../components/ui/Modal';

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const Field = ({ id, label, error, required, ...input }) => (
  <div>
    <label className="label" htmlFor={id}>{label}{required && <span className="text-red-500"> *</span>}</label>
    <input id={id} className="input" aria-invalid={Boolean(error)} {...input} />
    {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
  </div>
);

/**
 * "Add Party" popup on the sales invoice: the details shown under Bill To.
 * Saves the party straight away and hands it to onAdded so the invoice can use it.
 */
const AddPartyModal = ({ initialName = '', onClose, onAdded }) => {
  const [form, setForm] = useState({
    name: initialName, ownerName: '', phone: '', gstNumber: '', street: '', city: '', state: '', pincode: '',
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  // Keeps only what the field allows, so a pasted "+91 77028 97498" or lower-case GSTIN works
  const CLEAN = {
    phone: (v) => { const d = v.replace(/\D/g, ''); return d.length > 10 ? d.replace(/^(91|0)/, '').slice(0, 10) : d; },
    gstNumber: (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15),
    pincode: (v) => v.replace(/\D/g, '').slice(0, 6),
  };
  const bind = (key) => ({
    id: `party-${key}`,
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
    if (!form.name.trim()) found.name = 'Enter the party name';
    if (form.phone && !/^[6-9]\d{9}$/.test(form.phone)) found.phone = 'Enter a valid 10-digit mobile number';
    if (form.gstNumber && !GSTIN_RE.test(form.gstNumber)) found.gstNumber = 'Enter a valid 15-character GSTIN';
    if (form.pincode && form.pincode.length !== 6) found.pincode = 'Pincode must be 6 digits';
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    try {
      const { name, ownerName, phone, gstNumber, ...address } = form;
      const { data } = await api.post('/invoices/customers', { name, ownerName, phone, gstNumber, address });
      onAdded(data.data);
    } catch (err) {
      setErrors({ form: err.response?.data?.message || 'The party could not be saved. Please try again.' });
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Add Party">
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field {...bind('name')} label="Party / business name" required autoFocus maxLength={200} placeholder="e.g. Shree Lakshmi Ganapati Enterprises" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field {...bind('ownerName')} label="Contact person" maxLength={100} placeholder="e.g. Ramana" />
          <Field {...bind('phone')} label="Mobile number" inputMode="tel" placeholder="10-digit number" />
        </div>
        <Field {...bind('gstNumber')} label="GSTIN" placeholder="e.g. 37ANTPA1655P1ZE" />
        <Field {...bind('street')} label="Address" maxLength={300} placeholder="Door no., street, area" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field {...bind('city')} label="City" maxLength={100} />
          <Field {...bind('state')} label="State" maxLength={100} />
          <Field {...bind('pincode')} label="Pincode" inputMode="numeric" />
        </div>
        {errors.form && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600" role="alert">{errors.form}</p>}
        <div className="flex justify-end gap-3 pt-1">
          <button type="button" onClick={onClose} className="btn-secondary text-sm">Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary text-sm">{saving ? 'Saving…' : 'Save Party'}</button>
        </div>
      </form>
    </Modal>
  );
};

export default AddPartyModal;
