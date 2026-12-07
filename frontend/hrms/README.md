# Buvvas One · People & HR (React + Vite)

The People & HR workspace of `C:\HRMS\index (3) 1.html`, rebuilt as a React application.
The original file is not modified; it stays as the backup and design reference.

## Run

```bash
npm install        # first time only
npm run dev        # http://localhost:5173  (opens on the sign-in screen)
npm run build      # production build in dist/
npm run preview    # serve the production build on http://localhost:4173
```

There is no backend. Data lives in the browser's localStorage (`bv-demo-db-v1`) and the View-as role in
`bv-hr-role`, exactly as in the original. "Reset demo data" (bottom of the sidebar) restores the sample data.
Opening `dist/index.html` straight from disk does not work (browsers block module scripts on `file://`);
use `npm run preview` or any web server.

## Structure

```
src/
  main.jsx, App.jsx          entry; App renders the router plus the popup and toast hosts
  router.jsx                 every page and its address; role guards (pages a role may not open go to My workspace)
  layouts/MainLayout.jsx     sidebar + top bar + page area; inactivity sign-out
  store/store.js             data store: useStore() to read, update(fn) to change (saves and re-renders); audit(), notify()
  data/
    seed.json                the original's sample data
    constants.js             dates, departments, roles, navigation, colours
  utils/                     rules and actions shared by pages and popups
    hr.js                    people, scope, approvals, leave balances, salary, payslips
    attendance.js, helpdesk.js, claims.js, recruit.js, exit.js, reports.js, dataImport.js, payslip.js, reminders.js
    ui.js                    openModal(<Popup />), closeModal(), toast(), useUiKey() for tab choices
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

- A page reads data with `const { db, user, role } = useStore()` and changes it with
  `update(db => { ...; audit(db, area, text, id); })`.
- A popup is a component shown with `openModal(<SomeModal id={...} />)`. Its `onSubmit(data)` returns
  `false` to stay open, or a string to show as a toast after closing.
- Markup and Tailwind classes follow the original HTML so the screens look the same. Where the original
  renders a line as one string, keep it one string in JSX (a template literal): text split into pieces
  renders slightly differently.
- Icons come from the `lucide` package, version 0.395.0, the same as the original.

See `MIGRATION.md` for the screen checklist, the deliberate differences and how it was checked.
