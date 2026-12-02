import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api.js';

export default function AdminDashboard() {
  const [stats, setStats] = useState({ users: 0, records: 0, audit: 0, pending: 0 });
  const [err, setErr] = useState('');
  const navigate = useNavigate();
  useEffect(() => {
    Promise.all([
      api.get('/api/admin/users'),
      api.get('/api/admin/records'),
      api.get('/api/admin/audit-logs'),
      api.get('/api/admin/access-requests').catch(() => ({ data: { requests: [] } }))
    ]).then(([u, r, a, req]) => setStats({
      users: u.data.users?.length || 0,
      records: r.data.records?.length || 0,
      audit: a.data.logs?.length || 0,
      pending: (req.data.requests || []).filter((x) => x.status === 'pending').length
    })).catch((e) => setErr(e?.response?.data?.error || 'failed'));
  }, []);

  return (
    <div>
      <div className="topbar"><h2>Admin dashboard</h2></div>
      {err && <div className="error">{err}</div>}
      <div className="grid">
        <div className="stat"><div className="num">{stats.users}</div><div className="label">Registered users</div></div>
        <div className="stat"><div className="num">{stats.records}</div><div className="label">Encrypted records</div></div>
        <div className="stat"><div className="num">{stats.audit}</div><div className="label">Audit events</div></div>
        <div className="stat" onClick={() => navigate('/admin/requests')} style={{ cursor: 'pointer', outline: stats.pending > 0 ? '2px solid #f59e0b' : 'none', borderRadius: 8 }}>
          <div className="num" style={{ color: stats.pending > 0 ? '#f59e0b' : undefined }}>{stats.pending}</div>
          <div className="label">Pending access requests</div>
          {stats.pending > 0 && <div style={{ fontSize: '0.75rem', color: '#f59e0b', marginTop: 4 }}>Click to review</div>}
        </div>
      </div>
    </div>
  );
}
