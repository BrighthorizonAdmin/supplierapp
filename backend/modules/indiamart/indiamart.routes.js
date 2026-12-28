/**
 * IndiaMART Lead Manager — Push API (webhook).
 *
 * IndiaMART POSTs every new enquiry to:
 *   POST /api/webhooks/indiamart/<INDIAMART_WEBHOOK_SECRET>
 * IndiaMART does not sign its requests, so the secret in the URL is what keeps
 * strangers from creating leads. Without INDIAMART_WEBHOOK_SECRET in .env the
 * endpoint stays switched off.
 *
 * Each enquiry becomes a CRM lead (source "IndiaMART", stage "Raw", not assigned)
 * through the normal crm.service createLead, so lead code, timeline and the
 * "not started" alerts work exactly like a manually created lead.
 * The same enquiry (UNIQUE_QUERY_ID, saved in srcRef) is never created twice.
 */
const crypto = require('crypto');
const express = require('express');
const CrmLead = require('../crm/model/CrmLead.model');
const crmService = require('../crm/crm.service');

const router = express.Router();
const SOURCE = 'IndiaMART';
const SYSTEM_USER = { id: undefined, name: 'IndiaMART' };

// QUERY_TYPE → Medium
const QUERY_TYPES = { W: 'Direct Enquiry', B: 'Buy Lead', P: 'Phone Call (PNS)', BIZ: 'Catalog Enquiry', WA: 'WhatsApp Enquiry' };

const str = (v) => (v === undefined || v === null ? '' : String(v).trim());

const secretOk = (given) => {
  const expected = process.env.INDIAMART_WEBHOOK_SECRET || '';
  if (!expected || !given) return false;
  const a = Buffer.from(String(given));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// IndiaMART sends "2025-01-25 13:06:13" in Indian time (no timezone).
const parseQueryTime = (v) => {
  const s = str(v);
  if (!s) return undefined;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(s);
  const d = m ? new Date(`${m[1]}T${m[2]}+05:30`) : new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

const toLead = (q) => {
  const senderName = str(q.SENDER_NAME);
  const company = str(q.SENDER_COMPANY);
  const product = str(q.QUERY_PRODUCT_NAME) || str(q.QUERY_MCAT_NAME);
  const address = [str(q.SENDER_ADDRESS), str(q.SENDER_PINCODE)].filter(Boolean).join(' - ');

  const notes = [
    str(q.SUBJECT) && `Subject: ${str(q.SUBJECT)}`,
    str(q.QUERY_MESSAGE) && `Message: ${str(q.QUERY_MESSAGE)}`,
    product && `Product: ${product}`,
    str(q.QUERY_MCAT_NAME) && str(q.QUERY_MCAT_NAME) !== product && `Category: ${str(q.QUERY_MCAT_NAME)}`,
    address && `Address: ${address}`,
    str(q.SENDER_COUNTRY_ISO) && `Country: ${str(q.SENDER_COUNTRY_ISO)}`,
    str(q.SENDER_MOBILE_ALT) && `Alternate mobile: ${str(q.SENDER_MOBILE_ALT)}`,
    str(q.SENDER_PHONE) && `Phone: ${str(q.SENDER_PHONE)}`,
    str(q.SENDER_PHONE_ALT) && `Alternate phone: ${str(q.SENDER_PHONE_ALT)}`,
    str(q.SENDER_EMAIL_ALT) && `Alternate email: ${str(q.SENDER_EMAIL_ALT)}`,
    str(q.CALL_DURATION) && `Call duration: ${str(q.CALL_DURATION)} sec`,
    str(q.RECEIVER_MOBILE) && `Received on our number: ${str(q.RECEIVER_MOBILE)}`,
    `IndiaMART query ID: ${str(q.UNIQUE_QUERY_ID)}`,
  ].filter(Boolean).join('\n');

  const email = str(q.SENDER_EMAIL);
  return {
    name: company || senderName || str(q.SENDER_MOBILE) || `IndiaMART enquiry ${str(q.UNIQUE_QUERY_ID)}`,
    contactName: senderName,
    // main number in both: the lead list and the "similar leads" check use phone
    mobile: str(q.SENDER_MOBILE),
    phone: str(q.SENDER_MOBILE) || str(q.SENDER_PHONE) || str(q.SENDER_MOBILE_ALT),
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '',
    city: str(q.SENDER_CITY),
    state: str(q.SENDER_STATE),
    product,
    source: SOURCE,
    medium: QUERY_TYPES[str(q.QUERY_TYPE).toUpperCase()] || str(q.QUERY_TYPE),
    srcRef: str(q.UNIQUE_QUERY_ID),
    receivedAt: parseQueryTime(q.QUERY_TIME),
    notes,
  };
};

// Saves one enquiry; returns 'created' | 'duplicate' | 'skipped'.
const saveEnquiry = async (q) => {
  const queryId = str(q && q.UNIQUE_QUERY_ID);
  if (!queryId) return 'skipped';
  const exists = await CrmLead.exists({ srcRef: queryId, $or: [{ source: SOURCE }, { srcVia: 'IndiaMART integration' }] });
  if (exists) return 'duplicate';
  await crmService.createLead(toLead(q), SYSTEM_USER, { quiet: true, via: 'IndiaMART integration' });
  return 'created';
};

router.post('/indiamart/:secret', async (req, res) => {
  if (!secretOk(req.params.secret)) {
    console.warn('[IndiaMART] Unauthorized webhook call from:', req.ip);
    return res.status(401).json({ CODE: 401, STATUS: 'UNAUTHORIZED' });
  }

  // RESPONSE is one enquiry (object) — accept an array or a bare enquiry too.
  const body = req.body || {};
  const payload = body.RESPONSE !== undefined ? body.RESPONSE : body;
  const enquiries = (Array.isArray(payload) ? payload : [payload]).filter((q) => q && typeof q === 'object');

  // IndiaMART's "verify URL" call has no enquiry in it — just answer OK.
  if (!enquiries.some((q) => q.UNIQUE_QUERY_ID)) {
    return res.status(200).json({ CODE: 200, STATUS: 'SUCCESS' });
  }

  try {
    const result = { created: 0, duplicate: 0, skipped: 0 };
    for (const q of enquiries) result[await saveEnquiry(q)] += 1;
    console.log(`[IndiaMART] Webhook: ${result.created} created, ${result.duplicate} duplicate, ${result.skipped} skipped`);
    return res.status(200).json({ CODE: 200, STATUS: 'SUCCESS' });
  } catch (err) {
    console.error('[IndiaMART] Failed to save enquiry:', err.message);
    return res.status(500).json({ CODE: 500, STATUS: 'FAILED' });
  }
});

module.exports = router;
