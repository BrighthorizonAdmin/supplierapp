import {
  LayoutDashboard, BarChart3, Megaphone, FileSignature, ReceiptText, Truck, ShoppingCart, Zap,
  UserPlus, Store, Package, Tag, Boxes, Wallet, BookOpenText, CreditCard, RotateCcw, Repeat,
  ShieldCheck, LifeBuoy, MessageSquare, Newspaper, Search, Star, Users, KeyRound, Settings, Cookie,
  History, Handshake,
} from 'lucide-react';

/**
 * Sidebar sections, in order. Each item:
 *   to, label, icon, perm   — route, text, lucide icon, required permission
 *   group, children         — collapsible sub-menu instead of a link; hidden when no child is allowed
 *   count                   — dashboard KPI key (or keys, summed) for the badge on the right
 *   end                     — false when child routes should keep the item active
 */
export const NAV_SECTIONS = [
  {
    label: 'Overview',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, perm: 'dashboard:read' },
      { to: '/audit', label: 'Analytics', icon: BarChart3, perm: 'audit:read' },
    ],
  },
  {
    label: 'CRM',
    items: [
      // Opens the CRM workspace, which has its own layout and menu
      { to: '/crm/leads', label: 'Sales CRM', icon: Handshake, perm: 'crm:read' },
    ],
  },
  {
    label: 'Sell',
    items: [
      { to: '/marketing-leads', label: 'Marketing leads', icon: Megaphone, perm: 'marketing:read', end: false },
      {
        group: 'sales', label: 'Sales', icon: ReceiptText,
        children: [
          { to: '/invoices', label: 'Sales invoices', icon: ReceiptText, perm: 'invoices:read', end: false },
          { to: '/quotes', label: 'Quotes', icon: FileSignature, perm: 'invoices:read', end: false },
          { to: '/delivery-challan', label: 'Delivery challan', icon: Truck, perm: 'invoices:read', end: false },
          { to: '/invoice-history', label: 'Invoice history', icon: History, perm: 'invoices:read' },
        ],
      },
      { to: '/orders', label: 'Orders', icon: ShoppingCart, perm: 'orders:read', end: false },
      { to: '/flash-sales', label: 'Flash sale', icon: Zap, perm: 'flashsale:read', end: false },
    ],
  },
  {
    label: 'Dealers',
    items: [
      { to: '/onboarding', label: 'Onboarding', icon: UserPlus, perm: 'dealer:read', count: 'pendingApprovals' },
      { to: '/dealers', label: 'Dealer management', icon: Store, perm: 'dealer:read', end: false },
    ],
  },
  {
    label: 'Catalog & stock',
    items: [
      { to: '/products', label: 'Product catalog', icon: Package, perm: 'products:read', end: false },
      { to: '/hsn-codes', label: 'HSN codes', icon: Tag, perm: 'products:read' },
      { to: '/inventory', label: 'Inventory', icon: Boxes, perm: 'inventory:read', end: false, count: ['outOfStockAlerts', 'lowStockAlerts'] },
    ],
  },
  {
    label: 'Finance',
    items: [
      {
        group: 'finance', label: 'Finances', icon: Wallet,
        children: [
          { to: '/finance', label: 'Finance overview', icon: Wallet, perm: 'finance:read' },
          { to: '/finance/ledger', label: 'Ledger', icon: BookOpenText, perm: 'payments:read' },
        ],
      },
      { to: '/payments', label: 'Payments & credits', icon: CreditCard, perm: 'payments:read' },
    ],
  },
  {
    label: 'After-sales',
    items: [
      { to: '/returns', label: 'Returns', icon: RotateCcw, perm: 'returns:read', count: 'pendingReturns' },
      { to: '/exchanges', label: 'Exchanges', icon: Repeat, perm: 'returns:read' },
      { to: '/warranty', label: 'Warranty', icon: ShieldCheck, perm: 'orders:read', end: false, count: 'warrantyPending' },
      { to: '/support', label: 'Support tickets', icon: LifeBuoy, perm: 'support:read', end: false, count: 'serviceRequests' },
    ],
  },
  {
    label: 'Website',
    items: [
      { to: '/website-enquiries', label: 'Website enquiries', icon: MessageSquare, perm: 'enquiries:read', end: false },
      { to: '/blog', label: 'Blog', icon: Newspaper, perm: 'blog:read', end: false },
      { to: '/seo', label: 'SEO manager', icon: Search, perm: 'seo:read', end: false },
      { to: '/product-reviews', label: 'Product reviews', icon: Star, perm: 'reviews:read' },
      { to: '/cookies', label: 'Cookies', icon: Cookie, perm: 'visitors:read' },
    ],
  },
  {
    label: 'Setup',
    items: [
      { to: '/usermanagement', label: 'User management', icon: Users, perm: 'users:manage' },
      { to: '/rolemanagement', label: 'Role permissions', icon: KeyRound, perm: 'users:manage' },
      { to: '/notifications', label: 'Settings', icon: Settings, perm: 'notifications:read' },
    ],
  },
];

// Icon tile colours: the theme palette (buvvas-theme.css), repeated in menu order.
let tile = 0;
NAV_SECTIONS.forEach((section) => section.items.forEach((item) => {
  item.color = `var(--bv-c${(tile++ % 8) + 1})`;
}));

/** Every page in the menu, with groups flattened (used by search and breadcrumbs). */
export const ALL_NAV_ITEMS = NAV_SECTIONS.flatMap((section) =>
  section.items.flatMap((item) => (item.children || [item]).map((page) => ({ color: item.color, ...page, section: section.label })))
);

// Pages reached from inside a section (not in the sidebar) still get a breadcrumb.
const EXTRA_ROUTES = [
  { to: '/retail-orders', label: 'Retail orders', section: 'Sell' },
  { to: '/warranty-lookup', label: 'Warranty lookup', section: 'After-sales' },
  { to: '/addnew-dealer', label: 'Add dealer', section: 'Dealers' },
  { to: '/notifications/all', label: 'All notifications', section: 'Setup' },
  { to: '/changePassword', label: 'Change password', section: 'Account' },
];

/**
 * Breadcrumb trail for a path: section › page › (New | Edit | Details | Print).
 * Uses the longest matching route so /finance/ledger wins over /finance.
 */
export const getBreadcrumbs = (pathname) => {
  const routes = [...ALL_NAV_ITEMS, ...EXTRA_ROUTES].sort((a, b) => b.to.length - a.to.length);
  const match = routes.find((route) => pathname === route.to || pathname.startsWith(`${route.to}/`));
  if (!match) return [{ label: 'Buvvas One' }];

  const crumbs = [{ label: match.section }, { label: match.label, to: match.to }];
  const rest = pathname.slice(match.to.length).split('/').filter(Boolean);
  if (rest.length) {
    const last = rest[rest.length - 1];
    const sub = { new: 'New', edit: 'Edit', print: 'Print' }[last] || 'Details';
    crumbs.push({ label: sub });
  }
  return crumbs;
};
