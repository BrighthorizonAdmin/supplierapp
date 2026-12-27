// Buvvas CRM — sending from "Contact from the app": formal email wording and the links that open
// WhatsApp, the SMS app and the mail app already filled in. Used by the lead and the opportunity screens.

// phone in international form for wa.me / sms: (10-digit Indian numbers get 91 in front)
export const intlPhone = (p) => {
  let d = String(p || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d;
};
export const phoneOk = (p) => { const d = intlPhone(p); return d.length >= 11 && d.length <= 15; };

export const waLink = (phone, text) => `https://wa.me/${intlPhone(phone)}?text=${encodeURIComponent(text)}`;
export const smsLink = (phone, text) => `sms:+${intlPhone(phone)}?body=${encodeURIComponent(text)}`;
export const mailLink = ({ to, cc, subject, body }) => {
  const q = [cc && `cc=${encodeURIComponent(cc)}`, `subject=${encodeURIComponent(subject || '')}`, `body=${encodeURIComponent(body || '')}`].filter(Boolean).join('&');
  return `mailto:${encodeURIComponent(to || '')}?${q}`;
};
export const openOut = (url) => { const w = window.open(url, url.startsWith('http') ? '_blank' : '_self', 'noopener'); return w !== undefined; };

export const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/;
export const ccBad = (cc) => String(cc || '').split(/[,;\s]+/).filter(Boolean).find((x) => !EMAIL_RE.test(x)) || '';

/* ── formal email ── */
const greet = (name) => `Dear ${String(name || '').trim() || 'Sir/Madam'},`;
const sign = (me) => `\n\nShould you require any further information, please do not hesitate to contact me.\n\nYours sincerely,\n${me || 'Buvvas Sales Team'}\nBuvvas`;
const about = (r) => (r ? ` regarding ${r}` : '');

// [subject, middle of the letter]; {req} = requirement / product, {biz} = business name
export const MAIL_TPL = {
  'Reply to enquiry': ['Your enquiry{reqS} – Buvvas', 'Greetings from Buvvas.\n\nThank you for your enquiry{req}. We would be glad to understand your requirement in detail and suggest the solution that suits {biz} best.\n\nKindly let me know a convenient day and time for a short call.'],
  'Product catalogue and prices': ['Buvvas product catalogue and prices', 'Greetings from Buvvas.\n\nThank you for your interest in our products. Please find attached our product catalogue with GST-inclusive prices for your reference.\n\nI would be happy to arrange a demonstration at your premises at a time convenient to you.'],
  'Demo confirmation': ['Confirmation of your product demonstration – Buvvas', 'Greetings from Buvvas.\n\nThis is to confirm the product demonstration at your premises on the agreed date and time. Our executive will reach on time and walk you through the solution.\n\nKindly let me know if you would like to reschedule.'],
  'Demo follow-up': ['Following up on the product demonstration – Buvvas', 'Thank you for your time during the product demonstration.\n\nAs discussed, I am sharing a brief summary along with the next steps. Kindly let me know if you have any questions or need any clarification.'],
  'Quotation sent': ['Quotation for {biz} – Buvvas', 'Greetings from Buvvas.\n\nPlease find attached our quotation as per your requirement. It includes installation and one year of onsite warranty.\n\nWe look forward to your confirmation.'],
  'Missed call follow-up': ['Regarding your enquiry – Buvvas', 'Greetings from Buvvas.\n\nWe tried reaching you over the phone regarding your enquiry but could not connect. Kindly reply with a convenient day and time, and I will call you back.'],
  'Payment reminder': ['Payment reminder – Buvvas', 'This is a gentle reminder that the payment against our invoice is now due. We request you to kindly arrange the payment at the earliest.\n\nPlease ignore this email if the payment has already been made.'],
};

// fills a template (or the plain letter when key is empty) for this record
export const formalMail = (key, { name, biz, req, me }) => {
  const [s, mid] = MAIL_TPL[key] || ['Your enquiry{reqS} – Buvvas', 'Greetings from Buvvas.\n\nThank you for your enquiry{req}.\n\n'];
  const f = (t) => t.replace(/\{reqS\}/g, req ? `: ${req}` : '').replace(/\{req\}/g, about(req)).replace(/\{biz\}/g, biz || 'your business');
  return { subject: f(s), body: `${greet(name)}\n\n${f(mid)}${sign(me)}` };
};
