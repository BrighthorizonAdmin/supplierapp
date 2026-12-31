import { forwardRef } from 'react';
import { format } from 'date-fns';
import { resolveStateCode, isInterState, derivedGstRate, gstSummaryRows } from '../../../utils/gst';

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
  return convert(Math.round(num)) + ' Rupees';
}

/**
 * The printable invoice: what the invoice page shows and what Print / PDF and the
 * invoice list's Download print. `settingsData` is the company Settings; `returnInfo`
 * is the order's processed return, if any. `edit` (Serials & Invoices screen only) puts
 * inputs in place of the printed values: { partyName: <input/>, …, lines: [{ quantity: <input/>, … }] };
 * anything it leaves out is shown as printed.
 */
const InvoiceDocument = forwardRef(({ inv, settingsData = {}, returnInfo = null, forPdf = false, edit = null }, ref) => {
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
  // Terms to print — lines still holding the form's "[ENTER_...]" placeholder are left out
  const termsText = String(inv.termsAndConditions || '').split(/\r?\n/)
    .filter((l) => !/\[ENTER_[A-Z_]+\]/.test(l)).join('\n').trim();

  const money = (n) => (+n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const BLUE = '#1a56a0';
  const LINE = '1px solid #dcdfe6';
  const label = { fontSize: '10px', color: '#555', letterSpacing: '0.6px', textTransform: 'uppercase', marginBottom: '6px' };
  const sub = { fontSize: '11px', color: '#555', lineHeight: 1.45 };
  const th = { padding: '8px 10px', textAlign: 'left', fontWeight: 'normal', fontSize: '11px', color: '#222', borderRight: LINE };
  const td = { padding: '10px', verticalAlign: 'top', borderRight: LINE };
  const sumLabel = { padding: '4px 0', color: '#555' };
  const sumValue = { padding: '4px 0', textAlign: 'right', color: '#111' };

  return (
  <div ref={ref} className={forPdf ? 'bg-white' : 'bg-white mx-auto shadow-lg print:shadow-none'}
    style={{ width: '100%', maxWidth: '900px', fontFamily: "Roboto, 'Segoe UI', Arial, sans-serif", fontSize: '12px', color: '#111', lineHeight: 1.35, padding: '6px 0 12px' }}>

    {/* Header */}
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 16px 6px', borderBottom: `2px solid ${BLUE}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <span style={{ fontSize: '14px', letterSpacing: '0.3px' }}>TAX INVOICE</span>
        <span style={{ border: '1px solid #444', borderRadius: '3px', display: 'inline-block', padding: '2px 6px', fontSize: '10px', lineHeight: '13px' }}>ORIGINAL FOR RECIPIENT</span>
      </div>
      <div style={{ color: '#555', fontSize: '12px', fontStyle: 'italic' }}>One Stop For Billing Solutions</div>
    </div>
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px', padding: '16px 16px 14px', borderBottom: LINE }}>
      <div style={{ width: '58px', height: '58px', background: BLUE, borderRadius: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <span style={{ color: 'white', fontWeight: 'bold', fontStyle: 'italic', fontSize: '30px' }}>{COMPANY.name?.charAt(0) || 'C'}</span>
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: '24px', fontWeight: 'bold', color: BLUE, lineHeight: 1.15 }}>{COMPANY.name}</div>
        {COMPANY.address && <div style={{ ...sub, marginTop: '6px' }}>{COMPANY.address}</div>}
        <div style={{ ...sub, marginTop: '6px' }}>Sales</div>
        <div style={{ fontSize: '11px', marginTop: '8px', display: 'flex', flexWrap: 'wrap', columnGap: '18px' }}>
          {COMPANY.mobile && <span>Mobile: <span style={{ color: '#444' }}>{COMPANY.mobile}</span></span>}
          {COMPANY.gstin && <span>GSTIN: <span style={{ color: '#444' }}>{COMPANY.gstin}</span></span>}
          {COMPANY.pan && <span>PAN Number: <span style={{ color: '#444' }}>{COMPANY.pan}</span></span>}
        </div>
        {(COMPANY.email || COMPANY.website) && (
          <div style={{ fontSize: '11px', marginTop: '3px', display: 'flex', flexWrap: 'wrap', columnGap: '18px' }}>
            {COMPANY.email && <span>Email: <span style={{ color: '#444' }}>{COMPANY.email}</span></span>}
            {COMPANY.website && <span>Website: <span style={{ color: '#444' }}>{COMPANY.website}</span></span>}
          </div>
        )}
      </div>
    </div>

    {/* Invoice metadata */}
    <div style={{ display: 'flex', alignItems: 'center', borderBottom: `2px solid ${BLUE}`, background: '#f4f6fb', padding: '8px 16px', gap: '12px' }}>
      <div style={{ flex: 1, minWidth: 0 }}><span style={{ color: '#444' }}>Invoice No.:</span>&nbsp; {inv.invoiceNumber || '—'}</div>
      {inv.orderId?.orderNumber && <div style={{ flex: 1, minWidth: 0 }}><span style={{ color: '#444' }}>Order No.:</span>&nbsp; {inv.orderId.orderNumber}</div>}
      <div style={{ flex: 1, minWidth: 0 }}><span style={{ color: '#444' }}>Quote No.:</span>&nbsp; {inv.quoteNumber || '—'}</div>
      <div style={{ flex: 1, minWidth: 0 }}><span style={{ color: '#444' }}>Invoice Date:</span>&nbsp; {edit?.invoiceDate || fmtDt(inv.invoiceDate)}</div>
      <span style={{ background: isPaid ? '#d1fae5' : '#fef3c7', color: isPaid ? '#047857' : '#92400e', borderRadius: '12px', display: 'inline-block', padding: '3px 12px', fontSize: '11px', lineHeight: '14px', flexShrink: 0 }}>{isPaid ? 'Paid' : (+inv.amountPaid || 0) > 0 ? 'Partially Paid' : 'Unpaid'}</span>
    </div>

    {/* Bill To / Ship To / Warranty / Salesman */}
    <div style={{ display: 'flex', borderBottom: `1px solid ${BLUE}` }}>
      <div style={{ flex: 1, minWidth: 0, padding: '10px 16px 14px', borderRight: LINE }}>
        <div style={label}>Bill To</div>
        <div style={{ fontSize: '13px' }}>{edit?.partyName || custName || '—'}</div>
        <div style={sub}>GSTIN: {edit?.partyGST || billGST || '—'}</div>
        <div style={sub}>Mobile: {edit?.partyPhone || custPhone || '—'}</div>
        <div style={sub}>{edit?.partyAddress || billAddress || '—'}</div>
        {inv.shippingAddress?.state && <div style={sub}>Place of Supply: {inv.shippingAddress.state}</div>}
      </div>
      <div style={{ flex: 1, minWidth: 0, padding: '10px 16px 14px', borderRight: LINE }}>
        <div style={label}>Ship To</div>
        {edit?.shippingAddress || (
          <>
            {ship.label && <div style={{ fontSize: '13px' }}>{ship.label}</div>}
            {shipLines.map((l, i) => <div key={i} style={ship.label ? sub : { fontSize: '13px' }}>{l}</div>)}
            {!ship.label && !shipLines.length && <div style={{ fontSize: '13px' }}>{billAddress || '—'}</div>}
          </>
        )}
      </div>
      <div style={{ flex: 1, minWidth: 0, padding: '10px 16px 14px', borderRight: LINE }}>
        <div style={label}>Warranty Period</div>
        <div style={{ fontSize: '13px' }}>{edit?.warrantyPeriod || inv.warrantyPeriod || '—'}</div>
      </div>
      <div style={{ flex: 1, minWidth: 0, padding: '10px 16px 14px' }}>
        <div style={label}>Salesman</div>
        <div style={{ fontSize: '13px' }}>{edit?.salesmanName || inv.salesmanName || '—'}</div>
      </div>
    </div>

    {/* Items Table */}
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', tableLayout: 'fixed' }}>
      <colgroup>
        <col style={{ width: '38%' }} /><col style={{ width: '11%' }} /><col style={{ width: '9%' }} />
        <col style={{ width: '12%' }} /><col style={{ width: '13%' }} /><col style={{ width: '17%' }} />
      </colgroup>
      <thead>
        <tr style={{ background: '#f4f6fb', borderBottom: `2px solid ${BLUE}` }}>
          <th style={th}>ITEMS</th>
          <th style={th}>HSN</th>
          <th style={th}>QTY.</th>
          <th style={th}>RATE</th>
          <th style={th}>TAX</th>
          <th style={{ ...th, borderRight: 'none' }}>AMOUNT</th>
        </tr>
      </thead>
      <tbody>
        {inv.lineItems?.length > 0 ? inv.lineItems.map((item, i) => {
          const base = item.unitPrice * item.quantity;
          const taxAmt = item.taxAmount != null
            ? +item.taxAmount
            : +(base * (item.taxRate || 0) / 100).toFixed(2);
          // lineTotal includes tax; fall back to the computed taxable amount plus tax.
          const lineTotal = item.lineTotal != null ? +item.lineTotal : base + taxAmt;
          const ed = edit?.lines?.[i];
          return (
            <tr key={item._key ?? i} style={{ borderBottom: LINE }}>
              <td style={{ ...td, paddingBottom: '14px' }}>
                <div style={{ fontSize: '12.5px' }}>{ed?.productName || item.productName}</div>
                {item.productCode && <div style={{ fontSize: '10.5px', color: '#777', marginTop: '1px' }}>SKU: {item.productCode}</div>}
                {(ed?.description || item.description) && <div style={{ fontSize: '10.5px', color: '#777' }}>{ed?.description || item.description}</div>}
                {ed?.serialNumbers || (Array.isArray(item.serialNumbers) && item.serialNumbers.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '5px' }}>
                    {item.serialNumbers.map((serial, serialIndex) => (
                      <span key={serialIndex} style={{ fontFamily: "Consolas, 'Courier New', monospace", fontSize: '10px', fontWeight: 'bold', color: BLUE, background: '#eef4ff', border: '1px solid #c4d7f2', borderRadius: '3px', display: 'inline-block', padding: '2px 5px', lineHeight: '13px', maxWidth: '100%', overflowWrap: 'anywhere' }}>{serial}</span>
                    ))}
                  </div>
                ))}
              </td>
              <td style={{ ...td, textAlign: 'center' }}>{ed?.hsnCode || item.hsnCode || ''}</td>
              <td style={{ ...td, textAlign: 'center' }}>{ed?.quantity || item.quantity} {item.unit || 'PCS'}</td>
              <td style={{ ...td, textAlign: 'right' }}>{ed?.unitPrice || money(item.unitPrice)}</td>
              <td style={{ ...td, textAlign: 'right' }}>
                <div>{money(taxAmt)}</div>
                <div style={{ fontSize: '9.5px', color: '#888' }}>{ed?.taxRate || `(${item.taxRate || 0}%)`}</div>
              </td>
              <td style={{ ...td, textAlign: 'right', borderRight: 'none' }}>{money(lineTotal)}</td>
            </tr>
          );
        }) : (
          <tr><td colSpan={6} style={{ padding: '20px', textAlign: 'center', color: '#999' }}>No items</td></tr>
        )}
        {edit?.addLine && <tr><td colSpan={6} style={{ padding: '8px 10px' }}>{edit.addLine}</td></tr>}
      </tbody>
      <tfoot>
        <tr style={{ borderTop: '1px solid #bbb', borderBottom: `2px solid ${BLUE}`, background: '#f4f6fb' }}>
          <td colSpan={2} style={{ ...td, padding: '8px 10px', borderRight: LINE }}>SUBTOTAL</td>
          <td style={{ ...td, padding: '8px 10px', textAlign: 'center' }}>
            {inv.lineItems?.reduce((s, i) => s + (+i.quantity || 0), 0) || 0}
          </td>
          <td style={{ ...td, padding: '8px 10px' }}></td>
          <td style={{ ...td, padding: '8px 10px', textAlign: 'right' }}>
            ₹{money(gstRows.reduce((sum, row) => sum + row.amount, 0))}
          </td>
          <td style={{ ...td, padding: '8px 10px', textAlign: 'right', borderRight: 'none' }}>₹{money(inv.totalAmount)}</td>
        </tr>
      </tfoot>
    </table>

    {/* Return Details — shown only when a processed return exists */}
    {returnInfo && returnInfo.items?.length > 0 && (
      <div style={{ margin: '10px 16px', border: '1px solid #fca5a5', borderRadius: '4px', backgroundColor: '#fff5f5' }}>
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
                <td style={{ padding: '5px 12px', textAlign: 'right' }}>₹{money(ri.unitPrice)}</td>
                <td style={{ padding: '5px 12px', textAlign: 'right', color: '#EF4444', fontWeight: '600' }}>
                  -₹{money((+(ri.lineRefundAmount || ((ri.unitPrice || 0) * (ri.quantity || 1) * (1 + derivedTaxRate)))).toFixed(2))}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr style={{ borderTop: '2px solid #fca5a5', background: '#fee2e2' }}>
              <td colSpan={3} style={{ padding: '6px 12px', fontWeight: 'bold', color: '#991B1B' }}>Total Refund</td>
              <td style={{ padding: '6px 12px', textAlign: 'right', fontWeight: 'bold', color: '#EF4444' }}>
                -₹{money(returnInfo.totalRefundAmount || returnInfo.refundAmount)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    )}

    {/* Bank Details + Tax Summary */}
    <div style={{ display: 'flex', borderBottom: LINE }}>
      <div style={{ flex: 1.8, padding: '12px 16px 16px', borderRight: `2px solid ${BLUE}` }}>
        <div style={{ fontSize: '12px', marginBottom: '8px' }}>BANK DETAILS</div>
        <table style={{ fontSize: '11px', borderCollapse: 'collapse' }}>
          <tbody>
            <tr><td style={{ color: '#555', width: '115px', padding: '2px 0' }}>Name:</td><td>{BANK.name}</td></tr>
            <tr><td style={{ color: '#555', padding: '2px 0' }}>IFSC Code:</td><td>{BANK.ifsc}</td></tr>
            <tr><td style={{ color: '#555', padding: '2px 0' }}>Account No:</td><td>{BANK.account}</td></tr>
            <tr><td style={{ color: '#555', padding: '2px 0' }}>Bank:</td><td>{BANK.bank}</td></tr>
          </tbody>
        </table>
      </div>
      <div style={{ flex: 1, padding: '10px 16px 14px' }}>
        <table style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse' }}>
          <tbody>
            <tr><td style={sumLabel}>Taxable Amount</td><td style={sumValue}>₹{money(taxableAmount)}</td></tr>
            {edit?.additionalCharges || chargeRows.map((row, i) => (
              <tr key={`charge-${i}`}><td style={sumLabel}>{row.label}</td><td style={sumValue}>₹{money(row.amount)}</td></tr>
            ))}
            {gstRows.map((row) => (
              <tr key={row.label}><td style={sumLabel}>{row.label}</td><td style={sumValue}>₹{money(row.amount)}</td></tr>
            ))}
            {(edit?.discountAmt || inv.discountAmt > 0) && (
              <tr><td style={sumLabel}>Discount</td><td style={{ ...sumValue, color: 'green' }}>- ₹{edit?.discountAmt || money(inv.discountAmt)}</td></tr>
            )}
            <tr style={{ borderTop: '2px solid #555' }}>
              <td style={{ padding: '6px 0 4px', fontSize: '13.5px' }}>Total Amount</td>
              <td style={{ padding: '6px 0 4px', fontSize: '13.5px', textAlign: 'right' }}>₹{money(inv.totalAmount)}</td>
            </tr>
            {returnInfo && totalRefund > 0 && (
              <>
                <tr><td style={{ ...sumLabel, color: '#EF4444' }}>Return Deduction</td><td style={{ ...sumValue, color: '#EF4444' }}>- ₹{money(totalRefund)}</td></tr>
                <tr style={{ borderTop: '2px solid #555' }}>
                  <td style={{ padding: '6px 0 4px', fontSize: '13.5px' }}>Net Amount</td>
                  <td style={{ padding: '6px 0 4px', fontSize: '13.5px', textAlign: 'right' }}>₹{money(netAfterReturn)}</td>
                </tr>
              </>
            )}
            <tr style={{ borderTop: '1px solid #bbb' }}><td style={sumLabel}>Received Amount</td><td style={sumValue}>₹{edit?.amountPaid || money(inv.amountPaid)}</td></tr>
            <tr style={{ borderTop: '1px solid #bbb' }}>
              <td style={{ padding: '6px 0 4px' }}>Balance Due</td>
              <td style={{ padding: '6px 0 4px', textAlign: 'right' }}>₹{money(inv.status === 'cancelled' ? 0 : Math.max(0, (+inv.totalAmount || 0) - (+inv.amountPaid || 0)))}</td>
            </tr>
            {!isPaid && (!isB2C && inv.dueDate) ? (
              <tr><td style={sumLabel}>Due Date</td><td style={sumValue}>{edit?.dueDate || fmtDt(inv.dueDate)}</td></tr>
            ) : null}
          </tbody>
        </table>
        <div style={{ marginTop: '10px', fontSize: '11px' }}>
          <div style={{ color: '#555', fontStyle: 'italic' }}>Total Amount (in words)</div>
          <div>{numberToWords(+inv.totalAmount || 0)}</div>
        </div>
      </div>  
    </div>

    {/* Footer: terms and conditions (if the invoice has them) + signatory */}
    <div style={{ display: 'flex', justifyContent: edit?.termsAndConditions || inv.termsAndConditions ? 'space-between' : 'flex-end', alignItems: 'flex-start', gap: '24px', padding: '12px 16px 4px' }}>
      {edit?.termsAndConditions || inv.termsAndConditions ? (
        <div style={{ flex: 1, fontSize: '11px' }}>
          <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#000', marginBottom: '4px' }}>TERMS AND CONDITIONS</div>
          <div style={{ color: '#444', whiteSpace: 'pre-line', lineHeight: 1.5 }}>{edit?.termsAndConditions || inv.termsAndConditions}</div>
        </div>
      ) : null}
      <div style={{ textAlign: 'right', flexShrink: 0 }}>
        <div style={{ fontSize: '10.5px', color: '#555', letterSpacing: '0.3px' }}>AUTHORISED SIGNATORY FOR</div>
        <div style={{ fontSize: '12.5px', marginTop: '36px' }}>{SIGNATORY_NAME}</div>
      </div>
    </div>

  </div>
  );
});

InvoiceDocument.displayName = 'InvoiceDocument';

export default InvoiceDocument;
