import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

const sensitivityColor = { low: '#22c55e', medium: '#f59e0b', high: '#ef4444' };
const statusColor = { pending: '#f59e0b', approved: '#22c55e', denied: '#ef4444' };

export default function AdminAccessRequests() {
  const [requests, setRequests] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  function load() {
    api.get('/api/admin/access-requests')
      .then((r) => setRequests(r.data.requests || []))
      .catch((e) => setErr(e?.response?.data?.error || 'failed to load'));
  }

  useEffect(load, []);

  async function act(recordId, doctorId, action) {
    const key = `${recordId}_${doctorId}_${action}`;
    setBusy(key); setErr(''); setMsg('');
    try {
      await api.post(`/api/admin/access-requests/${recordId}/${doctorId}/${action}`);
      setMsg(`${action === 'approve' ? 'Approved' : 'Denied'} successfully`);
      load();
    } catch (e) {
      setErr(e?.response?.data?.error || `${action} failed`);
    } finally {
      setBusy('');
    }
  }

  const pending = requests.filter((r) => r.status === 'pending');

  return (
    <div>
      <div className="topbar">
        <h2>Access Requests ({pending.length} pending)</h2>
        <button className="secondary" onClick={load} style={{ marginLeft: 'auto' }}>Refresh</button>
      </div>
      {err && <div className="error">{err}</div>}
      {msg && <div className="ok-msg">{msg}</div>}

      {requests.length === 0 ? (
        <div className="card"><p>No access requests yet.</p></div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {requests.map((req) => {
            const key = `${req.recordId}_${req.doctorId}`;
            const isPending = req.status === 'pending';
            return (
              <div key={key} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ fontWeight: 600, color: '#f1f5f9', fontSize: '0.95rem' }}>
                    Dr. {req.doctorName}
                    <span style={{ fontWeight: 400, color: '#94a3b8', fontSize: '0.82rem' }}> → </span>
                    {req.recordTitle}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: '#94a3b8' }}>
                    Patient: <span style={{ color: '#cbd5e1' }}>{req.patientName}</span>
                    {' · '}Category: <span style={{ color: '#cbd5e1' }}>{req.recordCategory}</span>
                    {' · '}Purpose: <span style={{ color: '#cbd5e1' }}>{req.purpose}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 2 }}>
                    {req.recordSensitivity && (
                      <span style={{ background: (sensitivityColor[req.recordSensitivity] || '#94a3b8') + '22', color: sensitivityColor[req.recordSensitivity] || '#94a3b8', padding: '1px 7px', borderRadius: 4, fontSize: '0.72rem', fontWeight: 600 }}>
                        {req.recordSensitivity?.toUpperCase()}
                      </span>
                    )}
                    <span style={{ background: (statusColor[req.status] || '#94a3b8') + '22', color: statusColor[req.status] || '#94a3b8', padding: '1px 7px', borderRadius: 4, fontSize: '0.72rem', fontWeight: 600 }}>
                      {req.status?.toUpperCase()}
                    </span>
                    <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                      {req.requestedAt ? new Date(req.requestedAt).toLocaleString() : ''}
                    </span>
                  </div>
                </div>
                {isPending && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      style={{ background: '#166534', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 16px', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}
                      disabled={busy === `${key}_approve`}
                      onClick={() => act(req.recordId, req.doctorId, 'approve')}
                    >
                      {busy === `${key}_approve` ? '…' : '✓ Approve'}
                    </button>
                    <button
                      style={{ background: '#7f1d1d', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 16px', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}
                      disabled={busy === `${key}_deny`}
                      onClick={() => act(req.recordId, req.doctorId, 'deny')}
                    >
                      {busy === `${key}_deny` ? '…' : '✗ Deny'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
