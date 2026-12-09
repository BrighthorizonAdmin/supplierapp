# Buvvas HRMS

The project is in [`hrms/`](hrms/):

| Folder | What it is |
|---|---|
| `hrms/backend` | Node.js + Express + MongoDB API, http://localhost:5000 |
| `hrms/frontend` | React (Vite) app, http://localhost:5173 |
| `hrms/docs` | Role permissions, manager module, MongoDB notes |
| `hrms/postman` | API test collections and sample files |
| `hrms/backup` | The earlier HTML frontend, kept for reference (not used) |

Start each one in its own terminal:

```powershell
cd hrms\backend
npm install
npm run dev
```

```powershell
cd hrms\frontend
npm install
npm run dev
```

Setup, logins and module notes: [hrms/README.md](hrms/README.md).
