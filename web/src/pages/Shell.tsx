import { useState } from 'react';
import { Link, NavLink, Navigate, Outlet } from 'react-router-dom';
import type { Role } from '../api';
import { useAuth } from '../auth';
import { Logo, Spinner } from '../ui';

const NAV: Record<Role, [string, string][]> = {
  SuperAdmin: [['/admin', 'Overview'], ['/admin/users', 'Users'], ['/admin/customers', 'Customers'], ['/admin/plans', 'Plans'], ['/admin/subscriptions', 'Subscriptions'], ['/admin/payments', 'Payments'], ['/admin/requests', 'Requests'], ['/admin/audits', 'Audits'], ['/admin/logs', 'Audit log'], ['/admin/notifications', 'Notifications'], ['/admin/account', 'Account']],
  Analyst: [['/analyst', 'Work queue'], ['/analyst/datasets', 'Datasets'], ['/analyst/audits', 'Audits'], ['/analyst/notifications', 'Notifications'], ['/analyst/account', 'Account']],
  Customer: [['/portal', 'Reports'], ['/portal/submit', 'Submit dataset'], ['/portal/submissions', 'Submissions'], ['/portal/subscription', 'Subscription'], ['/portal/notifications', 'Notifications'], ['/portal/account', 'Account']],
};

/** UI guard only. The server independently enforces every permission. */
export function RequireRole({ role }: { role: Role }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== role) return <Navigate to="/" replace />;
  return <Shell role={role} />;
}

function Shell({ role }: { role: Role }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  return (
    <div className="shell">
      <aside className={`side ${open ? 'open' : ''}`} aria-label="Workspace navigation">
        <Link to="/" className="brand"><Logo />FairAudit</Link>
        {NAV[role].map(([to, label]) => (
          <NavLink key={to} to={to} end={to.split('/').length === 2} className={({ isActive }) => `nav ${isActive ? 'active' : ''}`} onClick={() => setOpen(false)}>{label}</NavLink>
        ))}
        <div className="who">
          <div>{user?.displayName}</div><div>{role === 'SuperAdmin' ? 'Super Admin' : role}</div>
          <button className="btn sm" style={{ marginTop: 8 }} onClick={logout}>Sign out</button>
        </div>
      </aside>
      <div className="main">
        <button className="btn menu-btn" onClick={() => setOpen(o => !o)} aria-expanded={open}>☰ Menu</button>
        {user?.mustChangePassword && <div className="alert warn" role="alert">You are using a temporary password. <Link to={`${NAV[role][0][0]}/account`}>Change it now</Link>.</div>}
        <Outlet />
      </div>
    </div>
  );
}
