/**
 * Buvvas CRM — email from the "Contact from the app" panel (lead and opportunity).
 * Uses the same SMTP_* settings as the rest of the app (utils/mailer.js, ledger.mailer.js).
 * When SMTP is not set up the email is not sent from the server: the screen then opens it in the
 * user's own mail app, already filled in, and the timeline says so.
 */
const nodemailer = require('nodemailer');
const { AppError } = require('../../middlewares/error.middleware');

const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/;
const escH = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let tr = null;
const transporter = () => tr || (tr = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.office365.com',
  port: Number(process.env.SMTP_PORT) || 587,
  secure: false,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
}));

// checks the fields an email needs; returns the clean values or throws a 400 with a plain message
const checkMail = (rec, body) => {
  const to = String(rec.email || '').trim();
  if (!to) throw new AppError('This record has no email address yet. Add it in the Contact section first.', 400);
  if (!EMAIL.test(to)) throw new AppError(`The email address on this record (${to}) is not valid. Correct it in the Contact section.`, 400);
  const subject = String(body.subject || '').trim().slice(0, 200);
  if (!subject) throw new AppError('Write the email subject', 400);
  const text = String(body.text || '').trim().slice(0, 5000);
  if (!text) throw new AppError('Write the email message', 400);
  const cc = String(body.cc || '').split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  const bad = cc.find((x) => !EMAIL.test(x));
  if (bad) throw new AppError(`Cc: "${bad}" is not a valid email address`, 400);
  return { to, cc, subject, text };
};

// { sent: true } or { sent: false, reason }. Never throws.
const sendMail = async ({ to, cc, subject, text, fromName }) => {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) return { sent: false, reason: 'the email server is not set up' };
  const fromEmail = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1f2937;max-width:640px">${escH(text).replace(/\n/g, '<br>')}</div>`;
  try {
    await transporter().sendMail({ from: `"${fromName || process.env.SMTP_FROM_NAME || 'Buvvas'}" <${fromEmail}>`, to, cc: cc.length ? cc : undefined, subject, text, html });
    return { sent: true };
  } catch (e) {
    console.error('[crm.mail] send failed:', e.message);
    return { sent: false, reason: 'the email server refused it' };
  }
};

module.exports = { checkMail, sendMail, EMAIL };
