// Public offer page (#/offer/:token): the candidate reads their offer, accepts or declines it, and can print it or save it as
// PDF. No sign-in: the random token in the link is the key (GET/POST /api/public/offers/:token). Accepting starts onboarding.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { publicOffersApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { saveResponse } from '../../utils/docs.js';

const inr = n => '₹' + Math.round(Number(n || 0)).toLocaleString('en-IN');
const fmt = iso => (iso ? new Date(String(iso).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

export default function OfferPage() {
  const { token } = useParams();
  const [d, setD] = useState({ loading: true }), [busy, setBusy] = useState(false), [msg, setMsg] = useState(null), [declining, setDeclining] = useState(false), [reason, setReason] = useState('');
  useEffect(() => { publicOffersApi.get(token).then(r => setD({ o: r.item })).catch(err => setD({ error: errorText(err) })); }, [token]);
  const decide = accept => {
    setBusy(true); setMsg(null);
    (accept ? publicOffersApi.accept(token) : publicOffersApi.decline(token, reason)).then(r => { setMsg({ ok: r.message }); if (r.item) setD({ o: r.item }); setDeclining(false); })
      .catch(err => setMsg({ bad: errorText(err) })).finally(() => setBusy(false));
  };
  const o = d.o;
  return (
    <div className="min-h-full bg-[rgb(var(--fill))] py-8 px-4">
      <div className="max-w-2xl mx-auto panel p-7 print:shadow-none">
        {d.loading ? <p className="text-[13px] text-muted" role="status">Loading your offer…</p> : d.error ? <p className="text-[13px] x-bad">{d.error}</p> : <>
          <div className="text-[12px] font-semibold uppercase tracking-[.08em] text-acc">{o.company}</div>
          <h1 className="font-display text-[22px] font-semibold mt-1">Offer of employment</h1>
          <p className="text-[13.5px] mt-4">Dear {o.name},</p>
          {o.type === 'Intern'
            ? <p className="text-[13.5px] mt-2">We are pleased to offer you a <b>{o.months}-month internship</b> as <b>{o.role}</b> in our {o.department} team at {o.location}, from <b>{fmt(o.joiningDate)}</b> to <b>{fmt(o.endDate)}</b>, with a stipend of <b>{inr(o.stipend)} per month</b>{o.confirmedPay ? <> and <b>{inr(o.confirmedPay)} per month</b> if you are confirmed afterwards</> : null}.</p>
            : o.type === 'Part-time'
              ? <p className="text-[13.5px] mt-2">We are pleased to offer you the part-time position of <b>{o.role}</b> in our {o.department} team at {o.location}, <b>{o.hoursPerWeek} hours a week</b> for <b>{inr(o.monthlyPay)} per month</b>, joining on <b>{fmt(o.joiningDate)}</b>.</p>
              : <p className="text-[13.5px] mt-2">We are pleased to offer you the position of <b>{o.role}</b> in our {o.department} team at {o.location}, with an annual cost to company of <b>{inr(o.ctc)}</b>, joining on <b>{fmt(o.joiningDate)}</b>.</p>}
          <p className="text-[13.5px] mt-2">The full terms are in your offer letter (<button type="button" data-offer-letter className="text-acc underline" onClick={() => publicOffersApi.letter(token).then(r => saveResponse(r, 'Offer-letter.pdf')).catch(err => setMsg({ bad: errorText(err) }))}>download the PDF</button>). Please confirm your decision below{o.status === 'Sent' && o.expires ? ` by ${fmt(o.expires)}` : ''}.</p>
          <div className="mt-5 rounded-[10px] bg-[rgb(var(--fill))] p-3 text-[13px]" data-offer-status={o.status}>Status: <b>{o.status === 'Sent' ? 'Waiting for your answer' : o.status}</b></div>
          {msg ? <p className={`mt-3 text-[13px] ${msg.ok ? 'x-good' : 'x-bad'}`} role="status">{msg.ok || msg.bad}</p> : null}
          {o.status === 'Sent' ? (declining
            ? <div className="mt-4"><label className="block text-[12px] font-medium mb-1">Reason (optional)</label><textarea className="field !h-auto py-2" rows={3} maxLength={300} value={reason} onChange={ev => setReason(ev.target.value)} />
              <div className="flex gap-2 justify-end mt-3"><button type="button" className="btn btn-s" disabled={busy} onClick={() => setDeclining(false)}>Back</button><button type="button" className="btn btn-p" disabled={busy} onClick={() => decide(false)}>Decline the offer</button></div></div>
            : <div className="flex flex-wrap gap-2 justify-end mt-5 print:hidden"><button type="button" className="btn btn-s" onClick={() => window.print()}>Print or save as PDF</button><button type="button" className="btn btn-s" disabled={busy} onClick={() => setDeclining(true)}>Decline</button><button type="button" className="btn btn-p" disabled={busy} onClick={() => decide(true)}>{busy ? 'Sending…' : 'Accept the offer'}</button></div>)
            : <div className="flex justify-end mt-5 print:hidden"><button type="button" className="btn btn-s" onClick={() => window.print()}>Print or save as PDF</button></div>}
        </>}
      </div>
    </div>
  );
}
