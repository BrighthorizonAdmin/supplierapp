import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import ProtectedRoute from './ProtectedRoute';
import MainLayout from '../components/layout/MainLayout';

// Auth
import LoginPage from '../features/auth/pages/LoginPage';
import ForgotPasswordPage from '../features/auth/pages/ForgotPasswordPage';
import ResetPasswordPage from '../features/auth/pages/ResetPasswordPage';

// Pages (lazy would be better for production, keeping simple here)
import DashboardPage from '../features/dashboard/pages/DashboardPage';
import DealerListPage from '../features/dealer/pages/DealerListPage';
import DealerDetailPage from '../features/dealer/pages/DealerDetailPage';
import DealerOnboardingPage from '../features/dealer/pages/DealerOnboardingPage';
import InventoryPage from '../features/inventory/pages/InventoryPage';
import InventoryDetailsPage from '../features/inventory/pages/InventoryDetailsPage';
import ProductListPage from '../features/products/pages/ProductListPage';
import ProductFormPage from '../features/products/pages/ProductFormPage';
import ProductDownloadsPage from '../features/productDownloads/pages/ProductDownloadsPage';
import FlashSaleListPage from '../features/flashSale/pages/FlashSaleListPage';
import FlashSaleFormPage from '../features/flashSale/pages/FlashSaleFormPage';
import OrderListPage from '../features/orders/pages/OrderListPage';
import OrderDetailPage from '../features/orders/pages/OrderDetailPage';
import RetailOrderListPage from '../features/retail/pages/RetailOrderListPage';
import PaymentListPage from '../features/payments/pages/PaymentListPage';
import InvoiceListPage from '../features/payments/pages/InvoiceListPage';
import ReturnListPage from '../features/returns/pages/ReturnListPage';
import ExchangeListPage from '../features/exchanges/pages/ExchangeListPage';
import FinancePage from '../features/finance/pages/FinancePage';
import AuditPage from '../features/audit/pages/AuditPage';
import NotificationPage from '../features/notifications/pages/NotificationPage';
import AllNotificationsPage from '../features/notifications/pages/AllNotificationsPage';
import MarketingPage from '../features/Marketing/pages/MarketingPage';
import AddMarketingLeadPage from '../features/Marketing/pages/AddMarketingLeadPage';
import MarketingLeadDetailPage from '../features/Marketing/pages/MarketingLeadDetailPage';
// Buvvas CRM (new, separate from Marketing Leads) — own layout under /crm
import CrmLayout from '../features/crm/layout/CrmLayout';
import CrmLeadsPage from '../features/crm/pages/CrmLeadsPage';
import CrmLeadPage from '../features/crm/pages/CrmLeadPage';
import CrmSimilarPage from '../features/crm/pages/CrmSimilarPage';
import CrmMastersPage from '../features/crm/pages/CrmMastersPage';
import CrmNextPage from '../features/crm/pages/CrmNextPage';
import CrmOppsPage from '../features/crm/pages/CrmOppsPage';
import CrmOppPage from '../features/crm/pages/CrmOppPage';
import CrmPipelinePage from '../features/crm/pages/CrmPipelinePage';
import CrmTargetsPage from '../features/crm/pages/CrmTargetsPage';
import CrmQuotesPage from '../features/crm/pages/CrmQuotesPage';
import CrmQuotePage from '../features/crm/pages/CrmQuotePage';
import CrmInvoicesPage from '../features/crm/pages/CrmInvoicesPage';
import CrmInvoicePage from '../features/crm/pages/CrmInvoicePage';
import { CrmDashboardPage, CrmTasksPage, CrmInboxPage, CrmCallsPage, CrmTeamPage, CrmActivityPage, CrmMobilePage, CrmSourcesPage } from '../features/crm/pages/CrmMorePages';
import RoleManagementPage from '../features/usermanagement/pages/RoleManagement';
import UserManagementPage from '../features/usermanagement/pages/UserManagement';
import InvoiceFormPage from '../features/payments/pages/InvoiceFormPage';
import InvoiceDetailPage from '../features/payments/pages/InvoiceDetailPage';
import InvoiceHistoryPage from '../features/payments/pages/InvoiceHistoryPage';
import ChangePassword from '../features/usermanagement/pages/ChangePassword';
import SupportDetailPage from '../features/support/pages/SupportDetailPage';
import SupportListPage from '../features/support/pages/SupportListPage';
import WebsiteEnquiryListPage from '../features/websiteEnquiries/pages/WebsiteEnquiryListPage';
import WebsiteEnquiryDetailPage from '../features/websiteEnquiries/pages/WebsiteEnquiryDetailPage';
import BlogListPage from '../features/blog/pages/BlogListPage';
import BlogFormPage from '../features/blog/pages/BlogFormPage';
import WarrantyListPage from '../features/warranty/pages/WarrantyListPage';
import WarrantyDetailPage from '../features/warranty/pages/WarrantyDetailPage';
import WarrantyLookupPage from '../features/warranty/pages/WarrantyLookupPage';
import QuoteListPage from '../features/quotes/pages/QuoteListPage';
import QuoteFormPage from '../features/quotes/pages/QuoteFormPage';
import QuoteDetailPage from '../features/quotes/pages/QuoteDetailPage';
import DeliveryChallanListPage from '../features/deliveryChallan/pages/DeliveryChallanListPage';
import DeliveryChallanFormPage from '../features/deliveryChallan/pages/DeliveryChallanFormPage';
import DeliveryChallanPrintPage from '../features/deliveryChallan/pages/DeliveryChallanPrintPage';
import AddNewDealerPage from '../features/dealer/pages/AddNewDealerPage';
import HsnPage from '../features/hsn/pages/HsnPage';
import LedgerPage from '../features/ledger/pages/LedgerPage';
import PartyLedgerPage from '../features/ledger/pages/PartyLedgerPage';
import SeoManagerPage from '../features/seo/pages/SeoManagerPage';
import SeoPageFormPage from '../features/seo/pages/SeoPageFormPage';
import ProductReviewsPage from '../features/productReviews/pages/ProductReviewsPage';
import WebsiteCookiesPage from '../features/websiteCookies/pages/WebsiteCookiesPage';

import SerialManagementPage from '../features/serials/pages/SerialManagementPage';
import ManageInvoicePage from '../features/serials/pages/ManageInvoicePage';

const AppRouter = () => {
  const { isAuthenticated } = useSelector((s) => s.auth);

  return (
    <HashRouter >
      <Routes>
        <Route path="/login" element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
        <Route path="/forgot-password" element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <ForgotPasswordPage />} />
        <Route path="/reset-password/:token" element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <ResetPasswordPage />} />
        <Route path="/changePassword" element={
          <ProtectedRoute>
            <ChangePassword />
          </ProtectedRoute>
        } />
        <Route
          path="/"
          element={<ProtectedRoute><MainLayout /></ProtectedRoute>}
        >
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard"
            element={
              <ProtectedRoute permission="dashboard:read">
                <DashboardPage />
              </ProtectedRoute>} />
          <Route path="onboarding"
            element={
              <ProtectedRoute permission="dealer:read">
                <DealerOnboardingPage />
              </ProtectedRoute>
            } />
          <Route path="dealers"
            element={
              <ProtectedRoute permission="dealer:read">
                <DealerListPage />
              </ProtectedRoute>
            } />
          <Route path="dealers/:id" element={
            <ProtectedRoute permission="dealer:read">
              <DealerDetailPage />
            </ProtectedRoute>
          } />
          <Route path="inventory" element={
            <ProtectedRoute permission="inventory:read">
              <InventoryPage />
            </ProtectedRoute>
          } />
          <Route path="inventory/:id" element={
            <ProtectedRoute permission="inventory:read">
              <InventoryDetailsPage />
            </ProtectedRoute>
          } />
          <Route path="products" element={
            <ProtectedRoute permission="products:write">
              <ProductListPage />
            </ProtectedRoute>
          } />
          <Route path="products/new" element={
            <ProtectedRoute permission="products:write">
              <ProductFormPage />
            </ProtectedRoute>
          } />
          <Route path="products/:id/edit" element={
            <ProtectedRoute permission="products:write">
              <ProductFormPage />
            </ProtectedRoute>
          } />
          <Route path="product-downloads" element={
            <ProtectedRoute permission="products:read">
              <ProductDownloadsPage />
            </ProtectedRoute>
          } />
          <Route path="flash-sales" element={
            <ProtectedRoute permission="flashsale:read">
              <FlashSaleListPage />
            </ProtectedRoute>
          } />
          <Route path="flash-sales/new" element={
            <ProtectedRoute permission="flashsale:write">
              <FlashSaleFormPage />
            </ProtectedRoute>
          } />
          <Route path="flash-sales/:id/edit" element={
            <ProtectedRoute permission="flashsale:write">
              <FlashSaleFormPage />
            </ProtectedRoute>
          } />
          <Route path="orders" element={
            <ProtectedRoute permission="orders:read">
              <OrderListPage />
            </ProtectedRoute>
          } />
          <Route path="orders/:id" element={
            <ProtectedRoute permission="orders:read">
              <OrderDetailPage />
            </ProtectedRoute>
          } />
          <Route path="retail-orders" element={
            <ProtectedRoute permission="retailOrders:read">
              <RetailOrderListPage />
            </ProtectedRoute>
          } />
          <Route path="payments" element={
            <ProtectedRoute permission="payments:read">
              <PaymentListPage />
            </ProtectedRoute>
          } />
          {/* Ledger now lives under Finance (see NAV_ITEMS' `finance` group in Sidebar.jsx);
              this old top-level URL just redirects so any existing bookmark/link still works. */}
          <Route path="ledger" element={<Navigate to="/finance/ledger" replace />} />
          <Route path="invoices" element={
            <ProtectedRoute permission="invoices:read">
              <InvoiceListPage />
            </ProtectedRoute>
          } />
          <Route path="invoices/new" element={
            <ProtectedRoute permission="invoices:write">
              <InvoiceFormPage />
            </ProtectedRoute>
          } />
          <Route path="invoices/:id" element={
            <ProtectedRoute permission="invoices:read">
              <InvoiceDetailPage />
            </ProtectedRoute>
          } />
          <Route path="invoices/:id/edit" element={
            <ProtectedRoute permission="invoices:write">
              <InvoiceFormPage />
            </ProtectedRoute>
          } />
          <Route path="serial-management" element={
            <ProtectedRoute permission="serials:manage">
              <SerialManagementPage />
            </ProtectedRoute>
          } />
          <Route path="serial-management/invoices/:id" element={
            <ProtectedRoute permission="serials:manage">
              <ManageInvoicePage />
            </ProtectedRoute>
          } />
          <Route path="invoice-history" element={
            <ProtectedRoute permission="invoices:read">
              <InvoiceHistoryPage />
            </ProtectedRoute>
          } />
          <Route path="returns" element={
            <ProtectedRoute permission="returns:read">
              <ReturnListPage />
            </ProtectedRoute>
          } />
          <Route path="exchanges" element={
            <ProtectedRoute permission="returns:read">
              <ExchangeListPage />
            </ProtectedRoute>
          } />
          <Route path="finance" element={
            <ProtectedRoute permission="finance:read">
              <FinancePage />
            </ProtectedRoute>
          } />
          {/* Ledger — outstanding dues for pending/partial dealer orders, nested under
              Finance (see the `finance` nav group in Sidebar.jsx). Gated on payments:read
              for now; swap to a dedicated ledger:read permission later. */}
          <Route path="finance/ledger" element={
            <ProtectedRoute permission="payments:read">
              <LedgerPage />
            </ProtectedRoute>
          } />
          <Route path="finance/party-ledger" element={
            <ProtectedRoute permission="invoices:read">
              <PartyLedgerPage />
            </ProtectedRoute>
          } />
          <Route path="audit" element={
            <ProtectedRoute permission="audit:read">
              <AuditPage />
            </ProtectedRoute>
          } />
          <Route path="notifications" element={
            <ProtectedRoute permission='notifications:read'>
              <NotificationPage />
            </ProtectedRoute>
          } />
          <Route path="notifications/all" element={
            <ProtectedRoute permission='notifications:read'>
              <AllNotificationsPage />
            </ProtectedRoute>
          } />
          <Route path="marketing-leads" element={
            <ProtectedRoute permission='marketing:read'>
              <MarketingPage />
            </ProtectedRoute>
          } />
          <Route path="marketing-leads/new" element={
            <ProtectedRoute permission="marketing:write">
              <AddMarketingLeadPage />
            </ProtectedRoute>
          } />
          <Route path="marketing-leads/:id" element={
            <ProtectedRoute permission="marketing:read">
              <MarketingLeadDetailPage />
            </ProtectedRoute>
          } />

          <Route path="rolemanagement" element={
            <ProtectedRoute permission="users:manage">
              <RoleManagementPage />
            </ProtectedRoute>
          } />
          <Route path="usermanagement" element={
            <ProtectedRoute permission="users:manage">
              <UserManagementPage />
            </ProtectedRoute>
          } />
          <Route path="support" element={
            <ProtectedRoute permission="support:read">
              <SupportListPage />
            </ProtectedRoute>
          } />
          <Route path="support/:id" element={
            <ProtectedRoute permission="support:read">
              <SupportDetailPage />
            </ProtectedRoute>
          } />
          <Route path="website-enquiries" element={
            <ProtectedRoute permission="enquiries:read">
              <WebsiteEnquiryListPage />
            </ProtectedRoute>
          } />
          <Route path="website-enquiries/:id" element={
            <ProtectedRoute permission="enquiries:read">
              <WebsiteEnquiryDetailPage />
            </ProtectedRoute>
          } />
          <Route path="blog" element={
            <ProtectedRoute permission="blog:read">
              <BlogListPage />
            </ProtectedRoute>
          } />
          <Route path="blog/new" element={
            <ProtectedRoute permission="blog:write">
              <BlogFormPage />
            </ProtectedRoute>
          } />
          <Route path="blog/:id/edit" element={
            <ProtectedRoute permission="blog:write">
              <BlogFormPage />
            </ProtectedRoute>
          } />
          <Route path="seo" element={
            <ProtectedRoute permission="seo:read">
              <SeoManagerPage />
            </ProtectedRoute>
          } />
          <Route path="seo/new" element={
            <ProtectedRoute permission="seo:write">
              <SeoPageFormPage />
            </ProtectedRoute>
          } />
          <Route path="seo/:id/edit" element={
            <ProtectedRoute permission="seo:write">
              <SeoPageFormPage />
            </ProtectedRoute>
          } />
          <Route path="product-reviews" element={
            <ProtectedRoute permission="reviews:read">
              <ProductReviewsPage />
            </ProtectedRoute>
          } />
          <Route path="cookies" element={
            <ProtectedRoute permission="visitors:read">
              <WebsiteCookiesPage />
            </ProtectedRoute>
          } />
          <Route path="warranty" element={
            <ProtectedRoute permission="orders:read">
              <WarrantyListPage />
            </ProtectedRoute>
          } />
          <Route path="warranty-lookup" element={
            <ProtectedRoute permission="orders:read">
              <WarrantyLookupPage />
            </ProtectedRoute>
          } />
          <Route path="warranty/:id" element={
            <ProtectedRoute permission="orders:read">
              <WarrantyDetailPage />
            </ProtectedRoute>
          } />
          <Route path="quotes" element={
            <ProtectedRoute permission="invoices:read">
              <QuoteListPage />
            </ProtectedRoute>
          } />
          <Route path="quotes/new" element={
            <ProtectedRoute permission="invoices:write">
              <QuoteFormPage />
            </ProtectedRoute>
          } />
          <Route path="quotes/:id" element={
            <ProtectedRoute permission="invoices:read">
              <QuoteDetailPage />
            </ProtectedRoute>
          } />
          <Route path="quotes/:id/edit" element={
            <ProtectedRoute permission="invoices:write">
              <QuoteFormPage />
            </ProtectedRoute>
          } />
          <Route path="delivery-challan" element={
            <ProtectedRoute permission="invoices:read">
              <DeliveryChallanListPage />
            </ProtectedRoute>
          } />
          <Route path="delivery-challan/new" element={
            <ProtectedRoute permission="invoices:write">
              <DeliveryChallanFormPage />
            </ProtectedRoute>
          } />
          <Route path="delivery-challan/:id" element={
            <ProtectedRoute permission="invoices:read">
              <DeliveryChallanFormPage />
            </ProtectedRoute>
          } />
          <Route path="delivery-challan/:id/edit" element={
            <ProtectedRoute permission="invoices:write">
              <DeliveryChallanFormPage />
            </ProtectedRoute>
          } />
          <Route path="delivery-challan/:id/print" element={
            <ProtectedRoute permission="invoices:read">
              <DeliveryChallanPrintPage />
            </ProtectedRoute>
          } />
          <Route path="addnew-dealer" element={
            <ProtectedRoute permission="dealer:write">
              <AddNewDealerPage />
            </ProtectedRoute>
          } />
          <Route path="hsn-codes" element={
            <ProtectedRoute permission="products:read">
              <HsnPage />
            </ProtectedRoute>
          } />
          <Route path="unauthorized" element={<div className="p-8 text-center text-red-600 text-xl">Access Denied</div>} />
        </Route>
        {/* Buvvas CRM: own layout (CRM mockup shell) */}
        <Route path="/crm" element={<ProtectedRoute permission="crm:read"><CrmLayout /></ProtectedRoute>}>
          <Route index element={<Navigate to="leads" replace />} />
          <Route path="leads" element={<CrmLeadsPage />} />
          <Route path="leads/:id" element={<CrmLeadPage />} />
          <Route path="leads/:id/similar" element={<CrmSimilarPage />} />
          <Route path="masters" element={<CrmMastersPage />} />
          <Route path="opps" element={<CrmOppsPage />} />
          <Route path="opps/:id" element={<CrmOppPage />} />
          <Route path="pipeline" element={<CrmPipelinePage />} />
          <Route path="quotes" element={<CrmQuotesPage />} />
          <Route path="quotes/:id" element={<CrmQuotePage />} />
          <Route path="invoices" element={<CrmInvoicesPage />} />
          <Route path="invoices/:id" element={<CrmInvoicePage />} />
          <Route path="dashboard" element={<CrmDashboardPage />} />
          <Route path="tasks" element={<CrmTasksPage />} />
          <Route path="inbox" element={<CrmInboxPage />} />
          <Route path="calls" element={<CrmCallsPage />} />
          <Route path="team" element={<CrmTeamPage />} />
          <Route path="targets" element={<CrmTargetsPage />} />
          <Route path="activity" element={<CrmActivityPage />} />
          <Route path="mobile" element={<CrmMobilePage />} />
          <Route path="sources" element={<CrmSourcesPage />} />
          <Route path=":page" element={<CrmNextPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </HashRouter >
  );
};

export default AppRouter;
