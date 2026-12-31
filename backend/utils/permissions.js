/**
 * Master list of all available permissions in the system.
 * This is the single source of truth — defines what CAN be assigned to roles.
 * Never remove entries from here; only add new ones.
 */
const ALL_PERMISSIONS = [
  // Dashboard
  { key: 'dashboard:read',      label: 'View Dashboard',        group: 'Dashboard' },

  // Dealer
  { key: 'dealer:read',         label: 'View Dealers',           group: 'Dealer' },
  { key: 'dealer:write',        label: 'Create / Edit Dealers',  group: 'Dealer' },

  // Documents
  { key: 'documents:read',      label: 'View Documents',         group: 'Documents' },
  { key: 'documents:write',     label: 'Manage Documents',       group: 'Documents' },

  // Inventory
  { key: 'inventory:read',      label: 'View Inventory',         group: 'Inventory' },
  { key: 'inventory:write',     label: 'Manage Inventory',       group: 'Inventory' },

  // Products
  { key: 'products:read',       label: 'View Products',          group: 'Products' },
  { key: 'products:write',      label: 'Manage Products',        group: 'Products' },

  // Warehouse
  { key: 'warehouse:read',      label: 'View Warehouses',        group: 'Warehouse' },
  { key: 'warehouse:write',     label: 'Manage Warehouses',      group: 'Warehouse' },

  // Orders
  { key: 'orders:read',         label: 'View Orders',            group: 'Orders' },
  { key: 'orders:write',        label: 'Manage Orders',          group: 'Orders' },
  { key: 'retailOrders:read',   label: 'View Retail Orders',     group: 'Orders' },
  { key: 'retailOrders:write',  label: 'Manage Retail Orders',   group: 'Orders' },

  // Returns
  { key: 'returns:read',        label: 'View Returns',           group: 'Returns' },
  { key: 'returns:write',       label: 'Manage Returns',         group: 'Returns' },

  // Finance
  { key: 'finance:read',        label: 'View Finance Reports',   group: 'Finance' },
  { key: 'finance:write',       label: 'Manage Finance',         group: 'Finance' },
  { key: 'payments:read',       label: 'View Payments',          group: 'Finance' },
  { key: 'payments:write',      label: 'Manage Payments',        group: 'Finance' },
  { key: 'invoices:read',       label: 'View Invoices',          group: 'Finance' },
  { key: 'invoices:write',      label: 'Manage Invoices',        group: 'Finance' },
  { key: 'invoices:editGenerated', label: 'Edit Generated Invoices', group: 'Finance', hidden: true },
  { key: 'invoices:delete',     label: 'Delete Invoices',        group: 'Finance', hidden: true },

  // Serials & Invoices screen: change serials on, take products off, cancel or delete an invoice
  { key: 'serials:manage',      label: 'Manage Serial Numbers & Generated Invoices', group: 'Serials & Invoices' },

  //marketing
  {key: 'marketing:read', label: 'View Marketings', group:'Marketing'},
  {key: 'marketing:write', label: 'Mange Marketings', group:'Marketing'},

  // System
  { key: 'notifications:read',  label: 'View Notifications',     group: 'System' },
  { key: 'notifications:write', label: 'Manage Notifications',   group: 'System' },
  { key: 'audit:read',          label: 'View Audit Logs',        group: 'System' },

  // Admin
  { key: 'admin:read',          label: 'View Users & Roles',     group: 'Admin' },
  { key: 'admin:write',         label: 'Manage Users & Roles',   group: 'Admin' },

  // Opens the Role Permissions and User Management screens (saving there still needs admin:write)
  { key: 'users:manage',        label: 'Open Role & User Management screens', group: 'Admin' },

  // Support
  { key: 'support:read',        label: 'View Support Tickets',   group: 'Support' },
  { key: 'support:write',       label: 'Manage Support Tickets', group: 'Support' },

  // Website Enquiries
  { key: 'enquiries:read',      label: 'View Website Enquiries',   group: 'Website Enquiries' },
  { key: 'enquiries:write',     label: 'Manage Website Enquiries', group: 'Website Enquiries' },

  // Blog
  { key: 'blog:read',           label: 'View Blog Posts',          group: 'Blog' },
  { key: 'blog:write',          label: 'Manage Blog Posts',        group: 'Blog' },

  // Website SEO
  { key: 'seo:read',            label: 'View SEO Manager',         group: 'Website SEO' },
  { key: 'seo:write',           label: 'Manage Website SEO',       group: 'Website SEO' },

  // Product reviews (Buvvas website)
  { key: 'reviews:read',        label: 'View Product Reviews',     group: 'Product Reviews' },
  { key: 'reviews:write',       label: 'Moderate Product Reviews', group: 'Product Reviews' },

  // Website visitors who accepted cookies (Cookies section)
  { key: 'visitors:read',       label: 'View Website Visitors (Cookies)',  group: 'Website Cookies' },
  { key: 'visitors:write',      label: 'Notify / Delete Website Visitors', group: 'Website Cookies' },

  // Flash Sale
  { key: 'flashsale:read',      label: 'View Flash Sales',         group: 'Flash Sale' },
  { key: 'flashsale:write',     label: 'Manage Flash Sales',       group: 'Flash Sale' },

  // Buvvas CRM (leads, prospects, masters)
  { key: 'crm:read',            label: 'View CRM',                 group: 'CRM' },
  { key: 'crm:write',           label: 'Manage CRM',               group: 'CRM' },
  { key: 'crm:all',             label: 'See all opportunities in full (manager)', group: 'CRM' },

  // Buvvas CRM — per screen. A role with any of these is checked screen by screen
  // (crm:read is still needed to open the CRM). Roles without them keep the old crm:read / crm:write meaning.
  { key: 'crm:team',            label: 'See my sales team\'s records (team lead)', group: 'CRM' },
  { key: 'crm.leads:read',      label: 'View Leads',                      group: 'CRM' },
  { key: 'crm.leads:write',     label: 'Create / Edit Leads',             group: 'CRM' },
  { key: 'crm.leads:import',    label: 'Import / Export Leads',           group: 'CRM' },
  { key: 'crm.leads:archive',   label: 'Archive / Merge Leads',           group: 'CRM' },
  { key: 'crm.opps:read',       label: 'View Opportunities & Pipeline',   group: 'CRM' },
  { key: 'crm.opps:write',      label: 'Manage Opportunities & Pipeline', group: 'CRM' },
  { key: 'crm.quotes:read',     label: 'View CRM Quotations',             group: 'CRM' },
  { key: 'crm.quotes:write',    label: 'Manage CRM Quotations',           group: 'CRM' },
  { key: 'crm.invoices:read',   label: 'View CRM Invoices',               group: 'CRM' },
  { key: 'crm.invoices:write',  label: 'Manage CRM Invoices',             group: 'CRM' },
  { key: 'crm.products:write',  label: 'Manage CRM Products, Price Lists & Templates', group: 'CRM' },
  { key: 'crm.masters:write',   label: 'Manage CRM Masters',              group: 'CRM' },
  { key: 'crm.reports:read',    label: 'View CRM Dashboard & Team Reports', group: 'CRM' },
];

/**
 * Returns true if the given permission key exists in the registry.
 */
const isValidPermission = (perm) => ALL_PERMISSIONS.some((p) => p.key === perm);

/**
 * Master Admin has everything, always ('*'), and is the only role that can change
 * what Super Admin may do. Super Admin has an ordinary, editable permission list:
 * by default everything except the Sales and Serials & Invoices sections.
 */
const MASTER_ROLE = 'master-admin';
const SUPER_ROLE = 'super-admin';
const rolesOf = (user) => [].concat(user?.role || []);
const isMasterAdmin = (user) => rolesOf(user).includes(MASTER_ROLE);
// For actions tied to seniority rather than a permission (deleting serials, no discount limit…)
const isTopAdmin = (user) => isMasterAdmin(user) || rolesOf(user).includes(SUPER_ROLE);
// The Serials & Invoices screen is for the Serial Manager role and Master Admin
const SUPER_ADMIN_EXCLUDED = ['serials:manage'];

/**
 * Default role definitions used to seed the DB on first startup.
 * Maps role name → permission keys.
 */
const DEFAULT_ROLES = [
  {
    name: MASTER_ROLE,
    description: 'Full access to everything. Cannot be changed or deleted.',
    permissions: ['*'],
    isSystem: true,
  },
  {
    name: SUPER_ROLE,
    description: 'Access to everything except the Serials & Invoices screen. Only a Master Admin can change this role.',
    permissions: ALL_PERMISSIONS.filter((p) => !p.hidden && !SUPER_ADMIN_EXCLUDED.includes(p.key)).map((p) => p.key),
    isSystem: true,
  },
  {
    name: 'admin',
    description: 'Broad access across all modules except super-admin functions.',
    permissions: [
      'dashboard:read',
      'dealer:read', 'dealer:write', 'documents:read', 'documents:write',
      'inventory:read', 'inventory:write', 'products:read', 'products:write',
      'warehouse:read', 'warehouse:write', 'orders:read', 'orders:write',
      'retailOrders:read', 'retailOrders:write', 'returns:read', 'returns:write',
      'payments:read', 'payments:write', 'invoices:read', 'invoices:write',
      'notifications:read', 'audit:read', 'finance:read', 'admin:read', 'admin:write',
      'support:read', 'support:write', 'enquiries:read', 'enquiries:write',
      'blog:read', 'blog:write', 'seo:read', 'seo:write', 'flashsale:read', 'flashsale:write',
      'reviews:read', 'reviews:write', 'visitors:read', 'visitors:write',
    ],
    isSystem: true,
  },
  {
    name: 'seo-manager',
    description: 'Manages website SEO metadata, page content and product reviews.',
    permissions: ['seo:read', 'seo:write', 'reviews:read', 'reviews:write'],
    isSystem: false,
  },
  {
    name: 'serial-manager',
    description: 'Searches serial numbers and corrects invoices: change serials, remove products, cancel or delete.',
    permissions: ['serials:manage'],
    isSystem: false,
  },
  {
    name: 'finance',
    description: 'Access to financial data, payments, and invoices.',
    permissions: [
      'dashboard:read', 'finance:read', 'finance:write',
      'payments:read', 'payments:write', 'invoices:read', 'invoices:write',
      'returns:read', 'dealer:read', 'orders:read',
    ],
    isSystem: false,
  },
  {
    name: 'inventory-manager',
    description: 'Manages stock, products, and warehouses.',
    permissions: [
      'dashboard:read', 'inventory:read', 'inventory:write',
      'products:read', 'products:write', 'warehouse:read', 'warehouse:write',
      'returns:read', 'returns:write', 'orders:read',
    ],
    isSystem: false,
  },
  {
    name: 'onboarding-manager',
    description: 'Manages dealer onboarding and document verification.',
    permissions: [
      'dashboard:read', 'dealer:read', 'dealer:write',
      'documents:read', 'documents:write', 'audit:read',
    ],
    isSystem: false,
  },
  {
    name: 'support',
    description: 'Read-only view of dealers, orders, returns, and notifications.',
    permissions: [
      'dashboard:read', 'dealer:read', 'orders:read',
      'retailOrders:read', 'returns:read', 'notifications:read',
    ],
    isSystem: false,
  },
  {
    name: 'read-only',
    description: 'Read access across most modules.',
    permissions: [
      'dashboard:read', 'dealer:read', 'orders:read', 'retailOrders:read',
      'inventory:read', 'products:read', 'finance:read', 'payments:read',
      'invoices:read', 'returns:read',
    ],
    isSystem: false,
  },
];

module.exports = { ALL_PERMISSIONS, DEFAULT_ROLES, MASTER_ROLE, SUPER_ROLE, isValidPermission, isMasterAdmin, isTopAdmin };
