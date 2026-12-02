import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

export default function AdminUploadRecord() {
  const [patients, setPatients] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [form, setForm] = useState({ patientId: '', title: '', category: '', sensitivity: 'medium', policyId: '', notes: '' });
  const [file, setFile] = useState(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([
      api.get('/api/admin/users'),
      api.get('/api/admin/policies')
    ]).then(([u, p]) => {
      const pts = (u.data.users || []).filter((x) => x.role === 'patient');
      setPatients(pts);
      setPolicies(p.data.policies || []);
      setForm((f) => ({
        ...f,
        patientId: pts[0]?.userId || '',
        policyId: (p.data.policies || [])[0]?.policyId || ''
      }));
    }).catch((e) => setErr(e?.response?.data?.error || 'failed to load'));
  }, []);

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  async function submit(e) {
    e.preventDefault();
    setMsg(''); setErr('');
    if (!file) return setErr('Please choose a file');
    if (!form.patientId) return setErr('Please select a patient');
    if (!form.policyId) return setErr('Please select a policy');

    const fd = new FormData();
    fd.append('file', file);
    Object.entries(form).forEach(([k, v]) => fd.append(k, v));

    setBusy(true);
    try {
      const { data } = await api.post('/api/admin/records/upload', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setMsg(`Record uploaded. CID: ${data.record.cid}`);
      setFile(null);
      setForm((f) => ({ ...f, title: '', category: '', notes: '' }));
    } catch (e) {
      setErr(e?.response?.data?.error || 'upload failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="topbar"><h2>Upload Patient Record</h2></div>
      <div className="card">
        <form onSubmit={submit}>
          <label>Patient</label>
          <select required value={form.patientId} onChange={(e) => set('patientId', e.target.value)}>
            <option value="">-- select patient --</option>
            {patients.map((p) => (
              <option key={p.userId} value={p.userId}>{p.fullName} ({p.email})</option>
            ))}
          </select>

          <label>Title</label>
          <input required value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Annual Check-up 2026" />

          <label>Category</label>
          <input required value={form.category} onChange={(e) => set('category', e.target.value)} placeholder="e.g. lab-result, discharge-summary" />

          <label>Sensitivity</label>
          <select value={form.sensitivity} onChange={(e) => set('sensitivity', e.target.value)}>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>

          <label>Access Policy</label>
          <select required value={form.policyId} onChange={(e) => set('policyId', e.target.value)}>
            <option value="">-- select policy --</option>
            {policies.map((p) => <option key={p.policyId} value={p.policyId}>{p.name}</option>)}
          </select>

          <label>Notes (optional)</label>
          <textarea rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} />

          <label>File</label>
          <input type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} />

          {err && <div className="error">{err}</div>}
          {msg && <div className="ok-msg">{msg}</div>}
          <button type="submit" disabled={busy} style={{ marginTop: 16 }}>
            {busy ? 'Encrypting & uploading…' : 'Encrypt & Upload for Patient'}
          </button>
        </form>
        <p style={{ marginTop: 12, color: '#94a3b8', fontSize: '0.85rem' }}>
          Record is encrypted with AES-256-GCM, DEK wrapped via KMS, stored in DynamoDB and IPFS. Only the assigned patient and approved doctors can decrypt it.
        </p>
      </div>
    </div>
  );
}
