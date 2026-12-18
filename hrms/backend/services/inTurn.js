/**
 * Runs the work of one person one after the other, so two requests sent at the same moment cannot both pass the same check
 * (leave balance, overlapping dates). Works within one server process, which is how this app runs.
 */
const last = new Map();
async function inTurn(key, fn) {
  const before = last.get(key) || Promise.resolve(), mine = before.catch(() => {}).then(fn);
  last.set(key, mine);
  try { return await mine; } finally { if (last.get(key) === mine) last.delete(key); }
}
module.exports = { inTurn };
