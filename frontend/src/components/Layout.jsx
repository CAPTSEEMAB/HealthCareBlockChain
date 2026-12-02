import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';

const ROLE_NAV = {
  patient: [
    ['/patient', 'Dashboard'],
    ['/patient/records', 'My Records'],
    ['/patient/upload', 'Upload Record'],
    ['/patient/audit', 'Audit History']
  ],
  doctor: [
    ['/doctor', 'Dashboard'],
    ['/doctor/request', 'Request Access'],
    ['/doctor/records', 'Approved Records']
  ],
  admin: [
    ['/admin', 'Dashboard'],
    ['/admin/users/new', 'Create User'],
    ['/admin/upload', 'Upload Record'],
    ['/admin/requests', 'Access Requests'],
    ['/admin/policies', 'Policy Management'],
    ['/admin/integrity', 'Verify Integrity'],
    ['/admin/audit', 'Audit Logs']
  ],
  auditor: [
    ['/admin', 'Dashboard'],
    ['/admin/integrity', 'Verify Integrity'],
    ['/admin/audit', 'Audit Logs']
  ]
};

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const nav = ROLE_NAV[user?.role] || [];

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <h2>EHR · Privacy-First</h2>
        {nav.map(([to, label]) => (
          <NavLink key={to} to={to} end>{label}</NavLink>
        ))}
        <hr style={{ borderColor: '#334155', margin: '16px 0' }} />
        <div style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: 6 }}>
          {user?.fullName} <br /><em>{user?.role}</em>
        </div>
        <button className="secondary" onClick={handleLogout} style={{ width: '100%' }}>Logout</button>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
