/**
 * Runs work that changes several collections together.
 * - MongoDB replica set or sharded cluster: inside a real transaction (all or nothing).
 * - Standalone MongoDB (no transactions): the work runs without a session. Every caller is written so its steps are
 *   ordered and safe to repeat (claim with a status check first, upserts keyed on a unique index), so a retry after
 *   a failure finishes the job instead of creating duplicates.
 * The database configuration is never changed from here.
 */
const mongoose = require('mongoose');

let supported = null;
async function transactionsSupported() {
  if (supported !== null) return supported;
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    supported = Boolean(hello.setName || hello.msg === 'isdbgrid');
  } catch (e) { supported = false; }
  return supported;
}

/** fn(session) – session is null when transactions are not available; pass it to every query as { session }. */
async function withTransaction(fn) {
  if (!(await transactionsSupported())) return fn(null);
  const session = await mongoose.startSession();
  try {
    let out;
    await session.withTransaction(async () => { out = await fn(session); });
    return out;
  } finally { await session.endSession(); }
}

/** The last answer of transactionsSupported() (null before the first check), for code that cannot wait. */
const transactionsKnown = () => supported;

module.exports = { withTransaction, transactionsSupported, transactionsKnown };
