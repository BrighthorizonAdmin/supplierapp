import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useParams, useNavigate } from 'react-router-dom';
import { fetchInvoiceById, issueInvoice, cancelInvoice, manageDeleteInvoice } from '../paymentSlice';
import { fetchSettings } from '../../notifications/settingsSlice';
import { resolveStateCode, isInterState, derivedGstRate, gstSummaryRows } from '../../../utils/gst';
import { format } from 'date-fns';
import { Printer, ArrowLeft, Send, XCircle, Edit2, Trash2 } from 'lucide-react';
import api from '../../../services/api';

const fmtDt = (d) => d ? format(new Date(d), 'dd/MM/yyyy') : '—';

function numberToWords(num) {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  if (num === 0) return 'Zero';
  function convert(n) {
    if (n < 20) return ones[n];
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
    if (n < 1000) return ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + convert(n % 100) : '');
    if (n < 100000) return convert(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 ? ' ' + convert(n % 1000) : '');
    if (n < 10000000) return convert(Math.floor(n / 100000)) + ' Lakh' + (n % 100000 ? ' ' + convert(n % 100000) : '');
    return convert(Math.floor(n / 10000000)) + ' Crore' + (n % 10000000 ? ' ' + convert(n % 10000000) : '');
  }
  const rupees = Math.floor(num);
  const paise = Math.round((num - rupees) * 100);
  let result = convert(rupees) + ' Rupees';
  if (paise > 0) result += ' and ' + convert(paise) + ' Paise';
  return result + ' Only';
}

export default function InvoiceDetailPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const printRef = useRef();
  const currentUser = useSelector((s) => s.auth.user);
  const isSuperAdmin = [].concat(currentUser?.role || []).includes('super-admin');

  const { selectedInvoice: inv, loading } = useSelector((s) => s.payment);
  const settingsData = useSelector((s) => s.settings?.data || {});
  const [returnInfo, setReturnInfo] = useState(null);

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

  const COMPANY = {
    name: settingsData.companyName || 'Your Company Name',
    address: settingsData.companyAddress || '',
    mobile: settingsData.companyMobile || '',
    gstin: settingsData.companyGSTIN || '',
    pan: settingsData.companyPAN || '',
    email: settingsData.companyEmail || '',
    website: settingsData.companyWebsite || '',
    bank: {
      name: settingsData.bankName || '',
      ifsc: settingsData.bankIFSC || '',
      account: settingsData.bankAccount || '',
      bank: settingsData.bankBranch || '',
    },
  };

  const handlePrint = () => {
    const invoiceEl = printRef.current;
    if (!invoiceEl) return;
    let allCSS = '';
    try {
      Array.from(document.styleSheets).forEach(sheet => {
        try { Array.from(sheet.cssRules || []).forEach(rule => { allCSS += rule.cssText + '\n'; }); } catch (_) { }
      });
    } catch (_) { }
    const printWindow = window.open('', '_blank', 'width=900,height=750');
    if (!printWindow) return;
    printWindow.document.write(`<!DOCTYPE html>
<html><head><meta charset="utf-8"/>
<title>Invoice ${inv?.invoiceNumber}</title>
<style>${allCSS}*{box-sizing:border-box;}body{margin:0;padding:24px;background:#fff;font-family:Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;}@media print{body{padding:0;}@page{margin:10mm;size:A4;}}</style>
</head><body>${invoiceEl.outerHTML}
<script>window.onload=function(){setTimeout(function(){window.print();window.close();},300);};<\/script>
</body></html>`);
    printWindow.document.close();
  };

  if (loading || !inv) return <div className="p-10 text-center text-slate-400">Loading invoice...</div>;

  const isRetail = inv.invoiceType === 'retail';
  const isB2C = inv.invoiceType === 'b2c';
  const noteParts = (inv.notes || '').replace('Retail sale to: ', '').split(' | ');

  // For retail: customer info lives in notes ("Retail sale to: Name | Phone")
  // For B2B: partyName/partyPhone are snapshots; fall back to populated dealerId
  const dealerObj = !isRetail && inv.dealerId && typeof inv.dealerId === 'object' ? inv.dealerId : null;
  const custName  = isRetail ? noteParts[0] : (inv.partyName || dealerObj?.businessName || dealerObj?.name || '');
  const custPhone = isRetail ? noteParts[1] : (inv.partyPhone || dealerObj?.phone || '');
  // Supplier-created dealers nest the address (address.street/city/state/pincode);
  // dealer-app ones keep flat fields (address string + city/state/pinCode).
  const dealerAddr = dealerObj
    ? (dealerObj.address && typeof dealerObj.address === 'object'
      ? [dealerObj.address.street, dealerObj.address.city, dealerObj.address.state, dealerObj.address.pincode]
      : [dealerObj.address, dealerObj.city, dealerObj.state, dealerObj.pinCode || dealerObj.pincode]
    ).filter(Boolean).join(', ')
    : '';
  const dealerState = dealerObj ? (dealerObj.address?.state || dealerObj.state || '') : '';
  const billAddress = inv.partyAddress || dealerAddr;
  const billGST   = inv.partyGST || dealerObj?.gstin || dealerObj?.gstNumber || '';
  const ship = inv.shippingAddress || {};
  // Dealer-app delivery addresses often repeat the name / city inside the street
  // ("Solar Groups, Bangalore" + city "Bangalore") — print each part only once.
  const shipLines = (() => {
    const seen = new Set([String(ship.label || '').trim().toLowerCase()].filter(Boolean));
    const keep = (part) => {
      const k = String(part || '').trim().toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    };
    const street = String(ship.street || '').split(',').map((p) => p.trim()).filter(keep).join(', ');
    const locality = [ship.city, ship.state, ship.pincode].map((p) => String(p || '').trim()).filter(keep).join(', ');
    return [street, locality].filter(Boolean);
  })();

  // Additional charges (installation, delivery …). Dealer-app retail invoices
  // itemise them in chargeLines, each with its own GST (inside taxAmount).
  // Retail invoices synced before chargeLines existed kept the charges INSIDE
  // subtotal, so take them back out there.
  const chargeLines = inv.chargeLines || [];
  const addlTotal = +inv.additionalCharges || 0;
  const legacyRetailCharges = isRetail && !chargeLines.length && addlTotal > 0;
  const taxableAmount = legacyRetailCharges ? Math.max(0, (inv.subtotal || 0) - addlTotal) : (inv.subtotal || 0);
  const chargeRows = chargeLines.length
    ? chargeLines.map((c) => ({ label: c.label || 'Additional Charges', amount: +c.amount || 0 }))
    : addlTotal > 0 ? [{ label: inv.additionalLabel || 'Additional Charges', amount: addlTotal }] : [];

  // GST split: same state → CGST + SGST, different states → IGST.
  // Retail invoices are the dealer's own sale, so the dealer is the seller there
  // (unknown dealer state → intra-state, as before).
  const retailSeller = isRetail && inv.dealerId && typeof inv.dealerId === 'object' ? inv.dealerId : null;
  const sellerState = isRetail
    ? (retailSeller ? resolveStateCode({
        gstins: [retailSeller.gstin, retailSeller.gstNumber],
        texts:  [retailSeller.address?.state, retailSeller.state],
      }) : null)
    : resolveStateCode({ gstins: [COMPANY.gstin], texts: [COMPANY.address] });
  const buyerState  = resolveStateCode({
    gstins: [billGST],
    texts:  [inv.shippingAddress?.state, dealerState, billAddress],
  });
  const taxByRate = {};
  (inv.lineItems || []).forEach((li) => {
    const rate = +li.taxRate || 0;
    if (!rate) return;
    const t = li.taxAmount != null ? +li.taxAmount : (li.unitPrice * li.quantity * rate) / 100;
    taxByRate[rate] = (taxByRate[rate] || 0) + t;
  });
  chargeLines.forEach((c) => {
    const rate = +c.taxRate || 0;
    if (rate && +c.taxAmount) taxByRate[rate] = (taxByRate[rate] || 0) + (+c.taxAmount);
  });
  // Dealer-app invoices: 0% on every line, tax only at invoice level
  if (!Object.keys(taxByRate).length && +inv.taxAmount > 0) {
    taxByRate[derivedGstRate(inv.subtotal, inv.taxAmount)] = +inv.taxAmount;
  } else if (legacyRetailCharges) {
    // Old retail sync didn't keep the charges' GST separately — it's the part of
    // taxAmount the items don't account for.
    const itemTax = Object.values(taxByRate).reduce((a, b) => a + b, 0);
    const chargeTax = +inv.taxAmount - itemTax;
    if (chargeTax > 0.01) {
      const rate = derivedGstRate(addlTotal, chargeTax);
      taxByRate[rate] = (taxByRate[rate] || 0) + chargeTax;
    }
  }
  const gstRows = gstSummaryRows(taxByRate, isInterState(sellerState, buyerState));

  // A retail invoice is always synced from the Dealer app — it's the dealer's
  // own document and must never show the Supplier's own bank details or
  // company name, so Settings is not used as a fallback here at all.
  const BANK = isRetail
    ? {
        name:    inv.bankDetails?.holderName || inv.bankDetails?.label || '',
        ifsc:    inv.bankDetails?.ifscCode || '',
        account: inv.bankDetails?.accountNumber || '',
        bank:    inv.bankDetails?.bankBranchName || '',
      }
    : COMPANY.bank;
  // partyName on a retail invoice is the dealer's own business name (see
  // webhook.routes.js dealer-retail-invoice) — not custName, which is the
  // end customer parsed from notes.
  const SIGNATORY_NAME = isRetail ? (inv.partyName || 'Dealer') : COMPANY.name;

  const totalRefund = +(returnInfo?.totalRefundAmount || returnInfo?.refundAmount || 0);
  const derivedTaxRate = (inv.subtotal || 0) > 0 ? (inv.taxAmount || 0) / inv.subtotal : 0;
  const netAfterReturn = Math.max(0, (+inv.totalAmount || 0) - totalRefund);
  // When a return exists, "paid" means amountPaid covers the net amount (after return deduction)
  const effectiveTotal = totalRefund > 0 ? netAfterReturn : (+inv.totalAmount || 0);
  const isPaid = (+inv.amountPaid || 0) > 0 && (+inv.amountPaid || 0) >= effectiveTotal;

  return (
    <div>
      {/* Action bar */}
      <div className="mb-5 print:hidden flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-gradient-to-r from-primary-100 via-white to-white px-5 py-3.5 shadow-card">
        <button onClick={() => navigate('/invoices')} className="flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900">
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
          {/* Super Admin: edit a generated invoice, delete one (dealer-app copies are deleted in the dealer app) */}
          {inv.status !== 'draft' && inv.status !== 'cancelled' && isSuperAdmin && (
            <button onClick={() => navigate(`/invoices/${id}/edit`)} className="btn-outline flex items-center gap-1.5">
              <Edit2 size={14} /> Edit
            </button>
          )}
          {!inv.dbeInvoiceId && !inv.orderId && inv.status !== 'draft' && isSuperAdmin && (
            <button
              onClick={async () => {
                if (!window.confirm('Delete this invoice? Its serial numbers will go back to available stock.')) return;
                const res = await dispatch(manageDeleteInvoice(id));
                if (!res.error) navigate('/invoices');
              }}
              className="btn-outline text-red-600 border-red-200 hover:bg-red-50 flex items-center gap-1.5">
              <Trash2 size={14} /> Delete
            </button>
          )}
          {!['paid', 'cancelled'].includes(inv.status) && inv.status !== 'draft' && (
            <button onClick={() => { if (window.confirm('Cancel invoice?')) dispatch(cancelInvoice(id)); }}
              className="btn-outline text-red-600 border-red-200 hover:bg-red-50 flex items-center gap-1.5">
              <XCircle size={14} /> Cancel
            </button>
          )}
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

      {/* Invoice Document */}
      <div ref={printRef} className="print-doc bg-white max-w-4xl mx-auto shadow-lg print:shadow-none print:max-w-full"
        style={{ fontFamily: 'Arial, sans-serif', fontSize: '13px', border: '1px solid #ccc' }}>

        {/* Header */}
        <div style={{ borderBottom: '2px solid #1a56a0', padding: '16px 24px 12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
              <div style={{ width: '60px', height: '60px', background: '#1a56a0', borderRadius: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <span style={{ color: 'white', fontWeight: 'bold', fontSize: '24px' }}>{COMPANY.name?.charAt(0) || 'C'}</span>
              </div>
              <div>
                <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#1a56a0', letterSpacing: '0.5px' }}>{COMPANY.name}</div>
                {COMPANY.address && <div style={{ fontSize: '11px', color: '#444', marginTop: '3px' }}>{COMPANY.address}</div>}
                <div style={{ fontSize: '11px', color: '#444', marginTop: '2px' }}>
                  {COMPANY.mobile && <span>Mobile: {COMPANY.mobile}</span>}
                  {COMPANY.gstin && <span style={{ margin: '0 12px' }}>GSTIN: {COMPANY.gstin}</span>}
                  {COMPANY.pan && <span>PAN Number: {COMPANY.pan}</span>}
                </div>
                <div style={{ fontSize: '11px', color: '#444', marginTop: '2px' }}>
                  {COMPANY.email && <span>Email: {COMPANY.email}</span>}
                  {COMPANY.website && <span style={{ marginLeft: '12px' }}>Website: {COMPANY.website}</span>}
                </div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ border: '1px solid #333', padding: '4px 10px', fontWeight: 'bold', fontSize: '13px', display: 'inline-block' }}>TAX INVOICE</div>
              <div style={{ fontSize: '10px', color: '#666', marginTop: '3px' }}>ORIGINAL FOR RECIPIENT</div>
            </div>
          </div>
        </div>

        {/* Invoice No + Date */}
        <div style={{ display: 'flex', borderBottom: '1px solid #ccc' }}>
          <div style={{ flex: 1, padding: '8px 24px', borderRight: '1px solid #ccc' }}>
            <span style={{ color: '#666', fontSize: '11px' }}>Invoice No.: </span>
            <span style={{ fontWeight: 'bold' }}>{inv.invoiceNumber}</span>
            {inv.orderId?.orderNumber && (
              <span style={{ marginLeft: '16px', color: '#666', fontSize: '11px' }}>
                Order No.: <span style={{ fontWeight: 'bold', color: '#333' }}>{inv.orderId.orderNumber}</span>
              </span>
            )}
            {inv.quoteNumber && (
              <span style={{ marginLeft: '16px', color: '#666', fontSize: '11px' }}>
                Quote No.: <span style={{ fontWeight: 'bold', color: '#333' }}>{inv.quoteNumber}</span>
              </span>
            )}
          </div>
          <div style={{ flex: 1, padding: '8px 24px' }}>
            <span style={{ color: '#666', fontSize: '11px' }}>Invoice Date: </span>
            <span style={{ fontWeight: 'bold' }}>{fmtDt(inv.invoiceDate)}</span>
          </div>
        </div>

        {/* Bill To / Ship To / Warranty / Salesman */}
        <div style={{ display: 'flex', borderBottom: '1px solid #ccc' }}>
          <div style={{ flex: 1, padding: '10px 24px', borderRight: '1px solid #ccc' }}>
            <div style={{ fontWeight: 'bold', fontSize: '11px', marginBottom: '4px' }}>BILL TO</div>
            <div style={{ fontWeight: 'bold' }}>{custName}</div>
            {custPhone && <div style={{ fontSize: '11px', color: '#444' }}>Mobile: {custPhone}</div>}
            {billAddress && <div style={{ fontSize: '11px', color: '#444' }}>{billAddress}</div>}
            {billGST && <div style={{ fontSize: '11px', color: '#444' }}>GSTIN: {billGST}</div>}
            {inv.shippingAddress?.state && <div style={{ fontSize: '11px', color: '#444' }}>Place of Supply: {inv.shippingAddress.state}</div>}
          </div>
          <div style={{ flex: 1, padding: '10px 24px', borderRight: '1px solid #ccc' }}>
            <div style={{ fontWeight: 'bold', fontSize: '11px', marginBottom: '4px' }}>SHIP TO</div>
            {shipLines.length > 0 ? (
              <>
                {ship.label && <div style={{ fontSize: '12px', fontWeight: 'bold' }}>{ship.label}</div>}
                {shipLines.map((l, i) => <div key={i} style={{ fontSize: '11px', color: '#444' }}>{l}</div>)}
              </>
            ) : billAddress ? (
              <div style={{ fontSize: '11px', color: '#444' }}>{billAddress}</div>
            ) : null}
          </div>
          <div style={{ flex: 1, padding: '10px 24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
              <span style={{ fontWeight: 'bold', fontSize: '11px' }}>Warranty Period</span>
              <span style={{ fontSize: '11px' }}>{inv.warrantyPeriod || '—'}</span>
            </div>
            {!isB2C && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 'bold', fontSize: '11px' }}>Salesman</span>
                <span style={{ fontSize: '11px' }}>{inv.salesmanName || '—'}</span>
              </div>
            )}
          </div>
        </div>

        {/* Items Table */}
        <div style={{ padding: '0 24px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
            <thead>
              <tr style={{ background: '#f0f0f0', borderBottom: '2px solid #ccc' }}>
                <th style={{ padding: '8px 6px', textAlign: 'left', fontWeight: 'bold', width: '40%' }}>ITEMS</th>
                <th style={{ padding: '8px 6px', textAlign: 'center', fontWeight: 'bold' }}>HSN</th>
                <th style={{ padding: '8px 6px', textAlign: 'center', fontWeight: 'bold' }}>QTY.</th>
                <th style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 'bold' }}>RATE</th>
                <th style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 'bold' }}>TAX</th>
                <th style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 'bold' }}>AMOUNT</th>
              </tr>
            </thead>
            <tbody>
              {inv.lineItems?.length > 0 ? inv.lineItems.map((item, i) => {
                const base = item.unitPrice * item.quantity;
                const taxAmt = item.taxAmount != null
                  ? +item.taxAmount
                  : +(base * (item.taxRate || 0) / 100).toFixed(2);
                // Row amount is pre-tax — tax is added once, in the summary below
                const lineTaxable = item.lineTotal != null ? (+item.lineTotal - taxAmt) : base;
                return (
                  <tr key={i} style={{ borderBottom: '1px solid #eee' }}>
                    <td style={{ padding: '10px 6px', verticalAlign: 'top' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 'bold' }}>{item.productName}</span>
                        {!isB2C && (item.productSource === 'own' ? (
                          <span style={{ fontSize: '10px', fontWeight: '600', color: '#1D4ED8', background: '#DBEAFE', borderRadius: 4, padding: '1px 6px' }}>Dealer's Own</span>
                        ) : (
                          <span style={{ fontSize: '10px', fontWeight: '600', color: '#065F46', background: '#D1FAE5', borderRadius: 4, padding: '1px 6px' }}>Supplier</span>
                        ))}
                      </div>
                      {item.productCode && <div style={{ fontSize: '11px', color: '#666' }}>SKU: {item.productCode}</div>}
                      {item.description && <div style={{ fontSize: '11px', color: '#666' }}>{item.description}</div>}
                      {Array.isArray(item.serialNumbers) && item.serialNumbers.length > 0 && (
                        <div style={{ fontSize: '11px', color: '#444', marginTop: '4px' }}>
                          <strong>Serial No:</strong> {item.serialNumbers.join(', ')}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '10px 6px', textAlign: 'center', verticalAlign: 'top' }}>{item.hsnCode || '—'}</td>
                    <td style={{ padding: '10px 6px', textAlign: 'center', verticalAlign: 'top' }}>{item.quantity} {item.unit || 'PCS'}</td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', verticalAlign: 'top' }}>
                      {item.unitPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', verticalAlign: 'top' }}>
                      <div>{taxAmt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                      <div style={{ fontSize: '10px', color: '#666' }}>({item.taxRate || 0}%)</div>
                    </td>
                    <td style={{ padding: '10px 6px', textAlign: 'right', verticalAlign: 'top', fontWeight: 'bold' }}>
                      {lineTaxable.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                );
              }) : (
                <tr><td colSpan={6} style={{ padding: '20px', textAlign: 'center', color: '#999' }}>No items</td></tr>
              )}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid #ccc', background: '#f9f9f9' }}>
                <td colSpan={2} style={{ padding: '8px 6px', fontWeight: 'bold' }}>SUBTOTAL</td>
                <td style={{ padding: '8px 6px', textAlign: 'center', fontWeight: 'bold' }}>
                  {inv.lineItems?.reduce((s, i) => s + i.quantity, 0) || 0}
                </td>
                <td></td>
                <td></td>
                <td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 'bold' }}>
                  ₹{taxableAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Return Details — shown only when a processed return exists */}
        {returnInfo && returnInfo.items?.length > 0 && (
          <div style={{ margin: '0 24px 8px', border: '1px solid #fca5a5', borderRadius: '4px', backgroundColor: '#fff5f5' }}>
            <div style={{ background: '#fee2e2', padding: '6px 12px', fontWeight: 'bold', fontSize: '11px', color: '#991B1B', letterSpacing: '0.5px' }}>
              RETURN / REFUND DETAILS
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #fecaca' }}>
                  <th style={{ padding: '5px 12px', textAlign: 'left', color: '#991B1B' }}>Item</th>
                  <th style={{ padding: '5px 12px', textAlign: 'center', color: '#991B1B' }}>Qty Returned</th>
                  <th style={{ padding: '5px 12px', textAlign: 'right', color: '#991B1B' }}>Unit Price</th>
                  <th style={{ padding: '5px 12px', textAlign: 'right', color: '#991B1B' }}>Refund Amount</th>
                </tr>
              </thead>
              <tbody>
                {(returnInfo.items || []).map((ri, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid #fecaca' }}>
                    <td style={{ padding: '5px 12px' }}>
                      <div style={{ fontWeight: '600' }}>{ri.name || ri.productName || '—'}</div>
                      {ri.sku && <div style={{ fontSize: '10px', color: '#888' }}>{ri.sku}</div>}
                    </td>
                    <td style={{ padding: '5px 12px', textAlign: 'center' }}>{ri.quantity} PCS</td>
                    <td style={{ padding: '5px 12px', textAlign: 'right' }}>
                      ₹{(+(ri.unitPrice || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td style={{ padding: '5px 12px', textAlign: 'right', color: '#EF4444', fontWeight: '600' }}>
                      -₹{(+(ri.lineRefundAmount || ((ri.unitPrice || 0) * (ri.quantity || 1) * (1 + derivedTaxRate))).toFixed(2)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ borderTop: '2px solid #fca5a5', background: '#fee2e2' }}>
                  <td colSpan={3} style={{ padding: '6px 12px', fontWeight: 'bold', color: '#991B1B' }}>Total Refund</td>
                  <td style={{ padding: '6px 12px', textAlign: 'right', fontWeight: 'bold', color: '#EF4444' }}>
                    -₹{(+(returnInfo.totalRefundAmount || returnInfo.refundAmount || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Bank Details + Tax Summary */}
        <div style={{ display: 'flex', borderTop: '1px solid #ccc', marginTop: '8px' }}>
          <div style={{ flex: 1.2, padding: '12px 24px', borderRight: '1px solid #ccc' }}>
            <div style={{ fontWeight: 'bold', marginBottom: '6px', fontSize: '12px' }}>BANK DETAILS</div>
            <table style={{ fontSize: '11px', width: '100%' }}>
              <tbody>
                <tr><td style={{ color: '#666', paddingRight: '8px', paddingBottom: '3px' }}>Name:</td><td style={{ fontWeight: 'bold' }}>{BANK.name}</td></tr>
                <tr><td style={{ color: '#666', paddingRight: '8px', paddingBottom: '3px' }}>IFSC Code:</td><td>{BANK.ifsc}</td></tr>
                <tr><td style={{ color: '#666', paddingRight: '8px', paddingBottom: '3px' }}>Account No:</td><td>{BANK.account}</td></tr>
                <tr><td style={{ color: '#666', paddingRight: '8px' }}>Bank:</td><td>{BANK.bank}</td></tr>
              </tbody>
            </table>
          </div>
          <div style={{ flex: 1, padding: '12px 24px' }}>
            <table style={{ width: '100%', fontSize: '12px' }}>
              <tbody>
                <tr>
                  <td style={{ paddingBottom: '4px', color: '#444' }}>Taxable Amount</td>
                  <td style={{ paddingBottom: '4px', textAlign: 'right' }}>₹{taxableAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>
                {chargeRows.map((row, i) => (
                  <tr key={`charge-${i}`}>
                    <td style={{ paddingBottom: '4px', color: '#444' }}>{row.label}</td>
                    <td style={{ paddingBottom: '4px', textAlign: 'right' }}>₹{row.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  </tr>
                ))}
                {gstRows.map((row) => (
                  <tr key={row.label}>
                    <td style={{ paddingBottom: '4px', color: '#444' }}>{row.label}</td>
                    <td style={{ paddingBottom: '4px', textAlign: 'right' }}>₹{row.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  </tr>
                ))}
                {inv.discountAmt > 0 && (
                  <tr>
                    <td style={{ paddingBottom: '4px', color: '#444' }}>Discount</td>
                    <td style={{ paddingBottom: '4px', textAlign: 'right', color: 'green' }}>- ₹{(+inv.discountAmt).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  </tr>
                )}
                <tr style={{ borderTop: '2px solid #333', fontWeight: 'bold' }}>
                  <td style={{ paddingTop: '6px', paddingBottom: '4px' }}>Total Amount</td>
                  <td style={{ paddingTop: '6px', paddingBottom: '4px', textAlign: 'right' }}>₹{(+inv.totalAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 0 })}</td>
                </tr>
                {returnInfo && totalRefund > 0 && (
                  <>
                    <tr>
                      <td style={{ paddingBottom: '4px', color: '#EF4444' }}>Return Deduction</td>
                      <td style={{ paddingBottom: '4px', textAlign: 'right', color: '#EF4444' }}>
                        - ₹{totalRefund.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                    <tr style={{ borderTop: '2px solid #333', fontWeight: 'bold' }}>
                      <td style={{ paddingTop: '6px', paddingBottom: '4px' }}>Net Amount</td>
                      <td style={{ paddingTop: '6px', paddingBottom: '4px', textAlign: 'right' }}>
                        ₹{netAfterReturn.toLocaleString('en-IN', { minimumFractionDigits: 0 })}
                      </td>
                    </tr>
                  </>
                )}
                <tr>
                  <td style={{ paddingBottom: '4px', color: '#444' }}>Received Amount</td>
                  <td style={{ paddingBottom: '4px', textAlign: 'right' }}>₹{(+inv.amountPaid || 0).toLocaleString('en-IN', { minimumFractionDigits: 0 })}</td>
                </tr>
                {!isPaid && (+inv.amountPaid || 0) < (+inv.totalAmount || 0) && (
                  <tr style={{ fontWeight: 'bold' }}>
                    <td>Balance</td>
                    <td style={{ textAlign: 'right' }}>₹{(+inv.balance || 0).toLocaleString('en-IN', { minimumFractionDigits: 0 })}</td>
                  </tr>
                )}
                {isPaid ? (
                  <tr>
                    <td style={{ paddingBottom: '4px', color: '#16a34a' }}>Payment Status</td>
                    <td style={{ paddingBottom: '4px', textAlign: 'right', color: '#16a34a', fontWeight: 'bold' }}>✓ Paid</td>
                  </tr>
                ) : (!isB2C && inv.dueDate) ? (
                  <tr>
                    <td style={{ paddingBottom: '4px', color: '#444' }}>Due Date</td>
                    <td style={{ paddingBottom: '4px', textAlign: 'right' }}>{fmtDt(inv.dueDate)}</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>

        {/* Amount in Words */}
        <div style={{ borderTop: '1px solid #ccc', padding: '8px 24px', fontSize: '12px' }}>
          <span style={{ fontWeight: 'bold' }}>Total Amount (in words) </span>
          <span style={{ color: '#444' }}>{numberToWords(+inv.totalAmount || 0)}</span>
        </div>

        {/* Footer */}
        <div style={{ borderTop: '1px solid #ccc', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', padding: '12px 24px 16px' }}>
          <div style={{ fontSize: '10px', color: '#666' }}>One Stop For Billing Solutions</div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ width: '120px', height: '60px', border: '1px dashed #ccc', marginBottom: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ fontSize: '10px', color: '#ccc' }}>Seal / Stamp</span>
            </div>
            <div style={{ fontSize: '11px', fontWeight: 'bold' }}>AUTHORISED SIGNATORY FOR</div>
            <div style={{ fontSize: '11px', fontWeight: 'bold' }}>{SIGNATORY_NAME}</div>
          </div>
        </div>

      </div>
    </div>
  );
}