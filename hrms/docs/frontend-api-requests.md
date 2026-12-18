# API endpoints the frontend needs

The frontend screens for these features are already built. Until these endpoints exist, the screens see a 404, tell the user "this needs the server update" and save nothing. Once an endpoint returns the shape below, its screen starts working without any frontend change.

The answer format follows the rest of the API: `{ success, message, ... }`, with validation errors in the usual `errors: [[field, message]]` form.

## 1. Screen access, devices and login hours for one person (HR-125)

> **Built 11 Dec 2026** (HR-122/HR-123). Also added: `item.devices.known` (devices used to sign in, with `allowed`), `item.screens` (screens the role can open), `POST /api/access/users/:userId/devices/:deviceId/allow` and `DELETE /api/access/users/:userId/devices/:deviceId` (Admin; removing signs that device out). Devices are identified by the `hrms_device` cookie or an `X-Device-Id` header. Allowing a device is Admin-only for now (this spec says HR: pending business decision).

The screen is **Users & access → Access for one person** (`hrms/frontend/src/pages/Access/AccessPage.jsx`, `PersonAccess`).

### `GET /api/access/users/:userId/restrictions` (Admin)

```json
{ "success": true, "item": {
  "screensOff": ["hr-payroll", "hr-recruit"],
  "loginHours": { "days": ["Mon","Tue","Wed","Thu","Fri","Sat"], "from": "08:00", "to": "20:00" },
  "devices": { "trustedOnly": false }
} }
```

- `screensOff` holds screen ids from `HR_NAV` in `frontend/src/data/constants.js`, such as `hr-payroll`.
- `loginHours: null` means the person can sign in at any time.

### `PUT /api/access/users/:userId/restrictions` (Admin)

The request body has the same shape as `item` above. The answer is `{ message, item }`.

The server must:
- Refuse a change to an Admin account.
- Accept only screen ids that the person's role can already open. A restriction can only narrow access, never widen it.
- Check that `days` uses Mon to Sun, and that `from` and `to` are HH:MM with `from` earlier than `to`.
- Record every change in the audit log.

Enforcement:
- **Sign-in:** outside the allowed `loginHours`, refuse with *"Sign-in is allowed {days} {from}–{to}"*.
- **`devices.trustedOnly`:** refuse a sign-in from a browser or device with no earlier session until HR allows it.
- **Every request:** answer 403 for an API under a screen in `screensOff`.
- **`GET /api/auth/me`:** return `screensOff` so that the sidebar hides those screens.

Storage: the `User` model needs a new field, `restrictions: { screensOff: [String], loginHours: { days, from, to }, devices: { trustedOnly } }`.

## 2. Public careers page (HR-098)

> **Built 11 Dec 2026** (HR-096/HR-097), with Google reCAPTCHA v2:
> - `GET /api/public/jobs` also returns `captcha: { provider: "recaptcha-v2", siteKey }` and `applicationsOpen` (false until both keys are set). Lists only `Open` openings whose post is published.
> - `POST /api/public/jobs/:jobId/apply` needs a `captcha` field (the widget's token; `g-recaptcha-response` is also accepted). The server verifies it with Google before anything else: missing → 400 `missing-input-response`, invalid/forged → 400 `invalid-input-response`, expired or reused → 400 `timeout-or-duplicate`, token from another site (when `RECAPTCHA_HOSTNAMES` is set) → 400 `hostname-mismatch`, keys not set or Google unreachable → 503. Resume is required; email is required. Same person twice for one opening → 409. Rate limit per IP: `RATE_LIMIT_PUBLIC_APPLY` (default 5 an hour) and `RATE_LIMIT_PUBLIC_READS` (120 per 15 min).
> - Server settings (`backend/.env`, never committed): `RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET_KEY`, `RECAPTCHA_HOSTNAMES` (required in production, optional in development), `COMPANY_NAME`. A repeat application for the same job (same mobile number or email, still in process) gets 409.
> - Job post (HR, Admin): `PUT /api/recruitment/jobs/:jobId/post { description?, channels?, published? }`; channels: Careers page, LinkedIn, Naukri, Indeed, Referral, Campus. Openings now carry `description`, `post` and `onCareersPage`; `description` can also be sent with `POST/PUT /api/recruitment/jobs`.

The screen is at `#/careers` and needs no sign-in (`frontend/src/pages/Careers/CareersPage.jsx`). HR finds the link under **Recruitment → Job posts**.

### `GET /api/public/jobs` (no auth)

```json
{ "success": true, "company": "Bhave Technologies", "items": [
  { "id": "J101", "title": "Sales Executive", "department": "Sales", "location": "Hyderabad", "openings": 2, "band": "₹3–5 L", "description": "" }
] }
```

- Return only openings with status `Open`.
- Never return the hiring manager, internal notes or candidate counts.
- `description` is optional. It needs a new field on `RecruitmentJob`; until then, send `""`.

### `POST /api/public/jobs/:jobId/apply` (no auth, multipart)

The form fields are `name`, `phone`, `email`, `experience`, `expectedCtc`, `source`, plus `file` for the resume (PDF, JPG or PNG, up to 5 MB).

- Create the candidate in `Applied`, with the same checks as `POST /api/recruitment/candidates`. This includes the duplicate check on phone number for the same opening.
- Answer: `{ "success": true, "message": "Thank you. Your application has been sent." }`.
- Add a rate limit per IP address, because the endpoint is public.

## 3. Notes on a candidate (HR-100)

The screen is the candidate page, `#/hr-recruit/candidates/:id`, in its **Notes** section.

### `POST /api/recruitment/candidates/:candId/notes` (HR, Admin, the opening's hiring manager)

- Request body: `{ "text": "..." }`, 1 to 2000 characters.
- Answer: `{ message: "Note added" }`, status 201.
- The candidate list (`candsOut`) should then include `notes: [{ id, at, by, text }]`.
- Store notes on `Candidate` as `notes: [{ at, by, byName, text }]`. Also add a `history` entry such as "Note added".

## 4. Income tax (HR-084, HR-085)

The screen is **Pay → Income tax** (`frontend/src/pages/Tax/TaxPage.jsx`). It already estimates tax in both regimes on its own. Until these endpoints exist, saving, uploading proofs and Form 16 show "needs the server update".

### `GET /api/tax/mine` (any signed-in user)

```json
{ "success": true, "fy": "2026-27", "regime": "new",
  "declarations": { "s80c": 150000, "s80d": 25000, "rent": 180000, "metro": false, "homeLoan": 0, "nps": 0 },
  "proofs": { "s80c": { "status": "Submitted", "file": "ppf.pdf" } },
  "window": { "open": true, "closesOn": "2027-01-31" },
  "form16": ["2025-26"] }
```

- Proof `status` is one of `Not uploaded`, `Submitted`, `Verified` or `Rejected`.
- `form16` lists the financial years whose Form 16 can be downloaded.

### `PUT /api/tax/mine` with `{ regime, declarations }`

- `regime` is `old` or `new`.
- Amounts are whole rupees, 0 or more.
- Refuse with 409 when the window is closed.
- Recalculate the monthly TDS (HR-085) and record the change in the audit log.

### `POST /api/tax/mine/proofs/:section` (multipart `file`; PDF, JPG or PNG, up to 5 MB)

`section` is one of `s80c`, `s80d`, `rent`, `homeLoan` or `nps`. The proof's status becomes `Submitted`.

### `GET /api/tax/mine/form16/:fy`

Returns the PDF, or 404 when it hasn't been issued.

### `GET /api/tax/employees` (HR, Admin)

```json
{ "items": [ { "employeeId": "BV-1021", "regime": "old", "declarations": {}, "proofs": {}, "taxable": 0, "tax": 0, "monthly": 0 } ],
  "window": { "open": true, "closesOn": "2027-01-31" } }
```

### `PUT /api/tax/window` (HR, Admin) with `{ open, closesOn }`

### `POST /api/tax/employees/:employeeId/proofs/:section` (HR, Admin) with `{ status: "Verified" | "Rejected" }`

The rules the screen uses for its estimate are in `frontend/src/utils/tax.js` (Budget 2025 slabs, 87A rebate, 4% cess, no surcharge). The server's own figure replaces the estimate once it sends `tax` and `monthly`.
