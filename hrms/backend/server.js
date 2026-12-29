const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const connectDB = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const testRoutes = require('./routes/testRoutes');
const employeeRoutes = require('./routes/employeeRoutes');
const managerRoutes = require('./routes/managerRoutes');
const scheduleRoutes = require('./routes/scheduleRoutes');
const announcementRoutes = require('./routes/announcementRoutes');
const helpdeskRoutes = require('./routes/helpdeskRoutes');
const recruitmentRoutes = require('./routes/recruitmentRoutes');
const payrollRoutes = require('./routes/payrollRoutes');
const securityRoutes = require('./routes/securityRoutes');
const accessRoutes = require('./routes/accessRoutes');
const notificationRoutes = require('./routes/notificationRoutes');

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET is missing or shorter than 32 characters. Set a long random value in backend/.env.');
  process.exit(1);
}
if (!process.env.OTP_SECRET || process.env.OTP_SECRET.length < 32) {
  console.error('OTP_SECRET is missing or shorter than 32 characters. Set a long random value in backend/.env (it keys the password-reset code hashes).');
  process.exit(1);
}

const app = express();
const PORT = Number(process.env.PORT) || 5000;

try { require('./utils/fieldCrypto').assertKey(); } catch (err) {
  console.error(err.message);
  process.exit(1);
}

app.disable('x-powered-by');
// Employee records (family rows, photo) need more room than the login requests
const jsonSmall = express.json({ limit: '10kb' }), jsonLarge = express.json({ limit: '200kb' });
app.use((req, res, next) => (req.path.startsWith('/api/employees') || req.path === '/api/biometric/push' || req.path.startsWith('/api/letter-templates') || req.path === '/api/payroll/settings/logo' ? jsonLarge : jsonSmall)(req, res, next)); // HR-048: a device may send up to 1000 punches
app.use(cookieParser());

// CORS is only needed when the React app calls the API from another origin.
// The usual setups need none: the Vite dev server proxies /api (same origin for the browser), and in production
// this server serves the built React app itself. CLIENT_ORIGIN lists any other allowed origins, comma separated.
// Outside production, the Vite dev server's own origin is allowed by default so a direct VITE_API_BASE_URL also works.
const isProd = process.env.NODE_ENV === 'production';
const allowedOrigins = (process.env.CLIENT_ORIGIN || (isProd ? '' : 'http://localhost:5173,http://127.0.0.1:5173'))
  .split(',').map(s => s.trim()).filter(Boolean);
if (allowedOrigins.length) {
  app.use('/api', cors({ origin: allowedOrigins, credentials: true }));
}

// API responses (tokens, user data) must never be cached by the browser or proxies
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// API
app.get('/api/health', (req, res) => res.json({ success: true, message: 'API is running' }));
app.use('/api/auth', authRoutes);
app.use('/api/protected', testRoutes);
app.use('/api/employees', employeeRoutes.employees);
app.use('/api/documents', employeeRoutes.documents);
app.use('/api/audit-logs', employeeRoutes.auditLogs);
app.use('/api/document-requests', employeeRoutes.documentRequests);
app.use('/api/policies', employeeRoutes.policies);
app.use('/api/corrections', employeeRoutes.corrections);
app.use('/api/exits', employeeRoutes.exits);
app.use('/api/letter-templates', employeeRoutes.letterTemplates); // exit document templates (Documents › Templates)
app.use('/api/manager', managerRoutes.manager);
app.use('/api/me', managerRoutes.self); // HR-013: My workspace in one call
app.use('/api/leaves', managerRoutes.leaves);
app.use('/api/attendance', managerRoutes.attendance);
app.use('/api/worklogs', managerRoutes.worklogs);
app.use('/api/tasks', managerRoutes.tasks);
app.use('/api/shifts', scheduleRoutes.shifts);
app.use('/api/claims', require('./routes/claimRoutes').claims); // reimbursements (HR-089)
app.use('/api/onboarding', require('./routes/onboardingRoutes').onboarding); // joiners (HR-035)
app.use('/api/assets', require('./routes/assetRoutes').assets); // asset register (HR-113)
app.use('/api/biometric', require('./routes/biometricRoutes').biometric); // biometric devices and punches (HR-048)
app.use('/api/performance', managerRoutes.performance); // goals, reviews, improvement plans (HR-037/038/039)
app.use('/api/reports', require('./routes/reportRoutes').reports); // HR reports, KPIs, scheduled report emails (HR-117/118/119)
app.use('/api/holidays', scheduleRoutes.holidays);
app.use('/api/offices', scheduleRoutes.offices);
app.use('/api/announcements', announcementRoutes.announcements);
app.use('/api/helpdesk', helpdeskRoutes.helpdesk);
app.use('/api/recruitment', recruitmentRoutes.recruitment);
app.use('/api/payroll', payrollRoutes.payroll);
app.use('/api/security', securityRoutes.security);
app.use('/api/access', accessRoutes.access);
app.use('/api/notifications', notificationRoutes.notifications);
app.use('/api/mail', require('./routes/mailRoutes').mail); // Outlook accounts, written emails, email settings and log
app.use('/api/public', require('./routes/publicRoutes').pub); // careers page (no sign-in)
app.use('/api/tax', require('./routes/taxRoutes').tax); // income tax declarations, proofs, rules (HR-084)
app.use('/api', (req, res) => res.status(404).json({ success: false, message: 'Route not found' }));

// The React app (built with `npm run build` in ../frontend) is served at http://localhost:5000/.
// /api routes are registered above, so an unknown /api path still gets the JSON 404, never the page.
const DIST = path.join(__dirname, '..', 'frontend', 'dist');
const INDEX = path.join(DIST, 'index.html');
// hashed build files can be cached for a long time; index.html must always be fresh so a new build is picked up
app.use('/assets', express.static(path.join(DIST, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
app.use(express.static(DIST, { index: false }));
app.get('*', (req, res) => {
  if (!fs.existsSync(INDEX)) {
    return res.status(503).type('text/plain').send('The React frontend has not been built yet. Run "npm run build" in the frontend folder, or use "npm run dev" there for development (http://localhost:5173).');
  }
  res.set('Cache-Control', 'no-cache');
  return res.sendFile(INDEX);
});

// Malformed JSON body: 400 instead of a stack trace
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Request body must be valid JSON' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Request body is too large' });
  }
  if (err.name === 'ValidationError') {
    const errors = Object.values(err.errors || {}).map(e => ({ field: e.path, message: e.message }));
    return res.status(400).json({ success: false, message: errors.length === 1 ? errors[0].message : 'Some fields are not valid', errors });
  }
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ success: false, message: err.message });
  }
  console.error(err);
  return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
});

connectDB().then(() => {
  // HR-089: the duplicate-bill index covers every live claim status (replaces the older index once; claims are not changed)
  require('./models/Reimbursement').ensureBillIndex().catch(e => console.error('[claims] index check failed:', e.message));
  // scheduled reminders, escalations and exit access (services/jobs.js)
  require('./services/jobs').startJobs().catch(e => console.error('[jobs] could not start:', e.message));
  // scheduled report emails: due schedules are claimed atomically (nextRunAt), so a restart or a second server never sends twice
  if (process.env.JOBS_DISABLED !== 'true') require('./controllers/reportController').startScheduler();
  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`Login API:        POST http://localhost:${PORT}/api/auth/login`);
    const { emailConfigured, smsConfigured, devConsole } = require('./services/notify');
    const status = on => (on ? 'configured' : devConsole() ? 'NOT configured (dev: reset codes print in this terminal)' : 'NOT configured');
    console.log(`Password reset by email (SMTP): ${status(emailConfigured())}`);
    console.log(`Password reset by SMS (Twilio): ${status(smsConfigured())}`);
  });
});
