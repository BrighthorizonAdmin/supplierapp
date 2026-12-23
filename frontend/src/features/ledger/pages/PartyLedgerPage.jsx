// Party Ledger — customer-wise statement built from Sales Invoices:
// invoices (debit), payments received with the invoice and later payment
// adjustments (credit), running balance. Read only; the order-based Ledger
// page is unchanged.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { Search, Printer, Download, BookOpen } from 'lucide-react';
import api from '../../../services/api';

const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtD = (d) => { try { return format(new Date(d), 'dd MMM yyyy'); } catch (_) { return '—'; } };
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export default function PartyLedgerPage() {
  const navigate = useNavigate();
  const [parties, setParties] = useState([]);
  const [loadingParties, setLoadingParties] = useState(true);
  const [q, setQ] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [sel, setSel] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [stmt, setStmt] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoadingParties(true);
    api.get('/invoices/statement/parties')
      .then(({ data }) => setParties(data?.data || []))
      .catch((e) => toast.error(e?.response?.data?.message || 'Could not load parties'))
      .finally(() => setLoadingParties(false));
  }, []);

  useEffect(() => {
    if (!sel) { setStmt(null); return; }
    if (from && to && from > to) { toast.error('From date is after To date'); return; }
    setLoading(true);
    api.get('/invoices/statement', { params: { key: sel, from: from || undefined, to: to || undefined } })
      .then(({ data }) => setStmt(data?.data || null))
      .catch((e) => { setStmt(null); toast.error(e?.response?.data?.message || 'Could not load the statement'); })
      .finally(() => setLoading(false));
  }, [sel, from, to]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return parties.filter((p) => (!dueOnly || p.balance > 0.009)
      && (!t || `${p.partyName} ${p.partyPhone}`.toLowerCase().includes(t)));
  }, [parties, q, dueOnly]);

  const totalDue = useMemo(() => parties.reduce((s, p) => s + Math.max(0, p.balance), 0), [parties]);

  const exportCsv = () => {
    if (!stmt) return;
    const lines = [
      ['Party', stmt.party.name], ['Phone', stmt.party.phone], ['GSTIN', stmt.party.gstin],
      ['Period', `${from || 'Start'} to ${to || 'Today'}`], [],
      ['Date', 'Particulars', 'Invoice', 'Details', 'Debit', 'Credit', 'Balance'],
      ['', 'Opening balance', '', '', '', '', stmt.opening],
      ...stmt.rows.map((r) => [fmtD(r.date), r.label, r.invoiceNumber, r.details, r.debit || '', r.credit || '', r.balance]),
      ['', 'Total', '', '', stmt.totals.debit, stmt.totals.credit, ''],
      ['', 'Closing balance', '', '', '', '', stmt.closing],
    ];
    const blob = new Blob([`\ufeff${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Ledger-${String(stmt.party.name).replace(/[^\w-]+/g, '_')}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };

  const printStmt = () => {
    if (!stmt) return;
    const w = window.open('', '_blank', 'width=1000,height=750');
    if (!w) return;
    const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const rows = stmt.rows.map((r) => `<tr><td>${fmtD(r.date)}</td><td>${esc(r.label)}</td><td>${esc(r.invoiceNumber)}</td><td>${esc(r.details)}</td><td class="n">${r.debit ? inr(r.debit) : ''}</td><td class="n">${r.credit ? inr(r.credit) : ''}</td><td class="n">${inr(r.balance)}</td></tr>`).join('');
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Ledger - ${esc(stmt.party.name)}</title>
<style>body{font-family:Arial,sans-serif;font-size:12px;padding:24px;color:#222}h2{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #ccc;padding:6px 8px;text-align:left}th{background:#f3f4f6}.n{text-align:right;white-space:nowrap}.b{font-weight:bold}</style></head><body>
<h2>Party Ledger — ${esc(stmt.party.name)}</h2><div>${esc(stmt.party.phone)} ${stmt.party.gstin ? ` · GSTIN ${esc(stmt.party.gstin)}` : ''}</div>
<div>Period: ${from ? fmtD(from) : 'Start'} to ${to ? fmtD(to) : fmtD(new Date())}</div>
<table><thead><tr><th>Date</th><th>Particulars</th><th>Invoice</th><th>Details</th><th class="n">Debit</th><th class="n">Credit</th><th class="n">Balance</th></tr></thead><tbody>
<tr><td></td><td class="b">Opening balance</td><td></td><td></td><td></td><td></td><td class="n">${inr(stmt.opening)}</td></tr>${rows}
<tr class="b"><td></td><td>Total</td><td></td><td></td><td class="n">${inr(stmt.totals.debit)}</td><td class="n">${inr(stmt.totals.credit)}</td><td></td></tr>
<tr class="b"><td></td><td>Closing balance (due)</td><td></td><td></td><td></td><td></td><td class="n">${inr(stmt.closing)}</td></tr></tbody></table>
<script>window.onload=function(){setTimeout(function(){window.print();},300);};<\/script></body></html>`);
    w.document.close();
  };

  const box = 'rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';
  return (
    <div className="space-y-4" id="pl-page">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-800 flex items-center gap-2"><BookOpen size={20} /> Party Ledger</h1>
          <p className="text-sm text-slate-500">Customer-wise statement from Sales Invoices: invoices, payments, adjustments and balance.</p>
        </div>
        <div className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">Total due from all parties: <b>{inr(totalDue)}</b></div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        {/* Parties */}
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="space-y-2 border-b p-3">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
              <input id="pl-search" className={`${box} w-full pl-8`} placeholder="Search party or phone" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input id="pl-due" type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} /> Only parties with balance due
            </label>
          </div>
          <div className="max-h-[65vh] overflow-y-auto" id="pl-parties">
            {loadingParties && <div className="p-4 text-sm text-slate-400">Loading…</div>}
            {!loadingParties && !shown.length && <div className="p-4 text-sm text-slate-400">No parties found.</div>}
            {shown.map((p) => (
              <button key={p.key} onClick={() => setSel(p.key)} data-key={p.key}
                className={`flex w-full items-center justify-between gap-2 border-b px-3 py-2.5 text-left text-sm hover:bg-slate-50 ${sel === p.key ? 'bg-blue-50' : ''}`}>
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-800">{p.partyName || '—'}</div>
                  <div className="text-xs text-slate-500">{p.type} · {p.invoices} invoice{p.invoices === 1 ? '' : 's'}{p.partyPhone ? ` · ${p.partyPhone}` : ''}</div>
                </div>
                <div className={`whitespace-nowrap text-right text-sm font-semibold ${p.balance > 0.009 ? 'text-red-600' : 'text-green-700'}`}>
                  {p.balance > 0.009 ? inr(p.balance) : 'Settled'}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Statement */}
        <div className="rounded-xl border border-slate-200 bg-white">
          {!sel && <div className="p-10 text-center text-sm text-slate-400">Choose a party on the left to see their ledger.</div>}
          {sel && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3 border-b p-4">
                <div>
                  <div className="text-lg font-semibold text-slate-800">{stmt?.party?.name || '…'}</div>
                  <div className="text-xs text-slate-500">{[stmt?.party?.phone, stmt?.party?.gstin && `GSTIN ${stmt.party.gstin}`].filter(Boolean).join(' · ')}</div>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div><div className="text-xs text-slate-500">From</div><input id="pl-from" type="date" className={box} value={from} onChange={(e) => setFrom(e.target.value)} /></div>
                  <div><div className="text-xs text-slate-500">To</div><input id="pl-to" type="date" className={box} value={to} onChange={(e) => setTo(e.target.value)} /></div>
                  <button onClick={exportCsv} disabled={!stmt} className="btn-outline flex items-center gap-1.5 disabled:opacity-60"><Download size={14} /> Excel</button>
                  <button onClick={printStmt} disabled={!stmt} className="btn-primary flex items-center gap-1.5 disabled:opacity-60"><Printer size={14} /> Print</button>
                </div>
              </div>
              {loading && <div className="p-6 text-sm text-slate-400">Loading…</div>}
              {!loading && stmt && (
                <div className="overflow-x-auto">
                  <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4" id="pl-summary">
                    {[['Opening', stmt.opening], ['Invoiced', stmt.totals.debit], ['Received', stmt.totals.credit], ['Balance due', stmt.closing]].map(([l, v]) => (
                      <div key={l} className="rounded-lg bg-slate-50 p-3">
                        <div className="text-xs text-slate-500">{l}</div>
                        <div className={`font-semibold ${l === 'Balance due' && v > 0.009 ? 'text-red-600' : 'text-slate-800'}`}>{inr(v)}</div>
                      </div>
                    ))}
                  </div>
                  <table className="w-full text-sm" id="pl-table">
                    <thead><tr className="bg-slate-50 text-left text-xs text-slate-500">
                      <th className="px-4 py-2">Date</th><th className="px-4 py-2">Particulars</th><th className="px-4 py-2">Invoice</th>
                      <th className="px-4 py-2">Details</th><th className="px-4 py-2 text-right">Debit</th><th className="px-4 py-2 text-right">Credit</th><th className="px-4 py-2 text-right">Balance</th>
                    </tr></thead>
                    <tbody>
                      <tr className="border-t font-medium"><td className="px-4 py-2" /><td className="px-4 py-2">Opening balance</td><td /><td /><td /><td /><td className="px-4 py-2 text-right">{inr(stmt.opening)}</td></tr>
                      {stmt.rows.map((r, i) => (
                        <tr key={i} className="border-t">
                          <td className="px-4 py-2 whitespace-nowrap">{fmtD(r.date)}</td>
                          <td className="px-4 py-2">{r.label}</td>
                          <td className="px-4 py-2"><button className="text-blue-600 hover:underline" onClick={() => navigate(`/invoices/${r.invoiceId}`)}>{r.invoiceNumber}</button></td>
                          <td className="px-4 py-2 text-slate-500">{r.details || ''}</td>
                          <td className="px-4 py-2 text-right whitespace-nowrap">{r.debit ? inr(r.debit) : ''}</td>
                          <td className="px-4 py-2 text-right whitespace-nowrap text-green-700">{r.credit ? inr(r.credit) : ''}</td>
                          <td className="px-4 py-2 text-right whitespace-nowrap">{inr(r.balance)}</td>
                        </tr>
                      ))}
                      <tr className="border-t bg-slate-50 font-semibold">
                        <td className="px-4 py-2" /><td className="px-4 py-2">Closing balance (due)</td><td /><td />
                        <td className="px-4 py-2 text-right">{inr(stmt.totals.debit)}</td><td className="px-4 py-2 text-right">{inr(stmt.totals.credit)}</td>
                        <td className={`px-4 py-2 text-right ${stmt.closing > 0.009 ? 'text-red-600' : ''}`}>{inr(stmt.closing)}</td>
                      </tr>
                    </tbody>
                  </table>
                  {!stmt.rows.length && <div className="p-4 text-sm text-slate-400">No entries in this period.</div>}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
