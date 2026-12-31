import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppProvider, useApp } from './context/AppContext';
import { ToastContainer } from './components/Toast';
import { MenuPage } from './pages/customer/MenuPage';
import { CartPage } from './pages/customer/CartPage';
import { MyOrdersPage } from './pages/customer/MyOrdersPage';
import { LoginPage } from './pages/auth/LoginPage';
import {
  WaiterDashboardPage,
  WaiterTablesPage,
  WaiterOrdersPage,
  WaiterNewOrderPage,
  WaiterRequestsPage,
  WaiterProfilePage,
} from './pages/waiter/WaiterPages';
import {
  AdminDashboardPage,
  AdminPosPage,
  AdminOrdersPage,
} from './pages/admin/AdminDashboardAndPos';
import {
  AdminBillingPage,
  AdminPaymentsPage,
  AdminCreditsPage,
} from './pages/admin/AdminBillingAndCredits';
import {
  AdminTablesPage,
  AdminMenuPage,
  AdminCategoriesPage,
  AdminQrCodesPage,
} from './pages/admin/AdminCatalogAndTables';
import {
  AdminReportsPage,
  AdminStaffPage,
  AdminNotificationsPage,
  AdminSettingsPage,
} from './pages/admin/AdminOpsAndReports';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
      staleTime: 1000,
    },
  },
});

const RoleGuard: React.FC<{ allow: ('admin' | 'waiter')[]; children: React.ReactNode }> = ({
  allow,
  children,
}) => {
  const { session, authLoading } = useApp();
  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F8F5EE] flex items-center justify-center text-sm text-stone-600">
        Loading Chiya Godam...
      </div>
    );
  }
  if (!session) {
    return <Navigate to={allow.includes('admin') && allow.length === 1 ? '/admin/login' : '/waiter/login'} replace />;
  }
  if (!allow.includes(session.user.role)) {
    return <Navigate to={session.user.role === 'admin' ? '/admin/dashboard' : '/waiter/dashboard'} replace />;
  }
  return <>{children}</>;
};

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <BrowserRouter>
          <Routes>
            {/* Customer Routes */}
            <Route path="/" element={<MenuPage />} />
            <Route path="/t/:tableToken" element={<MenuPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/my-orders" element={<MyOrdersPage />} />

            {/* Auth Routes */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/admin/login" element={<LoginPage defaultRole="admin" />} />
            <Route path="/waiter/login" element={<LoginPage defaultRole="waiter" />} />

            {/* Waiter Routes */}
            <Route path="/waiter/dashboard" element={<RoleGuard allow={['waiter', 'admin']}><WaiterDashboardPage /></RoleGuard>} />
            <Route path="/waiter/tables" element={<RoleGuard allow={['waiter', 'admin']}><WaiterTablesPage /></RoleGuard>} />
            <Route path="/waiter/orders" element={<RoleGuard allow={['waiter', 'admin']}><WaiterOrdersPage /></RoleGuard>} />
            <Route path="/waiter/new-order" element={<RoleGuard allow={['waiter', 'admin']}><WaiterNewOrderPage /></RoleGuard>} />
            <Route path="/waiter/requests" element={<RoleGuard allow={['waiter', 'admin']}><WaiterRequestsPage /></RoleGuard>} />
            <Route path="/waiter/profile" element={<RoleGuard allow={['waiter', 'admin']}><WaiterProfilePage /></RoleGuard>} />

            {/* Admin Routes */}
            <Route path="/admin/dashboard" element={<RoleGuard allow={['admin']}><AdminDashboardPage /></RoleGuard>} />
            <Route path="/admin/pos" element={<RoleGuard allow={['admin']}><AdminPosPage /></RoleGuard>} />
            <Route path="/admin/orders" element={<RoleGuard allow={['admin']}><AdminOrdersPage /></RoleGuard>} />
            <Route path="/admin/tables" element={<RoleGuard allow={['admin']}><AdminTablesPage /></RoleGuard>} />
            <Route path="/admin/menu" element={<RoleGuard allow={['admin']}><AdminMenuPage /></RoleGuard>} />
            <Route path="/admin/categories" element={<RoleGuard allow={['admin']}><AdminCategoriesPage /></RoleGuard>} />
            <Route path="/admin/billing" element={<RoleGuard allow={['admin']}><AdminBillingPage /></RoleGuard>} />
            <Route path="/admin/payments" element={<RoleGuard allow={['admin']}><AdminPaymentsPage /></RoleGuard>} />
            <Route path="/admin/credits" element={<RoleGuard allow={['admin']}><AdminCreditsPage /></RoleGuard>} />
            <Route path="/admin/staff" element={<RoleGuard allow={['admin']}><AdminStaffPage /></RoleGuard>} />
            <Route path="/admin/reports" element={<RoleGuard allow={['admin']}><AdminReportsPage /></RoleGuard>} />
            <Route path="/admin/qr-codes" element={<RoleGuard allow={['admin']}><AdminQrCodesPage /></RoleGuard>} />
            <Route path="/admin/notifications" element={<RoleGuard allow={['admin']}><AdminNotificationsPage /></RoleGuard>} />
            <Route path="/admin/settings" element={<RoleGuard allow={['admin']}><AdminSettingsPage /></RoleGuard>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <ToastContainer />
        </BrowserRouter>
      </AppProvider>
    </QueryClientProvider>
  );
}
