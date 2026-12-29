/**
 * Delivers one-time codes by email (SMTP) or SMS (Twilio).
 *
 * Each channel switches on only when its credentials are in .env:
 *   Email: the official HR mailbox through services/mail (Microsoft Graph: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET,
 *          MAIL_OFFICIAL_ADDRESS), or the existing SMTP settings (SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM)
 *          when MAIL_FROM is the official address. Every email is recorded in email_logs.
 *   SMS:   SMS_PROVIDER=twilio, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM or TWILIO_MESSAGING_SERVICE_SID
 *
 * Development fallback: when NODE_ENV is not "production" AND OTP_DEV_CONSOLE=true, a channel with no
 * credentials prints the code in the server terminal instead. It is never returned to the browser,
 * and it is always off in production.
 */
const mail = require('./mail');

class DeliveryUnavailableError extends Error {}
class DeliveryFailedError extends Error {}

const emailConfigured = () => mail.officialConfigured();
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

// The code is in the body only, never in the subject: subjects are kept in email_logs and show on lock screens.
async function sendEmail(to, code, purpose) {
  const why = PURPOSE_TEXT[purpose] || 'to verify your request';
  const r = await mail.send({
    event: `otp_${purpose}`,
    to: [to],
    subject: 'Your Buvvas One verification code',
    text: `Your Buvvas One verification code is ${code}.\n\nUse it ${why}. It expires in 5 minutes and works once.\n\nIf you did not request this, ignore this email and consider changing your password.`,
    html: `<div style="font:14px/1.5 system-ui,sans-serif;color:#222"><p>Your Buvvas One verification code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:8px 0">${code}</p><p>Use it ${why}. It expires in <b>5 minutes</b> and works once.</p><p style="color:#777;font-size:12px">If you did not request this, ignore this email and consider changing your password.</p></div>`,
    secret: true, // sent now (up to 3 quick tries), never stored, never queued
  });
  if (r.status !== 'accepted') throw Object.assign(new Error(r.reason || 'the official mailbox did not accept the email'), { skipped: r.status === 'skipped' });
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
    if (err.skipped && devConsole()) {
      console.log(`\n┌─ DEV ONLY · EMAIL code (not emailed: ${err.message})\n│  to: ${to}\n│  purpose: ${purpose}\n│  code: ${code}\n└─`);
      return { dev: true };
    }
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
/** meta: { event (services/mail/events.js key, default notice), composedBy: { user, name } } */
async function sendNotice(recipients, subject, text, attachments, meta = {}) {
  const to = [...new Set((recipients || []).filter(Boolean))];
  if (!to.length) return { sent: 0, skipped: 0, reason: 'nobody to notify' };
  if (!noticesEnabled()) return { sent: 0, skipped: to.length, reason: emailConfigured() ? 'NOTIFY_EMAIL_ENABLED is not true on this server' : 'email is not configured' };
  let sent = 0, queued = 0, reason = '';
  for (let i = 0; i < to.length; i += 50) {
    const bcc = to.slice(i, i + 50);
    // the same notice to the same people within 10 minutes goes once (e.g. "email it" clicked twice)
    const dedupeKey = meta.dedupeKey || require('crypto').createHash('sha1').update(`${meta.event || 'notice'}|${subject}|${text}`).digest('base64url');
    const r = await mail.send({ event: meta.event || 'notice', bcc, subject, text, attachments, composedBy: meta.composedBy, dedupeKey });
    if (r.status === 'queued') queued += r.recipients;
    if (r.status === 'accepted' || r.status === 'queued') { sent += r.recipients; if (r.recipients < bcc.length) reason = reason || r.reason; } else reason = reason || r.reason;
  }
  return { sent, queued, skipped: to.length - sent, reason }; // sent includes queued (waiting for a retry)
}

module.exports = { sendNotice, noticesEnabled, deliverCode, canDeliver, emailConfigured, smsConfigured, devConsole, DeliveryUnavailableError, DeliveryFailedError };
