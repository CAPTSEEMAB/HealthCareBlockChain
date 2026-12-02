import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

const sensitivityColor = { low: '#22c55e', medium: '#f59e0b', high: '#ef4444' };
const statusColor = { pending: '#f59e0b', approved: '#22c55e', denied: '#ef4444' };

export default function AccessRequest() {
  const [patients, setPatients] = useState([]);
  const [selectedPatient, setSelectedPatient] = useState('');
  const [patientRecords, setPatientRecords] = useState([]);
  const [myRequests, setMyRequests] = useState([]);
  const [purpose, setPurpose] = useState('treatment');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    Promise.all([
      api.get('/api/doctor/patients'),
      api.get('/api/doctor/my-requests')
    ]).then(([p, r]) => {
      setPatients(p.data.patients || []);
      setMyRequests(r.data.requests || []);
    }).catch((e) => setErr(e?.response?.data?.error || 'failed to load'));
  }, []);

  useEffect(() => {
    if (!selectedPatient) { setPatientRecords([]); return; }
    api.get(`/api/doctor/patients/${selectedPatient}/records`)
      .then((r) => setPatientRecords(r.data.records || []))
      .catch(() => setPatientRecords([]));
  }, [selectedPatient]);

  async function requestAccess(recordId) {
    setBusy(recordId); setErr(''); setMsg('');
    try {
      const res = await api.post('/api/doctor/request-access', { recordId, purpose });
      setMsg(`Request submitted — status: ${res.data.status}`);
      const r2 = await api.get('/api/doctor/my-requests');
      setMyRequests(r2.data.requests || []);
    } catch (e) {
      setErr(e?.response?.data?.error || 'request failed');
    } finally {
      setBusy('');
    }
  }

  const requestedIds = new Set(myRequests.map((r) => r.recordId));

  return (
    <div>
      <div className="topbar"><h2>Request Record Access</h2></div>
      {err && <div className="error">{err}</div>}
      {msg && <div className="ok-msg">{msg}</div>}

      <div className="card" style={{ marginBottom: 24 }}>
        <h3 style={{ marginTop: 0, color: '#f1f5f9', fontSize: '1rem' }}>Select Patient & Request Access</h3>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <label style={{ display: 'block', marginBottom: 4, fontSize: '0.82rem', color: '#94a3b8' }}>Patient</label>
            <select value={selectedPatient} onChange={(e) => setSelectedPatient(e.target.value)} style={{ width: '100%' }}>
              <option value="">-- select patient --</option>
              {patients.map((p) => (
                <option key={p.userId} value={p.userId}>{p.fullName}</option>
              ))}
            </select>
          </div>
          <div style={{ minWidth: 160 }}>
            <label style={{ display: 'block', marginBottom: 4, fontSize: '0.82rem', color: '#94a3b8' }}>Purpose</label>
            <select value={purpose} onChange={(e) => setPurpose(e.target.value)}>
              <option>treatment</option><option>billing</option><option>research</option><option>second_opinion</option>
            </select>
          </div>
        </div>

        {selectedPatient && patientRecords.length === 0 && (
          <p style={{ color: '#64748b', fontSize: '0.85rem' }}>No records found for this patient.</p>
        )}

        {patientRecords.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {patientRecords.map((rec) => {
              const existing = myRequests.find((r) => r.recordId === rec.recordId);
              return (
                <div key={rec.recordId} style={{ background: '#0f172a', borderRadius: 8, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontWeight: 600, color: '#f1f5f9', fontSize: '0.9rem' }}>{rec.title}</div>
                    <div style={{ fontSize: '0.78rem', color: '#94a3b8', marginTop: 2 }}>
                      {rec.category} · {rec.createdAt?.slice(0, 10)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    {rec.sensitivity && (
                      <span style={{ background: (sensitivityColor[rec.sensitivity] || '#94a3b8') + '22', color: sensitivityColor[rec.sensitivity] || '#94a3b8', padding: '2px 8px', borderRadius: 4, fontSize: '0.72rem', fontWeight: 600 }}>
                        {rec.sensitivity.toUpperCase()}
                      </span>
                    )}
                    {existing ? (
                      <span style={{ background: (statusColor[existing.status] || '#94a3b8') + '22', color: statusColor[existing.status] || '#94a3b8', padding: '4px 12px', borderRadius: 6, fontSize: '0.8rem', fontWeight: 600 }}>
                        {existing.status?.toUpperCase()}
                      </span>
                    ) : (
                      <button
                        style={{ background: '#0369a1', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', cursor: busy === rec.recordId ? 'not-allowed' : 'pointer', fontSize: '0.8rem', fontWeight: 500 }}
                        disabled={busy === rec.recordId}
                        onClick={() => requestAccess(rec.recordId)}
                      >
                        {busy === rec.recordId ? '…' : 'Request Access'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0, color: '#f1f5f9', fontSize: '1rem' }}>My Access Requests</h3>
        {myRequests.length === 0 ? (
          <p style={{ color: '#64748b', fontSize: '0.85rem' }}>No requests submitted yet.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {myRequests.map((r) => (
              <div key={`${r.recordId}_${r.doctorId}`} style={{ background: '#0f172a', borderRadius: 6, padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ color: '#e2e8f0', fontSize: '0.88rem', fontWeight: 500 }}>{r.recordTitle}</div>
                  <div style={{ fontSize: '0.76rem', color: '#94a3b8', marginTop: 2 }}>
                    Patient: {r.patientName} · Purpose: {r.purpose}
                    {r.requestedAt && ` · ${new Date(r.requestedAt).toLocaleDateString()}`}
                  </div>
                </div>
                <span style={{ background: (statusColor[r.status] || '#94a3b8') + '22', color: statusColor[r.status] || '#94a3b8', padding: '3px 10px', borderRadius: 4, fontSize: '0.78rem', fontWeight: 600 }}>
                  {r.status?.toUpperCase() || 'UNKNOWN'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

