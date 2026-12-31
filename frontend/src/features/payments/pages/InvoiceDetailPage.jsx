import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useParams, useNavigate } from 'react-router-dom';
import { fetchInvoiceById, issueInvoice, cancelInvoice, manageDeleteInvoice } from '../paymentSlice';
import { fetchSettings } from '../../notifications/settingsSlice';
import { Printer, ArrowLeft, Send, XCircle, Edit2, Trash2, Download, Barcode } from 'lucide-react';
import toast from 'react-hot-toast';
import { isTopAdmin } from '../../../utils/roles';
import api from '../../../services/api';
import InvoiceDocument from '../components/InvoiceDocument';
import { printHtml, downloadInvoicePdf } from '../printInvoices';
import { usePermission } from '../../../routes/ProtectedRoute';
import { LIST_URL_KEY } from './InvoiceListPage';
import { ReceivePaymentDialog, PaymentHistory, WhatsAppButton, ReceiveButton, canReceive } from '../components/InvoicePayments';

// Back to the invoice list as it was left: same filters and page
const listUrl = () => { try { return sessionStorage.getItem(LIST_URL_KEY) || '/invoices'; } catch (_) { return '/invoices'; } };

export default function InvoiceDetailPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const printRef = useRef();
  const currentUser = useSelector((s) => s.auth.user);
  const isSuperAdmin = isTopAdmin(currentUser);

  const canManageSerials = usePermission().hasPermission('serials:manage');   // the Serials & Invoices screen
  const canCancelDelete = canManageSerials || isSuperAdmin;

  const { selectedInvoice: inv, loading } = useSelector((s) => s.payment);
  const settingsData = useSelector((s) => s.settings?.data || {});
  const [returnInfo, setReturnInfo] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const reload = () => dispatch(fetchInvoiceById(id));

  useEffect(() => {
    dispatch(fetchInvoiceById(id));
    dispatch(fetchSettings());
  }, [dispatch, id]);

  useEffect(() => {
    if (!inv?.orderId) return;
    const orderId = typeof inv.orderId === 'object' ? inv.orderId._id || inv.orderId : inv.orderId;
    api.get(`/returns?orderId=${orderId}`)
      .then(res => {
        const list = res.data?.data || [];
        const processed = list.find(r => ['refunded', 'REFUND_PROCESSED'].includes(r.status));
        setReturnInfo(processed || null);
      })
      .catch(() => {});
  }, [inv?.orderId]);

  const handlePrint = () => {
    if (printRef.current) printHtml(window.open('', '_blank', 'width=1000,height=750'), `Invoice ${inv?.invoiceNumber}`, `<div class="invoice-page">${printRef.current.outerHTML}</div>`);
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadInvoicePdf({ inv, settings: settingsData, returnInfo });
    } catch (err) {
      toast.error(err.message || 'Could not create the PDF');
    } finally {
      setDownloading(false);
    }
  };


  if (loading || !inv) return <div className="p-10 text-center text-slate-400">Loading invoice...</div>;

  return (
    <div>
      {/* Action bar */}
      <div className="flex items-center justify-between mb-6 print:hidden">
        <button onClick={() => navigate(listUrl())} className="flex items-center gap-1.5 text-slate-600 hover:text-slate-900 text-sm font-medium">
          <ArrowLeft size={16} /> Back to Invoices
        </button>
        <div className="flex gap-2">
          {inv.status === 'draft' && (
            <>
              <button onClick={() => navigate(`/invoices/${id}/edit`)} className="btn-outline flex items-center gap-1.5">
                <Edit2 size={14} /> Edit
              </button>
              <button onClick={() => dispatch(issueInvoice(id))} className="btn-primary flex items-center gap-1.5">
                <Send size={14} /> Issue Invoice
              </button>
            </>
          )}
          {canManageSerials && !inv.dbeInvoiceId && inv.status !== 'cancelled' && (
            <button onClick={() => navigate(`/serial-management/invoices/${id}`)} className="btn-outline flex items-center gap-1.5">
              <Barcode size={14} /> Serials
            </button>
          )}
          {/* Super Admin: edit a generated invoice, delete one (dealer-app copies are deleted in the dealer app) */}
          {inv.status !== 'draft' && inv.status !== 'cancelled' && isSuperAdmin && (
            <button onClick={() => navigate(`/invoices/${id}/edit`)} className="btn-outline flex items-center gap-1.5">
              <Edit2 size={14} /> Edit
            </button>
          )}
          {!inv.dbeInvoiceId && !inv.orderId && inv.status !== 'draft' && canCancelDelete && (
            <button
              onClick={async () => {
                if (!window.confirm('Delete this invoice? Its serial numbers will go back to available stock.')) return;
                const res = await dispatch(manageDeleteInvoice(id));
                if (!res.error) navigate(listUrl());
              }}
              className="btn-outline text-red-600 border-red-200 hover:bg-red-50 flex items-center gap-1.5">
              <Trash2 size={14} /> Delete
            </button>
          )}
          {canCancelDelete && !['paid', 'cancelled'].includes(inv.status) && inv.status !== 'draft' && (
            <button onClick={() => { if (window.confirm('Cancel invoice?')) dispatch(cancelInvoice(id)); }}
              className="btn-outline text-red-600 border-red-200 hover:bg-red-50 flex items-center gap-1.5">
              <XCircle size={14} /> Cancel
            </button>
          )}
          {canReceive(inv) && <ReceiveButton onClick={() => setReceiving(true)} />}
          {inv.status !== 'draft' && inv.status !== 'cancelled' && <WhatsAppButton inv={inv} settings={settingsData} returnInfo={returnInfo} />}
          <button onClick={handleDownload} disabled={downloading} className="btn-outline flex items-center gap-1.5 disabled:opacity-60">
            <Download size={14} /> {downloading ? 'Preparing…' : 'Download PDF'}
          </button>
          <button onClick={handlePrint} className="btn-primary flex items-center gap-1.5">
            <Printer size={14} /> Print / PDF
          </button>
        </div>
      </div>

      {/* Order invoices: further payments are recorded in the Ledger (outside the printable area) */}
      {inv.orderId && inv.status !== 'cancelled' && Math.max(0, (+inv.totalAmount || 0) - (+inv.amountPaid || 0)) > 0.01 && (
        <div className="max-w-4xl mx-auto mb-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 print:hidden">
          Balance of ₹{Math.max(0, (+inv.totalAmount || 0) - (+inv.amountPaid || 0)).toLocaleString('en-IN')} is due on this order.
          If the dealer paid outside the app (cash, UPI, cheque), record it in{' '}
          <button type="button" className="font-semibold underline"
            onClick={() => navigate('/finance/ledger', { state: { openOrderId: inv.orderId?._id || inv.orderId } })}>
            Finance → Ledger
          </button>
          {' '}— it updates this invoice, the order, the dealer's credit and the dealer app.
        </div>
      )}

      <PaymentHistory inv={inv} isSuperAdmin={isSuperAdmin} onChanged={reload} />
      {receiving && <ReceivePaymentDialog inv={inv} onClose={() => setReceiving(false)} onSaved={reload} />}

      <InvoiceDocument ref={printRef} inv={inv} settingsData={settingsData} returnInfo={returnInfo} />
    </div>
  );
}
