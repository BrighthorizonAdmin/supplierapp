/**
 * WhatsApp Cloud API (Meta) — webhook → CRM leads.
 *
 *   GET  /api/webhooks/meta/whatsapp   Meta's "Verify and save" check (hub.verify_token = WHATSAPP_VERIFY_TOKEN)
 *   POST /api/webhooks/meta/whatsapp   incoming messages, signed by Meta with the App Secret (META_APP_SECRET)
 *
 * Without META_APP_SECRET / WHATSAPP_VERIFY_TOKEN in .env the endpoint stays switched off.
 * This router reads the raw body itself (the signature is over the exact bytes), so it is mounted
 * in server.js before the global JSON parser. It does not touch any other route.
 *
 * Each message from a customer:
 *   - number with an open lead (not lost, archived or converted) → message added to that lead's timeline
 *   - new number → new CRM lead (source "WhatsApp", stage "Raw", not assigned) through crm.service createLead,
 *     so lead code, timeline and the "not started" alerts work like a manually created lead
 *   - message from a click-to-WhatsApp ad → ad headline saved as Campaign, medium "Click-to-WhatsApp Ad"
 * The same message (Meta message ID) is never handled twice. Delivery/read statuses and reactions are ignored.
 */
const crypto = require('crypto');
const express = require('express');
const CrmLead = require('../crm/model/CrmLead.model');
const CrmMaster = require('../crm/model/CrmMaster.model');
const crmService = require('../crm/crm.service');
const MetaWebhookEvent = require('./model/MetaWebhookEvent.model');

const router = express.Router();
const SOURCE = 'WhatsApp';
const SYSTEM_USER = { id: undefined, name: 'WhatsApp' };

const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const digits = (v) => str(v).replace(/\D/g, '');

const sameText = (given, expected) => {
  if (!expected || !given) return false;
  const a = Buffer.from(String(given));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// Meta signs the raw body: X-Hub-Signature-256: sha256=<HMAC-SHA256(body, App Secret)>
const signatureOk = (raw, header) => {
  const secret = process.env.META_APP_SECRET || '';
  if (!secret || !header) return false;
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;
  return sameText(header, expected);
};

// Readable text for every message type
const messageText = (m) => {
  switch (m.type) {
    case 'text': return str(m.text && m.text.body);
    case 'button': return str(m.button && m.button.text);
    case 'interactive': {
      const i = m.interactive || {};
      return str((i.button_reply && i.button_reply.title) || (i.list_reply && i.list_reply.title) || (i.nfm_reply && i.nfm_reply.body)) || '[Form reply]';
    }
    case 'image': case 'video': case 'document': case 'sticker': case 'audio': {
      const media = m[m.type] || {};
      const label = `[${m.type[0].toUpperCase()}${m.type.slice(1)}${media.filename ? `: ${str(media.filename)}` : ''}]`;
      return [label, str(media.caption)].filter(Boolean).join(' ');
    }
    case 'location': {
      const l = m.location || {};
      return `[Location] ${[str(l.name), str(l.address), l.latitude && `${l.latitude}, ${l.longitude}`].filter(Boolean).join(' · ')}`;
    }
    case 'contacts': return `[Contact card] ${(m.contacts || []).map((c) => str(c.name && c.name.formatted_name)).filter(Boolean).join(', ')}`;
    case 'order': return '[Order from the WhatsApp catalog]';
    default: return `[${str(m.type) || 'Message'}]`;
  }
};

const adLines = (ref) => (ref ? [
  str(ref.headline) && `Ad headline: ${str(ref.headline)}`,
  str(ref.body) && `Ad text: ${str(ref.body)}`,
  str(ref.source_type) && `Ad source: ${str(ref.source_type)}${str(ref.source_id) ? ` (ID ${str(ref.source_id)})` : ''}`,
  str(ref.source_url) && `Ad link: ${str(ref.source_url)}`,
].filter(Boolean) : []);

const timelineText = (text, ref) => {
  const ad = ref ? ` · from the ad <b>${esc(str(ref.headline) || str(ref.source_id) || 'click-to-WhatsApp')}</b>` : '';
  return `${esc(text).replace(/\n/g, '<br>')}<div class="sm muted" style="margin-top:3px">Received on WhatsApp${ad}</div>`;
};

// Lead with the same number (last 10 digits, any spacing / +91) that is still being worked on
const findOpenLead = (num) => {
  const last10 = num.slice(-10);
  if (last10.length < 6) return null;
  const re = new RegExp(`${last10.split('').join('\\D*')}\\D*$`);
  return CrmLead.findOne({ $or: [{ phone: re }, { mobile: re }], lost: { $ne: true }, archived: { $ne: true }, converted: null })
    .sort({ createdAt: -1 });
};

// "WhatsApp" in the Source master, so it can be picked in filters (only if the list already exists)
let sourceListed = false;
const listSource = async () => {
  if (sourceListed) return;
  await CrmMaster.updateOne({ category: 'Source' }, { $addToSet: { values: SOURCE } }).catch(() => {});
  sourceListed = true;
};

// Customer with a WhatsApp username and a hidden number: only Meta's user ID is known.
const findOpenLeadByUser = (userId) => CrmLead.findOne({
  source: SOURCE, notes: new RegExp(`WhatsApp user ID: ${userId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\n|$)`),
  lost: { $ne: true }, archived: { $ne: true }, converted: null,
}).sort({ createdAt: -1 });

// Saves one message; returns 'created' | 'added' | 'duplicate' | 'skipped'.
// who = { name, phone (digits, may be empty), userId (Meta's WhatsApp user ID, may be empty) }
const saveMessage = async (m, who, meta) => {
  const msgId = str(m && m.id);
  const from = who.phone;
  const profileName = who.name;
  if (!msgId || (!from && !who.userId) || ['reaction', 'system', 'ephemeral', 'unsupported'].includes(m.type)) return 'skipped';

  try {
    await MetaWebhookEvent.create({ msgId });
  } catch (err) {
    if (err && err.code === 11000) return 'duplicate';
    throw err;
  }

  try {
    const text = messageText(m);
    const ref = m.referral && typeof m.referral === 'object' ? m.referral : null;
    const at = Number(m.timestamp) ? new Date(Number(m.timestamp) * 1000) : new Date();
    const number = from ? `+${from}` : '';
    const label = profileName || number || 'WhatsApp customer';
    const entry = { kind: 'wa', byName: label, at, text: timelineText(text, ref) };

    let lead = from ? await findOpenLead(from) : null;
    if (!lead && who.userId) lead = await findOpenLeadByUser(who.userId);
    let result = 'added';
    if (!lead) {
      const notes = [
        `Message: ${text}`,
        ...adLines(ref),
        number ? `WhatsApp number: ${number}` : 'WhatsApp number: hidden by the customer (WhatsApp username)',
        str(meta && meta.display_phone_number) && `Received on our number: +${digits(meta.display_phone_number)}`,
        `WhatsApp message ID: ${msgId}`,
        who.userId && `WhatsApp user ID: ${who.userId}`,
      ].filter(Boolean).join('\n');
      lead = await crmService.createLead({
        name: label,
        contactName: profileName,
        mobile: number,
        phone: number,
        source: SOURCE,
        medium: ref ? 'Click-to-WhatsApp Ad' : 'WhatsApp Message',
        campaign: ref ? (str(ref.headline) || `Ad ${str(ref.source_id)}`).slice(0, 200) : '',
        srcRef: msgId,
        receivedAt: at,
        notes,
      }, SYSTEM_USER, { quiet: true, via: 'WhatsApp integration' });
      result = 'created';
      await listSource();
    }
    lead.timeline.push(entry);
    await lead.save();
    await MetaWebhookEvent.updateOne({ msgId }, { $set: { lead: lead._id } });
    return result;
  } catch (err) {
    // let Meta's retry handle it again
    await MetaWebhookEvent.deleteOne({ msgId }).catch(() => {});
    throw err;
  }
};

// raw body for the signature check (this router only)
router.use('/meta/whatsapp', express.raw({ type: '*/*', limit: '2mb' }));

// Meta's "Verify and save": echo hub.challenge when the verify token matches
router.get('/meta/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  if (mode === 'subscribe' && sameText(token, process.env.WHATSAPP_VERIFY_TOKEN || '')) {
    return res.status(200).type('text/plain').send(String(req.query['hub.challenge'] || ''));
  }
  console.warn('[WhatsApp] Webhook verification failed from:', req.ip);
  return res.sendStatus(403);
});

router.post('/meta/whatsapp', async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!signatureOk(raw, req.get('x-hub-signature-256'))) {
    console.warn('[WhatsApp] Webhook call with a missing or wrong signature from:', req.ip);
    return res.sendStatus(401);
  }

  let body;
  try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch { return res.sendStatus(400); }
  if (body.object !== 'whatsapp_business_account') return res.sendStatus(200);

  try {
    const result = { created: 0, added: 0, duplicate: 0, skipped: 0 };
    for (const entry of body.entry || []) {
      for (const change of (entry && entry.changes) || []) {
        if (!change || change.field !== 'messages') continue;
        const value = change.value || {};
        const contacts = (value.contacts || []).filter((c) => c && typeof c === 'object');
        for (const m of value.messages || []) {
          if (!m || typeof m !== 'object') continue;
          // match the sender to its contact: by number, then by WhatsApp user ID, else the only contact
          const fromNum = digits(m.from);
          const fromUser = str(m.from_user_id);
          const c = contacts.find((x) => fromNum && digits(x.wa_id) === fromNum)
            || contacts.find((x) => fromUser && str(x.user_id) === fromUser)
            || (contacts.length === 1 ? contacts[0] : {});
          const who = {
            name: str(c.profile && c.profile.name),
            phone: fromNum || digits(c.wa_id),
            userId: fromUser || str(c.user_id),
          };
          result[await saveMessage(m, who, value.metadata)] += 1;
        }
      }
    }
    if (result.created || result.added || result.duplicate) {
      console.log(`[WhatsApp] Webhook: ${result.created} new lead(s), ${result.added} added to existing lead(s), ${result.duplicate} duplicate, ${result.skipped} skipped`);
    }
    return res.sendStatus(200);
  } catch (err) {
    console.error('[WhatsApp] Failed to save message:', err.message);
    return res.sendStatus(500);
  }
});

module.exports = router;
