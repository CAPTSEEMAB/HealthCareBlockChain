import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

export default function AuditHistory() {
  const [logs, setLogs] = useState([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    api.get('/api/patient/audit-logs')
      .then((r) => setLogs(r.data.logs || []))
      .catch((e) => setErr(e?.response?.data?.error || 'failed'));
  }, []);

  return (
    <div>
      <div className="topbar"><h2>Audit history (GDPR Article 15)</h2></div>
      {err && <div className="error">{err}</div>}
      <div className="card">
        {logs.length === 0 ? <p>No events yet.</p> : (
          <table>
            <thead><tr><th>Time</th><th>Event</th><th>Actor</th><th>Record</th><th>Metadata</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.auditId}>
                  <td>{new Date(l.timestamp).toLocaleString()}</td>
                  <td><span className={`badge ${l.event.includes('DENY') ? 'warn' : l.event.includes('PERMIT') ? 'ok' : 'muted'}`}>{l.event}</span></td>
                  <td className="code">{l.actorId?.slice(0, 8)}</td>
                  <td className="code">{l.recordId?.slice(0, 8)}</td>
                  <td className="code">{JSON.stringify(l.metadata)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
