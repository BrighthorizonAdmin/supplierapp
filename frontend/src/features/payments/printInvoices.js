import { createElement } from 'react';
import { format } from 'date-fns';
import api from '../../services/api';
import InvoiceDocument from './components/InvoiceDocument';

// The invoice is laid out at this width and scaled onto an A4 page with margins,
// so it prints / downloads at the same size as the reference layout instead of
// stretching edge to edge.
const DOC_WIDTH_PX = 900;
const PAGE_W_MM = 210;
const PAGE_H_MM = 297;
const MARGIN_MM = 10;
const CONTENT_W_MM = PAGE_W_MM - MARGIN_MM * 2;
const CONTENT_H_MM = PAGE_H_MM - MARGIN_MM * 2;
// 1mm = 96/25.4 CSS px: scale that fits DOC_WIDTH_PX into the printable width
const PRINT_ZOOM = ((CONTENT_W_MM * 96) / 25.4 / DOC_WIDTH_PX).toFixed(4);

/**
 * Prints invoice HTML in its own window, with the app's styles, so it can be printed or
 * saved as a PDF. Open the window in the click handler itself (browsers block pop-ups
 * opened later) and pass it here once the HTML is ready. Wrap each invoice in
 * <div class="invoice-page">.
 */
export const printHtml = (win, title, html) => {
  if (!win) return false;
  let css = '';
  try {
    Array.from(document.styleSheets).forEach((sheet) => {
      try { Array.from(sheet.cssRules || []).forEach((rule) => { css += `${rule.cssText}\n`; }); } catch (_) { /* other origin */ }
    });
  } catch (_) { /* ignore */ }
  const safeTitle = String(title).replace(/[<&]/g, '');
  win.document.open();
  win.document.write(`<!DOCTYPE html>
<html><head><meta charset="utf-8"/>
<title>${safeTitle}</title>
<style>${css}*{box-sizing:border-box;}body{margin:0;padding:24px;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.invoice-page{width:${DOC_WIDTH_PX}px;margin:0 auto;}
.invoice-page+.invoice-page{break-before:page;page-break-before:always;margin-top:24px;}
.invoice-page tr{break-inside:avoid;page-break-inside:avoid;}
@media print{body{padding:0;}.invoice-page{zoom:${PRINT_ZOOM};margin:0;}.invoice-page+.invoice-page{margin-top:0;}@page{margin:${MARGIN_MM}mm;size:A4;}}</style>
</head><body>${html}
<script>window.onload=function(){setTimeout(function(){window.print();window.close();},300);};<\/script>
</body></html>`);
  win.document.close();
  return true;
};

const safeFileName = (name) => String(name || 'Invoice').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Invoice';

const saveBlob = (blob, fileName) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

/**
 * Renders one invoice to an A4 PDF (Blob). Long invoices run over several pages;
 * pages break between table rows / sections, never through one.
 */
const renderInvoicePdf = async ({ inv, settings, returnInfo }) => {
  const [{ renderToStaticMarkup }, { default: html2canvas }, { jsPDF }] = await Promise.all([
    import('react-dom/server'), import('html2canvas'), import('jspdf'),
  ]);

  const host = document.createElement('div');
  host.style.cssText = `position:absolute;left:-10000px;top:0;width:${DOC_WIDTH_PX}px;background:#fff;`;
  host.innerHTML = renderToStaticMarkup(createElement(InvoiceDocument, { inv, settingsData: settings, returnInfo, forPdf: true }));
  document.body.appendChild(host);
  try {
    if (document.fonts?.ready) await document.fonts.ready;
    const root = host.firstElementChild;
    const canvas = await html2canvas(root, {
      scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: DOC_WIDTH_PX + 200,
      // Tailwind's preflight makes <img> display:block, which breaks html2canvas's
      // baseline measurement (it uses an inline img) and draws every line of text
      // a few px too low — out of its badges, chips and rows. Undo it in the clone.
      onclone: (doc) => {
        const style = doc.createElement('style');
        style.textContent = 'img{display:inline-block !important;}';
        doc.head.appendChild(style);
      },
    });

    // Safe places to break a page: the bottom of each table row and each section
    const rootTop = root.getBoundingClientRect().top;
    const pxRatio = canvas.width / root.offsetWidth;
    const breaks = [...root.querySelectorAll('tr'), ...root.children]
      .map((el) => Math.round((el.getBoundingClientRect().bottom - rootTop) * pxRatio))
      .sort((a, b) => a - b);

    const pageHeightPx = Math.floor((CONTENT_H_MM / CONTENT_W_MM) * canvas.width);
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    let start = 0;
    let first = true;
    while (start < canvas.height - 1) {
      let end = Math.min(canvas.height, start + pageHeightPx);
      if (end < canvas.height) {
        const fit = breaks.filter((b) => b > start + pageHeightPx * 0.3 && b <= end).pop();
        if (fit) end = fit;
      }
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = end - start;
      const ctx = slice.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, start, canvas.width, slice.height, 0, 0, canvas.width, slice.height);
      if (!first) pdf.addPage();
      pdf.addImage(slice.toDataURL('image/jpeg', 0.95), 'JPEG', MARGIN_MM, MARGIN_MM, CONTENT_W_MM, (slice.height * CONTENT_W_MM) / canvas.width);
      first = false;
      start = end;
    }
    return pdf.output('blob');
  } finally {
    host.remove();
  }
};

/** Downloads one invoice as "<invoice number>.pdf". */
export const downloadInvoicePdf = async ({ inv, settings, returnInfo = null }) => {
  const blob = await renderInvoicePdf({ inv, settings, returnInfo });
  saveBlob(blob, `${safeFileName(inv.invoiceNumber)}.pdf`);
};

const MAX_AT_ONCE = 100;

/**
 * Downloads the invoices in `ids`, laid out exactly as on the invoice's own page:
 * one invoice → "<invoice number>.pdf", several → a ZIP holding one
 * "<invoice number>.pdf" per invoice. Resolves to { printed, failed } (ids that
 * could not be loaded).
 */
export const downloadInvoices = async (ids) => {
  if (ids.length > MAX_AT_ONCE) throw new Error(`Select at most ${MAX_AT_ONCE} invoices at a time`);

  const settings = await api.get('/settings').then(({ data }) => data.data || {}).catch(() => ({}));
  const failed = [];
  const results = await Promise.all(ids.map(async (id) => {
    try {
      const { data } = await api.get(`/invoices/${id}`);
      const inv = data.data;
      // Same as the invoice page: a processed return is shown on order invoices
      const orderId = inv.orderId && (inv.orderId._id || inv.orderId);
      const returnInfo = orderId
        ? await api.get(`/returns?orderId=${orderId}`)
          .then(({ data: r }) => (r.data || []).find((x) => ['refunded', 'REFUND_PROCESSED'].includes(x.status)) || null)
          .catch(() => null)
        : null;
      return { inv, returnInfo };
    } catch (_) {
      failed.push(id);
      return null;
    }
  }));
  const loaded = results.filter(Boolean);
  if (!loaded.length) return { printed: 0, failed };

  if (loaded.length === 1) {
    await downloadInvoicePdf({ ...loaded[0], settings });
    return { printed: 1, failed };
  }

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const used = new Set();
  // One at a time: each render holds a full-page canvas in memory
  for (const { inv, returnInfo } of loaded) {
    const base = safeFileName(inv.invoiceNumber);
    let name = `${base}.pdf`;
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${base} (${n}).pdf`;
    used.add(name.toLowerCase());
    zip.file(name, await renderInvoicePdf({ inv, settings, returnInfo }));
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  saveBlob(blob, `Invoices_${format(new Date(), 'yyyy-MM-dd_HHmm')}.zip`);
  return { printed: loaded.length, failed };
};
