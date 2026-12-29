/**
 * HR-103 (decided 17 Dec 2026): calendar invites for interview rounds (iCalendar, RFC 5545), for the interviewer and the
 * candidate. The same UID is kept for a round, and SEQUENCE goes up with every reschedule, so calendars update the event
 * in place; a cancelled round sends METHOD:CANCEL. Times are India Standard Time (UTC+05:30, no daylight saving), written
 * in UTC so every calendar app shows the right local time.
 *
 * The invite can always be downloaded in the app (GET /api/recruitment/interviews/:id/invite.ics). It is emailed only when
 * email notices are switched on (SMTP set up and NOTIFY_EMAIL_ENABLED=true, services/notify.js); until then the in-app
 * notice and the download are what people get.
 */
const { sendNotice } = require('./notify');

const MINUTES = 60; // length of the calendar slot
const IST = 330; // minutes ahead of UTC
const company = () => process.env.COMPANY_NAME || 'Bhave Technologies';

const utc = (date, time, plus = 0) => {
  const [y, m, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, h, mi) - IST * 60000 + plus * 60000).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
};
// text values: escape \ ; , and new lines; fold lines over 75 octets
const esc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = line => { const out = []; let rest = line; while (Buffer.byteLength(rest) > 75) { let n = 75; while (Buffer.byteLength(rest.slice(0, n)) > 75) n--; out.push(rest.slice(0, n)); rest = ' ' + rest.slice(n); } out.push(rest); return out.join('\r\n'); };

/** iv: { uid, seq, date, time, mode, round }, cand: { name }, job: { title }, method 'REQUEST' | 'CANCEL' */
function build(iv, cand, job, method = 'REQUEST', { interviewerName = '', note = '' } = {}) {
  const what = `Interview: ${cand.name} for ${job.title} (round ${iv.round})`;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${esc(company())}//HRMS//EN`, 'CALSCALE:GREGORIAN', `METHOD:${method}`,
    'BEGIN:VEVENT', `UID:${iv.uid}`, `SEQUENCE:${iv.seq || 0}`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`,
    `DTSTART:${utc(iv.date, iv.time)}`, `DTEND:${utc(iv.date, iv.time, MINUTES)}`,
    `SUMMARY:${esc(what)}`, `LOCATION:${esc(iv.mode)}`,
    `DESCRIPTION:${esc([`${company()} · ${job.title}`, `Candidate: ${cand.name}`, interviewerName ? `Interviewer: ${interviewerName}` : '', `Mode: ${iv.mode}`, note].filter(Boolean).join('\n'))}`,
    ...(process.env.MAIL_FROM ? [`ORGANIZER;CN=${esc(company())}:mailto:${process.env.MAIL_FROM}`] : []),
    `STATUS:${method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** Emails the invite (or the cancellation) to each address; separate messages so nobody sees the other's address. */
async function send(to, iv, cand, job, method, opts = {}) {
  const ics = build(iv, cand, job, method, opts), when = `${iv.date} ${iv.time} IST`;
  const subject = method === 'CANCEL' ? `Cancelled: interview ${cand.name}, ${job.title}` : `${iv.seq ? 'Updated' : 'Invitation'}: interview ${cand.name}, ${job.title} – ${when}`;
  const text = method === 'CANCEL' ? `The interview (round ${iv.round}) for ${job.title} on ${when} is cancelled.${opts.note ? '\n' + opts.note : ''}`
    : `Interview round ${iv.round} for ${job.title}\nWhen: ${when} (${MINUTES} minutes)\nMode: ${iv.mode}\nCandidate: ${cand.name}${opts.interviewerName ? '\nInterviewer: ' + opts.interviewerName : ''}${opts.note ? '\n' + opts.note : ''}\n\nThe calendar invite is attached.`;
  const out = { sent: 0, skipped: 0, reason: '' };
  for (const addr of [...new Set((to || []).filter(Boolean))]) {
    const r = await sendNotice([addr], subject, text, [{ filename: 'interview.ics', content: ics, contentType: `text/calendar; charset=utf-8; method=${method}` }], { event: 'interview_invite' });
    out.sent += r.sent; out.skipped += r.skipped; out.reason = r.reason || out.reason;
  }
  return out;
}

module.exports = { build, send, MINUTES };
