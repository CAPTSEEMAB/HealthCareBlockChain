import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

const EMPTY_RULE = {
  effect: 'permit',
  action: ['read'],
  subject: { role: ['doctor'] },
  resource: { sensitivity: ['low', 'medium'] },
  condition: { consentRequired: true, purposeIn: ['treatment'] }
};

export default function PolicyManagement() {
  const [policies, setPolicies] = useState([]);
  const [editing, setEditing] = useState({ name: '', description: '', rules: [EMPTY_RULE] });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    try {
      const r = await api.get('/api/admin/policies');
      setPolicies(r.data.policies || []);
    } catch (e) { setErr(e?.response?.data?.error || 'failed'); }
  }
  useEffect(() => { load(); }, []);

  async function save() {
    setErr(''); setMsg('');
    try {
      await api.post('/api/admin/policies', editing);
      setMsg('Policy saved');
      setEditing({ name: '', description: '', rules: [EMPTY_RULE] });
      load();
    } catch (e) { setErr(e?.response?.data?.error || 'failed'); }
  }

  return (
    <div>
      <div className="topbar"><h2>ABAC policy management</h2></div>
      {err && <div className="error">{err}</div>}
      {msg && <div className="ok-msg">{msg}</div>}

      <div className="card">
        <h3>Create / update policy</h3>
        <label>Name</label>
        <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
        <label>Description</label>
        <input value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
        <label>Rules (JSON)</label>
        <textarea rows={14} value={JSON.stringify(editing.rules, null, 2)}
          onChange={(e) => {
            try { setEditing({ ...editing, rules: JSON.parse(e.target.value) }); setErr(''); }
            catch { setErr('rules must be valid JSON'); }
          }}
        />
        <button style={{ marginTop: 12 }} onClick={save}>Save policy</button>
      </div>

      <div className="card">
        <h3>Existing policies</h3>
        {policies.length === 0 ? <p>No policies defined.</p> : (
          <table>
            <thead><tr><th>ID</th><th>Name</th><th>Rules</th><th>Updated</th></tr></thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.policyId}>
                  <td className="code">{p.policyId}</td>
                  <td>{p.name}</td>
                  <td>{p.rules?.length || 0}</td>
                  <td>{p.updatedAt ? new Date(p.updatedAt).toLocaleString() : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
