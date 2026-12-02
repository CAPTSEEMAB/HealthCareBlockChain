import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

export default function AuditLogsAdmin() {
  const [logs, setLogs] = useState([]);
  const [filter, setFilter] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { load(); }, []);

  async function load(recordId) {
    try {
      const r = await api.get('/api/admin/audit-logs', { params: recordId ? { recordId } : {} });
      setLogs(r.data.logs || []);
    } catch (e) { setErr(e?.response?.data?.error || 'failed'); }
  }

  return (
    <div>
      <div className="topbar"><h2>System audit logs</h2></div>
      <div className="card">
        <label>Filter by record ID</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} />
          <button onClick={() => load(filter)}>Apply</button>
          <button className="secondary" onClick={() => { setFilter(''); load(); }}>Clear</button>
        </div>
        {err && <div className="error">{err}</div>}
      </div>
      <div className="card">
        <table>
          <thead><tr><th>Time</th><th>Event</th><th>Actor</th><th>Patient</th><th>Record</th><th>Metadata</th></tr></thead>
          <tbody>
            {logs.map((l) => (
              <tr key={l.auditId}>
                <td>{new Date(l.timestamp).toLocaleString()}</td>
                <td><span className={`badge ${l.event.includes('DENY') ? 'warn' : l.event.includes('PERMIT') ? 'ok' : 'muted'}`}>{l.event}</span></td>
                <td className="code">{l.actorId?.slice(0, 8)}</td>
                <td className="code">{l.patientId?.slice(0, 8)}</td>
                <td className="code">{l.recordId?.slice(0, 8)}</td>
                <td className="code">{JSON.stringify(l.metadata)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
