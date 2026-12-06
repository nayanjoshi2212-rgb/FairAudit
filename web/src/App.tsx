import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { AdminAudits, AdminOverview, AuditLog, Customers, Plans, Requests, Subscriptions, Users } from './pages/Admin';
import { AuditDetail, Audits, Datasets, Queue } from './pages/Analyst';
import { ReportPage, Reports, Submissions, Submit, SubscriptionPage } from './pages/Customer';
import { Contact, Home, Legal, Pricing, PublicLayout } from './pages/Public';
import { AcceptInvite, ForgotPassword, Login, ResetPassword, VerifyEmail } from './pages/AccountFlows';
import { Account, Notifications } from './pages/Account';
import { AdminPayments, SimulatedCheckout } from './pages/Billing';
import { RequireRole } from './pages/Shell';

function ScrollToHash() {
  const { hash, pathname } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [hash, pathname]);
  return null;
}

export default function App() {
  return (
    <>
      <ScrollToHash />
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<Home />} />
          <Route path="pricing" element={<Pricing />} />
          <Route path="contact" element={<Contact />} />
          <Route path="privacy" element={<Legal title="Privacy policy" />} />
          <Route path="terms" element={<Legal title="Terms of service" />} />
        </Route>
        <Route path="login" element={<Login />} />
        <Route path="forgot-password" element={<ForgotPassword />} />
        <Route path="reset-password" element={<ResetPassword />} />
        <Route path="accept-invite" element={<AcceptInvite />} />
        <Route path="verify-email" element={<VerifyEmail />} />

        <Route path="admin" element={<RequireRole role="SuperAdmin" />}>
          <Route index element={<AdminOverview />} />
          <Route path="users" element={<Users />} />
          <Route path="customers" element={<Customers />} />
          <Route path="plans" element={<Plans />} />
          <Route path="subscriptions" element={<Subscriptions />} />
          <Route path="payments" element={<AdminPayments />} />
          <Route path="requests" element={<Requests />} />
          <Route path="audits" element={<AdminAudits />} />
          <Route path="audits/:id" element={<AuditDetail />} />
          <Route path="logs" element={<AuditLog />} />
          <Route path="account" element={<Account />} />
          <Route path="notifications" element={<Notifications />} />
        </Route>

        <Route path="analyst" element={<RequireRole role="Analyst" />}>
          <Route index element={<Queue />} />
          <Route path="datasets" element={<Datasets />} />
          <Route path="audits" element={<Audits />} />
          <Route path="audits/:id" element={<AuditDetail />} />
          <Route path="account" element={<Account />} />
          <Route path="notifications" element={<Notifications />} />
        </Route>

        <Route path="portal" element={<RequireRole role="Customer" />}>
          <Route index element={<Reports />} />
          <Route path="reports/:id" element={<ReportPage />} />
          <Route path="submit" element={<Submit />} />
          <Route path="submissions" element={<Submissions />} />
          <Route path="subscription" element={<SubscriptionPage />} />
          <Route path="billing/simulate/:id" element={<SimulatedCheckout />} />
          <Route path="account" element={<Account />} />
          <Route path="notifications" element={<Notifications />} />
        </Route>

        <Route path="*" element={<div className="auth-wrap"><div className="card">Page not found. <a href="/">Go home</a></div></div>} />
      </Routes>
    </>
  );
}
