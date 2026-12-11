// Endpoints of modules that were permanently removed from Buvvas HRMS (Assets, Shifts management, Reimbursements,
// Onboarding, Performance, Reports, Audit log viewer). Postman requests to them are left out of every collection.
// GET /api/shifts stays: attendance still reads the shift definitions.
const GONE = /\/api\/(claims|assets|onboarding|performance|reports|audit-logs)(\/|\?|$)|\/api\/manager\/performance(\/|\?|$)|\/api\/shifts\/(roster|assign|assign-team|history|change-requests|S\d+)/;

export function isRemoved(request) {
  if (!request || !request.url) return false;
  const raw = typeof request.url === 'string' ? request.url : request.url.raw || '';
  if (GONE.test(raw)) return true;
  return /\/api\/shifts\/?(\?|$)/.test(raw) && request.method !== 'GET'; // creating or editing shifts
}

/** Removes requests to removed endpoints (and folders left empty) from a collection, in place. Returns how many were removed. */
export function pruneRemoved(node) {
  if (!node || !Array.isArray(node.item)) return 0;
  let n = 0;
  node.item = node.item.filter(it => {
    if (it.request && isRemoved(it.request)) { n++; return false; }
    if (Array.isArray(it.item)) { n += pruneRemoved(it); return it.item.length > 0; }
    return true;
  });
  return n;
}
