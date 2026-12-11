import { createElement } from 'react';
import api from '../../services/api';
import InvoiceDocument from './components/InvoiceDocument';

/**
 * Prints invoice HTML in its own window, with the app's styles, so it can be printed or
 * saved as a PDF. Open the window in the click handler itself (browsers block pop-ups
 * opened later) and pass it here once the HTML is ready.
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
<style>${css}*{box-sizing:border-box;}body{margin:0;padding:24px;background:#fff;font-family:Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.invoice-page+.invoice-page{break-before:page;page-break-before:always;margin-top:24px;}
@media print{body{padding:0;}.invoice-page+.invoice-page{margin-top:0;}@page{margin:10mm;size:A4;}}</style>
</head><body>${html}
<script>window.onload=function(){setTimeout(function(){window.print();window.close();},300);};<\/script>
</body></html>`);
  win.document.close();
  return true;
};

const MAX_AT_ONCE = 100;

/**
 * Opens one print window with every invoice in `ids`, each on its own page, laid out
 * exactly as on the invoice's own page. Call it straight from a click (it opens the
 * window first). Resolves to { printed, failed } (ids that could not be loaded).
 */
export const downloadInvoices = async (ids) => {
  if (ids.length > MAX_AT_ONCE) throw new Error(`Select at most ${MAX_AT_ONCE} invoices at a time`);
  const win = window.open('', '_blank', 'width=900,height=750');
  if (!win) throw new Error('Allow pop-ups for this site to download invoices');
  win.document.write('<p style="font-family:Arial,sans-serif;padding:24px;color:#475569">Preparing invoices…</p>');

  try {
    const { renderToStaticMarkup } = await import('react-dom/server'); // only needed here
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
    if (!loaded.length) {
      win.close();
      return { printed: 0, failed };
    }
    const html = loaded.map(({ inv, returnInfo }) => `<div class="invoice-page">${
      renderToStaticMarkup(createElement(InvoiceDocument, { inv, settingsData: settings, returnInfo }))
    }</div>`).join('');
    const title = loaded.length === 1 ? `Invoice ${loaded[0].inv.invoiceNumber}` : `Invoices (${loaded.length})`;
    printHtml(win, title, html);
    return { printed: loaded.length, failed };
  } catch (err) {
    win.close();
    throw err;
  }
};
