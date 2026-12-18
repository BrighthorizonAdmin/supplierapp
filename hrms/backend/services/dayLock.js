/**
 * HR-054: a short lock per key (e.g. "<employee>|<date>") so a check-then-write cannot run twice at the same moment
 * (double click, two tabs, a phone retrying). Works on a standalone MongoDB too: the lock is a document whose _id is the
 * key, so only one insert wins. A lock left behind by a crash expires after 10 seconds.
 */
const mongoose = require('mongoose');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const STALE_MS = 10000;

async function withDayLock(key, fn) {
  const col = mongoose.connection.db.collection('day_locks');
  for (let i = 0; ; i++) {
    try { await col.insertOne({ _id: String(key), at: new Date() }); break; }
    catch (e) {
      if (e.code !== 11000) throw e;
      await col.deleteOne({ _id: String(key), at: { $lt: new Date(Date.now() - STALE_MS) } });
      if (i >= 60) { const err = new Error('Another change to the same day is being saved. Please try again.'); err.status = 409; throw err; }
      await sleep(50);
    }
  }
  try { return await fn(); } finally { await col.deleteOne({ _id: String(key) }); }
}

module.exports = { withDayLock };
