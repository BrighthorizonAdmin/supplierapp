import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import ManageInvoice from '../components/ManageInvoice';

export default function ManageInvoicePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/serial-management'));
  return (
    <div className="space-y-4">
      <button type="button" onClick={back} className="flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
        <ArrowLeft size={16} /> Back to Serials & Invoices
      </button>
      <ManageInvoice key={id} id={id} />
    </div>
  );
}
