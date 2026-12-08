# Buvvas One · People & HR (React + Vite)

The active frontend of HRMS_backend. Every record comes from the Express + MongoDB backend in `../backend`;
there is no sample data and nothing is saved in the browser except the light/dark theme choice.

## Run

```bash
cp .env.example .env   # optional; the defaults work with the dev proxy
npm install            # first time only
npm run dev            # http://localhost:5173, /api is proxied to http://localhost:5000 (start the backend first)
npm run build          # production build in dist/, served by the backend at http://localhost:5000
npm run preview        # serve the build on http://localhost:4173 (also proxies /api)
```

Settings (`.env`, see `.env.example`; built into the browser bundle, so never put secrets here):

| Variable | Default | Use |
|---|---|---|
| `VITE_API_BASE_URL` | `/api` | Where API calls go. Keep `/api` with the dev proxy or the Express-served build. |
| `VITE_PROXY_TARGET` | `http://localhost:5000` | Backend the dev server and preview proxy to. |

## Structure

```
src/
  main.jsx, App.jsx          entry; App renders the router plus the popup and toast hosts
  router.jsx                 every page and its address; role guards (pages a role may not open go to My workspace)
  layouts/MainLayout.jsx     sidebar + top bar + page area; inactivity sign-out
  api/client.js              fetch wrapper: credentials, JSON-only answers, field errors, 401 → sign out
  api/services.js            every backend endpoint the screens use, grouped by module
  store/store.js             state: useStore() to read; setData() from the loaders; update() refuses (modules with no API)
  store/session.js           restoreSession, signIn, signOut, switchRole (all through /api/auth)
  store/sync.js              loaders that turn API answers into the shapes the screens use; reload('leaves', ...)
  data/
    constants.js             today's date, departments, roles, navigation, colours, leave policy, shift timings
  utils/                     rules and actions shared by pages and popups
    hr.js                    people, scope, approvals, leave balances, salary, payslips
    attendance.js, helpdesk.js, claims.js, recruit.js, exit.js, reports.js, dataImport.js, payslip.js, reminders.js
    ui.js                    openModal(<Popup />), closeModal(), toast(), useUiKey() for tab choices
    act.js                   act() for buttons and submit() for popups: call the API, reload, show the server's answer
    csv.js, docs.js, format.js, nav.js
  components/
    common/                  Button, Card, Table, Pill, Seg, Field, Modal, Avatar, Icon, Tile, Kpi, ...
    Navbar/, Sidebar/        top bar and sidebar
    attendance/              shift chip, attendance row
    modals/                  every popup, grouped by module
  pages/                     one folder per screen (Employees, Leave, Payroll, Recruitment, ...)
  styles/legacy.css          the original <style> block, unchanged
  styles/index.css           legacy.css first, then Tailwind (same order as the original page)
```

## Conventions

- A page reads data with `const { db, user, role } = useStore()`.
- A change is an API call: from a button `act(() => leavesApi.cancel(id), { reload: ['leaves'] })`; from a popup
  `onSubmit={d => submit(() => api.call(d), { reload: [...] })}`. The popup shows "Saving…", stays open with the
  server's reason if the call fails, and closes with the server's message when it succeeds.
- Modules with no backend API still call `update()`, which refuses with "Not saved: this feature has no backend
  API yet." Their pages show a notice (`NOT_CONNECTED` in `data/constants.js`).
- The role always comes from the server; hiding a button is only convenience, the backend checks every call.
- A popup's `onSubmit(data)` may also return `false` to stay open, or a string to show as a toast after closing.
- Markup and Tailwind classes follow the original HTML so the screens look the same. Where the original
  renders a line as one string, keep it one string in JSX (a template literal): text split into pieces
  renders slightly differently.
- Icons come from the `lucide` package, version 0.395.0, the same as the original.

See `MIGRATION.md` for the screen checklist and the backend integration notes, and the root `README.md`
(section "React frontend") for the list of screens that are not connected to an API yet.
