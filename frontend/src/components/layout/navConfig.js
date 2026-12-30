import {
  ShieldCheck, Tag, LayoutDashboard, Users, Package, Boxes, ShoppingCart, Headphones, RotateCcw,
  CreditCard, UserPlus, TrendingUp, BarChart2, Settings, FileText, ShieldCheck as WarrantyIcon,
  MessageSquare, Zap, Search, Star, Cookie, Handshake, HardDriveDownload, Barcode,
} from 'lucide-react';

const SALES_CHILDREN = [
  { to: '/invoices',          label: 'Sales Invoice',    perm: 'invoices:read' },
  { to: '/quotes',            label: 'Quotes',           perm: 'invoices:read' },
  { to: '/delivery-challan',  label: 'Delivery Challan', perm: 'invoices:read' },
  { to: '/invoice-history',   label: 'Invoice History',  perm: 'invoices:read' },
];

const FINANCE_CHILDREN = [
  { to: '/finance',        label: 'Overview', perm: 'finance:read' },
  // Gated on payments:read for now, matching the route in AppRouter.jsx — swap to a
  // dedicated ledger:read permission later if one gets added.
  { to: '/finance/ledger', label: 'Ledger',   perm: 'payments:read' },
  // Customer-wise statement from Sales Invoices (invoices, payments, adjustments, balance)
  { to: '/finance/party-ledger', label: 'Party Ledger', perm: 'invoices:read' },
];

/**
 * Sidebar items, in order. `count` is the dashboard KPI key (or keys, summed) shown as a
 * badge; `end: false` keeps the item highlighted on its sub-pages.
 */
export const NAV_ITEMS = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard', perm: 'dashboard:read' },
  { to: '/marketing-leads', icon: Users, label: 'Marketing Leads', perm: 'marketing:read', end: false },
  // Opens the CRM workspace, which has its own layout and menu
  { to: '/crm/leads', icon: Handshake, label: 'Sales CRM', perm: 'crm:read' },
  { to: '/onboarding', icon: UserPlus, label: 'Onboarding', perm: 'dealer:read', count: 'pendingApprovals' },
  { to: '/dealers', icon: Users, label: 'Dealer Management', perm: 'dealer:read', end: false },
  { to: '/products', icon: Package, label: 'Product Catalog', perm: 'products:read' },
  { to: '/product-downloads', icon: HardDriveDownload, label: 'Drivers & Datasheets', perm: 'products:read' },
  { to: '/flash-sales', icon: Zap, label: 'Flash Sale', perm: 'flashsale:read' },
  { to: '/hsn-codes', icon: Tag, label: 'HSN Codes', perm: 'products:read' },
  { to: '/inventory', icon: Boxes, label: 'Inventory', perm: 'inventory:read', count: ['outOfStockAlerts', 'lowStockAlerts'] },
  { to: '/orders', icon: ShoppingCart, label: 'Orders', perm: 'orders:read' },
  // Ledger moved here as a child (was its own top-level item) — see FINANCE_CHILDREN.
  // No `perm` on the group itself: the top-of-loop `if (perm && !hasPermission(perm))
  // return null` check runs before a group's own children are ever filtered, so gating
  // the group on 'finance:read' hid the whole group — Ledger included — for a user with
  // 'payments:read' but not 'finance:read', even though the route itself only requires
  // payments:read. Visibility is already correctly handled below by filtering children
  // to what the user can see and hiding the group only if that leaves none.
  { group: 'finance', icon: TrendingUp, label: 'Finances', children: FINANCE_CHILDREN },
  { to: '/payments', icon: CreditCard, label: 'Payments & Credits', perm: 'payments:read' },
  { group: 'sales', icon: Tag, label: 'Sales', perm: 'invoices:read', children: SALES_CHILDREN },
  { to: '/serial-management', icon: Barcode, label: 'Serials & Invoices', perm: 'serials:manage', end: false },
  { to: '/returns', icon: RotateCcw, label: 'Returns', perm: 'returns:read', count: 'pendingReturns' },
  { to: '/exchanges', icon: RotateCcw, label: 'Exchanges', perm: 'returns:read' },
  { to: '/warranty', icon: WarrantyIcon, label: 'Warranty', perm: 'orders:read', count: 'warrantyPending' },
  { to: '/audit', icon: BarChart2, label: 'Analytics', perm: 'audit:read' },
  { to: '/notifications', icon: Settings, label: 'Settings', perm: 'notifications:read' },
  { to: '/rolemanagement', icon: ShieldCheck, label: 'Role Permissions', perm: 'users:manage' },
  { to: '/usermanagement', icon: Users, label: 'User Management', perm: 'users:manage' },
  { to: '/support', icon: Headphones, label: 'Support Tickets', perm: 'support:read', count: 'serviceRequests' },
  { to: '/website-enquiries', icon: MessageSquare, label: 'Website Enquiries', perm: 'enquiries:read' },
  { to: '/blog', icon: FileText, label: 'Blog', perm: 'blog:read' },
  { to: '/seo', icon: Search, label: 'SEO Manager', perm: 'seo:read' },
  { to: '/product-reviews', icon: Star, label: 'Product Reviews', perm: 'reviews:read' },
  { to: '/cookies', icon: Cookie, label: 'Cookies', perm: 'visitors:read' },
];

/** Every page in the menu, with groups flattened (used by the page search). */
export const ALL_NAV_ITEMS = NAV_ITEMS.flatMap((item) => (
  item.children ? item.children.map((child) => ({ icon: item.icon, section: item.label, ...child })) : [item]
));
