// One place for every call to the HRMS backend (Node.js + Express + MongoDB).
// The session lives in an HttpOnly cookie set by the server, so every request is sent with credentials
// and the page never sees or stores a token. Nothing sensitive is written to localStorage.
//
// Base URL: VITE_API_BASE_URL (see .env.example). The default "/api" works with the Vite dev proxy
// (vite.config.js) and with the production build served by Express on the same origin.
const RAW = import.meta.env.VITE_API_BASE_URL || '/api';
export const API_BASE = RAW.replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(message, { status = 0, errors = [], data = {}, code } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;      // HTTP status (0 = server unreachable)
    this.errors = errors;      // [{ field, message }] from the server's validation
    this.data = data;          // the full JSON body
    this.code = code || data.code;
  }
}

// Called when a protected request comes back 401 (session expired, revoked or logged out elsewhere).
let onUnauthorized = () => {};
export const setUnauthorizedHandler = fn => { onUnauthorized = fn; };

const UNREACHABLE = 'Cannot reach the server. Make sure the backend is running on port 5000.';

/**
 * request('GET', '/employees/sync')
 * request('POST', '/leaves', { type, from, to })
 * request('POST', '/employees/BV-1021/documents', formData)   // multipart
 * Options: { query: {...}, raw: true (returns the Response), auth: false (no 401 handling, for /auth routes) }
 */
export async function request(method, path, body, { query, raw = false, auth = true } = {}) {
  const qs = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString() : '';
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  let res;
  try {
    res = await fetch(API_BASE + path + (qs === '?' ? '' : qs), {
      method,
      credentials: 'include',
      headers: { Accept: 'application/json', ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch (e) {
    throw new ApiError(UNREACHABLE, { status: 0 });
  }
  if (raw && res.ok) return res;

  const type = res.headers.get('content-type') || '';
  // An HTML answer means the request never reached the API (wrong base URL or proxy). Never treat it as data.
  if (!type.includes('application/json')) {
    if (res.status === 401 && auth) onUnauthorized();
    throw new ApiError(res.ok ? 'The server sent an unexpected response (not JSON). Check VITE_API_BASE_URL and the dev proxy.' : `Request failed (${res.status})`, { status: res.status });
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && auth) onUnauthorized(data.message);
  if (!res.ok || data.success === false) {
    throw new ApiError(data.message || `Request failed (${res.status})`, { status: res.status, errors: data.errors || [], data });
  }
  return data;
}

export const api = {
  get: (p, query, o) => request('GET', p, undefined, { ...o, query }),
  post: (p, b, o) => request('POST', p, b === undefined ? {} : b, o),
  put: (p, b, o) => request('PUT', p, b === undefined ? {} : b, o),
  patch: (p, b, o) => request('PATCH', p, b === undefined ? {} : b, o),
  del: (p, o) => request('DELETE', p, undefined, o),
};

/** Fetches every page of a paginated list ({ items, pagination: { page, pages } }). */
export async function getAllPages(path, query = {}, maxPages = 50) {
  const out = [];
  let extra = {};
  for (let page = 1; page <= maxPages; page++) {
    const d = await api.get(path, { ...query, page, limit: 100 });
    if (page === 1) extra = d;
    out.push(...(d.items || []));
    if (!d.pagination || page >= d.pagination.pages) break;
  }
  return { ...extra, items: out };
}

/** Turns an ApiError into one line for a toast, including field errors from the server. */
export function errorText(err) {
  if (!err) return 'Something went wrong';
  const list = (err.errors || []).map(e => e.message).filter(Boolean);
  return list.length > 1 ? list.join('. ') : list[0] || err.message || 'Something went wrong';
}

// A feature whose server part is not there yet answers 404 (route missing) or 501. Screens use this to say so plainly
// instead of showing a broken page.
export const serverPending = err => !!err && (err.status === 404 || err.status === 501);
export const PENDING_TEXT = 'This needs the server update that is still being built. Nothing was saved.';
