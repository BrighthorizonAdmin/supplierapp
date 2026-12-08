/**
 * Delivers one-time codes by email (SMTP) or SMS (Twilio).
 *
 * Each channel switches on only when its credentials are in .env:
 *   Email: SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM
 *   SMS:   SMS_PROVIDER=twilio, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM or TWILIO_MESSAGING_SERVICE_SID
 *
 * Development fallback: when NODE_ENV is not "production" AND OTP_DEV_CONSOLE=true, a channel with no
 * credentials prints the code in the server terminal instead. It is never returned to the browser,
 * and it is always off in production.
 */
const nodemailer = require('nodemailer');

class DeliveryUnavailableError extends Error {}
class DeliveryFailedError extends Error {}

const emailConfigured = () => Boolean(process.env.SMTP_HOST && process.env.MAIL_FROM);
const smsConfigured = () =>
  (process.env.SMS_PROVIDER || '').toLowerCase() === 'twilio' &&
  Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && (process.env.TWILIO_FROM || process.env.TWILIO_MESSAGING_SERVICE_SID));
const devConsole = () => process.env.NODE_ENV !== 'production' && process.env.OTP_DEV_CONSOLE === 'true';

/** Can this channel deliver a code right now (for real, or to the dev console)? */
const canDeliver = channel => (channel === 'email' ? emailConfigured() : smsConfigured()) || devConsole();

const PURPOSE_TEXT = {
  password_reset: 'to reset your Buvvas One password',
  login: 'to finish signing in to Buvvas One',
  mfa_test: 'to confirm that two-step verification works',
};

let transporter = null;
function mailer() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'true', // true for port 465
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

async function sendEmail(to, code, purpose) {
  const why = PURPOSE_TEXT[purpose] || 'to verify your request';
  await mailer().sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject: `${code} is your Buvvas One verification code`,
    text: `Your Buvvas One verification code is ${code}.\n\nUse it ${why}. It expires in 5 minutes and works once.\n\nIf you did not request this, ignore this email and consider changing your password.`,
    html: `<div style="font:14px/1.5 system-ui,sans-serif;color:#222"><p>Your Buvvas One verification code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:8px 0">${code}</p><p>Use it ${why}. It expires in <b>5 minutes</b> and works once.</p><p style="color:#777;font-size:12px">If you did not request this, ignore this email and consider changing your password.</p></div>`,
  });
}

async function sendSms(to, code, purpose) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const base = process.env.TWILIO_API_BASE_URL || 'https://api.twilio.com';
  const body = new URLSearchParams({ To: to, Body: `${code} is your Buvvas One code ${PURPOSE_TEXT[purpose] || ''}. Valid for 5 minutes. Do not share it.` });
  if (process.env.TWILIO_MESSAGING_SERVICE_SID) body.set('MessagingServiceSid', process.env.TWILIO_MESSAGING_SERVICE_SID);
  else body.set('From', process.env.TWILIO_FROM);
  const res = await fetch(`${base}/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Twilio responded ${res.status}: ${detail.slice(0, 300)}`);
  }
}

/**
 * Sends a code. Throws DeliveryUnavailableError if the channel has no provider configured,
 * DeliveryFailedError if the provider rejected the message.
 */
async function deliverCode({ channel, to, code, purpose }) {
  const real = channel === 'email' ? emailConfigured() : smsConfigured();
  if (!real) {
    if (!devConsole()) throw new DeliveryUnavailableError(`${channel} delivery is not configured`);
    console.log(`\n┌─ DEV ONLY · ${channel.toUpperCase()} code (no ${channel === 'email' ? 'SMTP' : 'SMS'} provider configured)\n│  to: ${to}\n│  purpose: ${purpose}\n│  code: ${code}\n└─ never shown in production; set real credentials in .env\n`);
    return { dev: true };
  }
  try {
    if (channel === 'email') await sendEmail(to, code, purpose);
    else await sendSms(to, code, purpose);
    return { dev: false };
  } catch (err) {
    console.error(`[notify] ${channel} delivery failed:`, err.message);
    throw new DeliveryFailedError(err.message);
  }
}

/**
 * Information emails (holiday reminders, announcements). Off unless NOTIFY_EMAIL_ENABLED=true and SMTP is configured,
 * so a development or test database never emails real people by accident. Recipients go in Bcc, 50 per message.
 * Returns { sent, skipped, reason } and never throws for a switched-off channel.
 */
const noticesEnabled = () => process.env.NOTIFY_EMAIL_ENABLED === 'true' && emailConfigured();
async function sendNotice(recipients, subject, text, attachments) {
  const to = [...new Set((recipients || []).filter(Boolean))];
  if (!to.length) return { sent: 0, skipped: 0, reason: 'nobody to notify' };
  if (!noticesEnabled()) return { sent: 0, skipped: to.length, reason: emailConfigured() ? 'NOTIFY_EMAIL_ENABLED is not true on this server' : 'email (SMTP) is not configured' };
  let sent = 0;
  for (let i = 0; i < to.length; i += 50) {
    const bcc = to.slice(i, i + 50);
    try { await mailer().sendMail({ from: process.env.MAIL_FROM, to: process.env.MAIL_FROM, bcc, subject, text, ...(attachments ? { attachments } : {}) }); sent += bcc.length; }
    catch (err) { console.error('[notify] notice email failed:', err.message); return { sent, skipped: to.length - sent, reason: 'the mail server refused the message' }; }
  }
  return { sent, skipped: 0, reason: '' };
}

module.exports = { sendNotice, noticesEnabled, deliverCode, canDeliver, emailConfigured, smsConfigured, devConsole, DeliveryUnavailableError, DeliveryFailedError };
