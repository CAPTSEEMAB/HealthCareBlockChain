import { useState } from 'react';
import { api } from '../services/api.js';

export default function IntegrityVerification() {
  const [recordId, setRecordId] = useState('');
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function verify() {
    setErr(''); setResult(null); setBusy(true);
    try {
      const { data } = await api.post('/api/records/verify-integrity', { recordId });
      setResult(data);
      const h = await api.get(`/api/records/${recordId}/history`);
      setHistory(h.data.history || []);
    } catch (e) { setErr(e?.response?.data?.error || 'failed'); }
    finally { setBusy(false); }
  }

  return (
    <div>
      <div className="topbar"><h2>Record integrity verification</h2></div>
      <div className="card">
        <label>Record ID</label>
        <input value={recordId} onChange={(e) => setRecordId(e.target.value)} />
        <button style={{ marginTop: 12 }} disabled={!recordId || busy} onClick={verify}>
          {busy ? 'Verifying…' : 'Verify integrity'}
        </button>
        {err && <div className="error">{err}</div>}
        {result && (
          <div style={{ marginTop: 16 }}>
            <p>Off-chain hash match: {result.offChainMatch ? <span className="badge ok">YES</span> : <span className="badge warn">NO</span>}</p>
            <p>On-chain hash match: {result.onChainMatch ? <span className="badge ok">YES</span> : <span className="badge warn">NO</span>}</p>
            <p className="code">expected: {result.expectedHash}</p>
            <p className="code">actual&nbsp;&nbsp;: {result.actualHash}</p>
          </div>
        )}
      </div>

      {history.length > 0 && (
        <div className="card">
          <h3>On-chain version history</h3>
          <table>
            <thead><tr><th>Version</th><th>TxID</th><th>Timestamp</th><th>CID</th><th>Hash</th></tr></thead>
            <tbody>
              {history.map((h, i) => (
                <tr key={i}>
                  <td>{h.version}</td>
                  <td className="code">{h.txId?.slice(0, 16)}…</td>
                  <td>{h.timestamp}</td>
                  <td className="code">{h.cid}</td>
                  <td className="code">{h.hash?.slice(0, 18)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
