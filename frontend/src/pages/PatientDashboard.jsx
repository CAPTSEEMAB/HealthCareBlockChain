import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

export default function PatientDashboard() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    api.get('/api/patient/dashboard')
      .then((r) => setData(r.data))
      .catch((e) => setErr(e?.response?.data?.error || 'failed to load'));
  }, []);

  return (
    <div>
      <div className="topbar"><h2>Patient dashboard</h2></div>
      {err && <div className="error">{err}</div>}
      {!data ? <div>Loading…</div> : (
        <>
          <div className="grid">
            <div className="stat"><div className="num">{data?.totalRecords || 0}</div><div className="label">Records uploaded</div></div>
            <div className="stat"><div className="num">{data?.activeConsents || 0}</div><div className="label">Active doctor consents</div></div>
            <div className="stat"><div className="num">{(data?.recentActivity || []).length}</div><div className="label">Recent audit events</div></div>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <h3>Recent activity</h3>
            {(!data?.recentActivity || data.recentActivity.length === 0) ? <p>No activity yet.</p> : (
              <table>
                <thead><tr><th>Time</th><th>Event</th><th>Record</th></tr></thead>
                <tbody>
                  {data.recentActivity.map((a) => (
                    <tr key={a.auditId || Math.random()}>
                      <td>{a.timestamp ? new Date(a.timestamp).toLocaleString() : 'Unknown'}</td>
                      <td><span className="badge muted">{a.event || 'Unknown'}</span></td>
                      <td className="code">{a.recordId || 'N/A'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
