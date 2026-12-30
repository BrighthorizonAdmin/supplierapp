require('express-async-errors');
const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const mongoSanitize = require('express-mongo-sanitize');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const path = require('path');

const env = require('./config/env');
const connectDB = require('./config/db');
const logger = require('./utils/logger');
const { initSocket } = require('./websocket/socket');
const { authenticate } = require('./middlewares/auth.middleware');
const errorMiddleware = require('./middlewares/error.middleware');

// Route imports
const webhookRoutes = require('./modules/webhooks/webhook.routes');
const authRoutes = require('./modules/auth/auth.routes');
const dealerRoutes = require('./modules/dealer/dealer.routes');
const documentRoutes = require('./modules/dealer/document.routes');
const productRoutes = require('./modules/products/product.routes');
const warehouseRoutes = require('./modules/inventory/warehouse.routes');
const inventoryRoutes = require('./modules/inventory/inventory.routes');
const orderRoutes = require('./modules/orders/order.routes');
const retailOrderRoutes = require('./modules/retailOrders/retailOrder.routes');
const paymentRoutes = require('./modules/payments/payment.routes');
const invoiceRoutes = require('./modules/payments/invoice.routes');
const returnRoutes = require('./modules/returns/return.routes');
const exchangeRoutes = require('./modules/exchanges/exchange.routes');
const financeRoutes = require('./modules/finance/finance.routes');
const auditRoutes = require('./modules/audit/audit.routes');
const notificationRoutes = require('./modules/notifications/notification.routes');
const dashboardRoutes = require('./modules/dashboard/dashboard.routes');
const settingsRoutes = require('./modules/settings/settings.routes');
const roleRoutes = require('./modules/roles/role.routes');
const marketingLeadRoutes = require('./modules/marketingLeads/marketingLead.routes');
const { router: supportRoutes, whRouter: supportWebhookRoutes } = require('./modules/support/support.routes');
const { router: enquiryRoutes, whRouter: enquiryWebhookRoutes } = require('./modules/websiteEnquiries/websiteEnquiry.routes');
const indiamartWebhookRoutes = require('./modules/indiamart/indiamart.routes');
const whatsappWebhookRoutes = require('./modules/meta/whatsapp.routes');
const warrantyRoutes = require('./modules/warranty/warranty.routes');
const dispatchedUnitRoutes = require('./modules/dispatchedUnits/dispatchedUnit.routes');
const quoteRoutes          = require('./modules/quotes/quote.routes');
const categoryRoutes       = require('./modules/categories/category.routes');
const challanRoutes        = require('./modules/deliveryChallan/deliveryChallan.routes');
const blogRoutes           = require('./modules/blog/blog.routes');
const flashSaleRoutes      = require('./modules/flashSale/flashSale.routes');
const seoRoutes            = require('./modules/seo/seo.routes');
const productReviewRoutes  = require('./modules/productReviews/productReview.routes');
const { router: websiteVisitorRoutes, publicRouter: websiteVisitorPublicRoutes } = require('./modules/websiteVisitors/websiteVisitor.routes');
const ledgerRoutes         = require('./modules/ledger/ledger.routes');
const customerLedgerRoutes = require('./modules/customerLedger/customerLedger.routes');
const crmRoutes            = require('./modules/crm/crm.routes');
const productDownloadRoutes = require('./modules/productDownloads/productDownload.routes');

const app = express();

// Security headers
app.use(helmet({
  contentSecurityPolicy: false, // Disable CSP to allow frontend assets to load
}));

// Dealer KYC files (GST, PAN, bank documents) are private: signed-in users only.
// Everything else in /uploads is shown on the website or in the dealer app. The
// check runs on the decoded, normalized path, as express.static resolves it.
app.use('/uploads', (req, res, next) => {
  let folder;
  try {
    folder = path.posix.normalize(decodeURIComponent(req.path).replace(/\\/g, '/')).split('/').filter(Boolean)[0];
  } catch (_) {
    return res.status(400).json({ success: false, message: 'Bad request' });
  }
  if (!['documents', 'dealership'].includes((folder || '').toLowerCase())) return next();
  res.setHeader('Cache-Control', 'private, no-store');
  return authenticate(req, res, next);
});

// Static uploads are public assets (product images) — allow any origin to fetch them.
// This must come BEFORE the restricted CORS middleware below so the open policy
// applies to /uploads and the API routes stay protected.
app.use('/uploads', cors({ origin: '*' }), (req, res, next) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  // Drivers are always saved, never opened, by the browser.
  if (req.path.startsWith('/drivers/')) res.setHeader('Content-Disposition', 'attachment');
  next();
}, express.static(env.UPLOAD_PATH, { dotfiles: 'ignore' })); // .partial/ holds unfinished uploads

// Proxy dealer document files to D-BE — mirrors the Vite dev proxy for production.
// The frontend uses /dealer-uploads/... URLs. In dev, Vite rewrites them to D-BE.
// In production (built frontend served by S-BE), this route does the same rewrite.
app.use('/dealer-uploads', authenticate, async (req, res) => {
  const axios = require('axios');
  const DEALER_API_URL = process.env.DEALER_API_URL || 'http://localhost:5000';
  const targetUrl = `${DEALER_API_URL}/uploads${req.path}`;
  try {
    const response = await axios.get(targetUrl, { responseType: 'stream', timeout: 10000 });
    res.setHeader('Content-Type', response.headers['content-type'] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    response.data.pipe(res);
  } catch (err) {
    console.error('[DealerUploadsProxy] Failed to fetch from D-BE:', err.message);
    res.status(502).json({ success: false, message: 'Could not fetch dealer document' });
  }
});

// ─── WEBHOOK CORS (server-to-server — bypass all origin restrictions) ──────────
// All webhook endpoints are called by D-BE backend, not a browser.
// They need: x-webhook-secret (retail invoice, support) and x-api-key (dealership apply).
// Must be registered BEFORE the general CORS middleware below so it isn't overridden.
const webhookCors = cors({
  origin: '*',
  methods: ['POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'x-webhook-secret', 'x-api-key'],
});
app.use('/api/webhooks', webhookCors);
app.use('/api/dealers/webhook', webhookCors); // dealership application webhook uses this path

// The curated featured-products feed is public; other APIs remain restricted to
// the configured frontend and local development origins.
// Website visitor tracking (Cookies section) is called from buvvas.com itself.
const WEBSITE_ORIGINS = (process.env.WEBSITE_ORIGINS || 'https://buvvas.com,https://www.buvvas.com')
  .split(',').map((o) => o.trim()).filter(Boolean)
  .concat(env.isDev ? ['http://localhost:5173', 'http://127.0.0.1:5173'] : []);

app.use((req, res, next) => {
  const isFeaturedFeed = req.path === '/api/products/featured';
  const isPublicSeoPage = req.path === '/api/seo/public';
  if (req.path.startsWith('/api/website-visitors/public/')) {
    return cors({
      origin: WEBSITE_ORIGINS,
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type'],
    })(req, res, next);
  }
  const options = isFeaturedFeed || isPublicSeoPage
    ? {
        origin: '*',
        methods: ['GET', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
      }
    : {
        origin: env.isDev
          ? [env.FRONTEND_URL, 'http://localhost:5001', 'http://127.0.0.1:5001']
          : env.FRONTEND_URL,
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'x-webhook-secret', 'x-api-key'],
      };
  cors(options)(req, res, next);
});

// Website visitor tracking from buvvas.com: mounted before the global /api limiter
// (it has its own per-visitor limit and body parser) so website page views never
// use up the request budget the supplier app's own users share.
app.use('/api/website-visitors/public', mongoSanitize(), websiteVisitorPublicRoutes);

// Auth rate limit (100 req / 15 min)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { success: false, message: 'Too many requests, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// The live site is behind nginx, so every visitor has the same req.ip. Signed-in users are
// counted one by one (valid token only); everyone else is still counted by address.
const apiLimitKey = (req) => {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    try {
      const { id } = jwt.verify(header.split(' ')[1], env.JWT_SECRET);
      if (id) return `user:${id}`;
    } catch (_) { /* invalid or expired token: count by address */ }
  }
  return req.ip;
};

// General API rate limit (500 req / 15 min for each signed-in user)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  keyGenerator: apiLimitKey,
  message: { success: false, message: 'Too many requests. Please wait a few minutes and try again.' },
  standardHeaders: true,
  legacyHeaders: false,
  // A large driver is sent as many small chunks (signed-in users only, see productDownloads);
  // counting them would lock the office out of the app after a couple of uploads.
  skip: (req) => req.method === 'PUT' && /^\/product-downloads\/[^/]+\/uploads\/[^/]+$/.test(req.path),
});

app.use('/api/auth', authLimiter);
app.use('/api', apiLimiter);
// WhatsApp (Meta) webhook → CRM leads. Before the JSON parser: it checks Meta's signature on the raw body.
app.use('/api/webhooks', whatsappWebhookRoutes);



// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ✅ Register webhooks BEFORE mongoSanitize so payload isn't mutated
app.use('/api/webhooks', webhookRoutes);
app.use('/api/webhooks', supportWebhookRoutes);
app.use('/api/webhooks', enquiryWebhookRoutes);
app.use('/api/webhooks', indiamartWebhookRoutes); // IndiaMART Push API → CRM leads

// NoSQL injection sanitization
app.use(mongoSanitize());

// HTTP logging
if (env.isDev) {
  app.use(morgan('dev'));
}

// Serve frontend static files
app.use(express.static(path.join(__dirname, '../frontend/dist')));

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), env: env.NODE_ENV });
});

// API Routes
app.use('/api/support',  supportRoutes);
app.use('/api/website-enquiries', enquiryRoutes);
app.use('/api/blog', blogRoutes);
app.use('/api/seo', seoRoutes);
app.use('/api/product-reviews', productReviewRoutes);
app.use('/api/website-visitors', websiteVisitorRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/dealers', dealerRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/products', productRoutes);
app.use('/api/product-downloads', productDownloadRoutes);
app.use('/api/flash-sales', flashSaleRoutes);
app.use('/api/warehouses', warehouseRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/retail-orders', retailOrderRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/returns', returnRoutes);
app.use('/api/exchanges', exchangeRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/marketing-leads', marketingLeadRoutes);
app.use('/api/warranty-requests', warrantyRoutes);
app.use('/api/dispatched-units', dispatchedUnitRoutes);
app.use('/api/quotes',          quoteRoutes);
app.use('/api/categories',     categoryRoutes);
app.use('/api/delivery-challans', challanRoutes);
app.use('/api/ledger',          ledgerRoutes);
app.use('/api/customer-ledger', customerLedgerRoutes);
app.use('/api/crm',             crmRoutes);

// Frontend routing - serve index.html for all non-API routes (React Router support)
app.get('*', (req, res, next) => {
  if (req.originalUrl.startsWith('/api')) return next();
  res.sendFile(path.join(__dirname, '../frontend/dist', 'index.html'));
});

// 404 handler (only for unmatched API routes)
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route ${req.originalUrl} not found` });
});

// Centralized error handler
app.use(errorMiddleware);

/**
 * Seed default roles if the Role collection is empty.
 * Runs once on startup so existing deployments retain their access without manual setup.
 */
const seedDefaultRoles = async () => {
  const Role = require('./modules/roles/role.model');
  const { DEFAULT_ROLES } = require('./utils/permissions');

  const count = await Role.countDocuments();
  if (count === 0) {
    await Role.insertMany(DEFAULT_ROLES);
    logger.info('Default roles seeded successfully');
    return;
  }

  const seoManagerRole = DEFAULT_ROLES.find((role) => role.name === 'seo-manager');
  const existingSeoManagerRole = await Role.findOne({ name: seoManagerRole.name });
  if (!existingSeoManagerRole) {
    await Role.create(seoManagerRole);
    logger.info('SEO Manager role seeded successfully');
  }

  // Master Admin arrived later and took over full access: a Super Admin role still holding
  // '*' moves to its own permission list, once. After that the list is edited on Role Permissions.
  for (const name of ['master-admin', 'super-admin']) {
    const defaults = DEFAULT_ROLES.find((role) => role.name === name);
    const existing = await Role.findOne({ name });
    if (!existing) {
      await Role.create(defaults);
      logger.info(`${name} role seeded successfully`);
    } else if (name === 'super-admin' && existing.permissions.includes('*')) {
      existing.permissions = defaults.permissions;
      existing.description = defaults.description;
      await existing.save();
      logger.info('Super Admin role now has its own permission list');
    }
  }

  const serialManagerRole = DEFAULT_ROLES.find((role) => role.name === 'serial-manager');
  if (!(await Role.exists({ name: serialManagerRole.name }))) {
    await Role.create(serialManagerRole);
    logger.info('Serial Manager role seeded successfully');
  }

  // Roles created before a permission group existed get its new permissions here.
  const addMissingPermissions = async (role, defaults, prefixes) => {
    if (!role || !defaults) return;
    const missing = defaults.permissions.filter(
      (permission) => prefixes.some((prefix) => permission.startsWith(prefix)) && !role.permissions.includes(permission)
    );
    if (!missing.length) return;
    role.permissions.push(...missing);
    await role.save();
    logger.info(`Added ${missing.join(', ')} to the ${role.name} role`);
  };

  const adminRole = await Role.findOne({ name: 'admin', isSystem: true });
  const defaultAdminRole = DEFAULT_ROLES.find((role) => role.name === 'admin');
  await addMissingPermissions(adminRole, defaultAdminRole, ['seo:', 'reviews:']);
  await addMissingPermissions(existingSeoManagerRole, seoManagerRole, ['reviews:']);
};

// Bootstrap
const startServer = async () => {
  await connectDB();
  await seedDefaultRoles();
  await require('./modules/inventory/serialStock.service').raiseStockToSerials()
    .catch((err) => logger.error(`Stock / serial check failed: ${err.message}`));
  const httpServer = http.createServer(app);
  initSocket(httpServer);

  httpServer.listen(env.PORT, () => {
    logger.info(`Server running on port ${env.PORT} [${env.NODE_ENV}]`);
    logger.info(`Health: http://localhost:${env.PORT}/health`);
  });

  process.on('unhandledRejection', (err) => {
    logger.error(`Unhandled Rejection: ${err.message}`);
    httpServer.close(() => process.exit(1));
  });
};

if (require.main === module) {
  startServer();
}

module.exports = app;


