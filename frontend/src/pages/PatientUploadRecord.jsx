import { useState } from 'react';
import { api } from '../services/api.js';

const EMPTY = { title: '', category: '', sensitivity: 'medium', notes: '' };

export default function PatientUploadRecord() {
  const [form, setForm] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const [fileKey, setFileKey] = useState(0);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  async function submit(e) {
    e.preventDefault();
    setMsg(''); setErr('');
    if (!file) return setErr('Please choose a file');

    const fd = new FormData();
    fd.append('file', file);
    Object.entries(form).forEach(([k, v]) => fd.append(k, v));

    setBusy(true);
    try {
      const { data } = await api.post('/api/patient/records/upload', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setMsg(`Record uploaded. ${data.notifiedDoctors ?? 0} doctor(s) notified.`);
      setForm(EMPTY);
      setFile(null);
      setFileKey((k) => k + 1);
    } catch (e) {
      setErr(e?.response?.data?.error || 'upload failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="topbar"><h2>Upload My Record</h2></div>
      <div className="card">
        <form onSubmit={submit}>
          <label>Title</label>
          <input required value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Blood test results 2026" />

          <label>Category</label>
          <input required value={form.category} onChange={(e) => set('category', e.target.value)} placeholder="e.g. lab-result, discharge-summary" />

          <label>Sensitivity</label>
          <select value={form.sensitivity} onChange={(e) => set('sensitivity', e.target.value)}>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>

          <label>Notes (optional)</label>
          <textarea rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} />

          <label>File (FHIR JSON bundle or text, max 256 KB)</label>
          <input key={fileKey} type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} />

          {err && <div className="error">{err}</div>}
          {msg && <div className="ok-msg">{msg}</div>}
          <button type="submit" disabled={busy} style={{ marginTop: 16 }}>
            {busy ? 'Encrypting & uploading…' : 'Encrypt & Upload'}
          </button>
        </form>
        <p style={{ marginTop: 12, color: '#94a3b8', fontSize: '0.85rem' }}>
          Your record is encrypted with AES-256-GCM. All doctors are notified and can view it.
        </p>
      </div>
    </div>
  );
}
