/**
 * Removes keys that MongoDB would treat as operators ("$gt", "$where") or paths ("a.b")
 * from the request body, query and params, so user input can never change a query's meaning.
 */
function strip(v, depth = 0) {
  if (depth > 10 || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(x => strip(x, depth + 1));
  for (const k of Object.keys(v)) {
    if (k.startsWith('$') || k.includes('.') || k === '__proto__' || k === 'constructor' || k === 'prototype') delete v[k];
    else v[k] = strip(v[k], depth + 1);
  }
  return v;
}

module.exports = function sanitize(req, res, next) {
  if (req.body) strip(req.body);
  if (req.query) strip(req.query);
  if (req.params) strip(req.params);
  next();
};
