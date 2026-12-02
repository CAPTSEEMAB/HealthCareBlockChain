import { useState } from 'react';
import { api } from '../services/api.js';

const initial = {
  email: '', password: '', fullName: '', role: 'doctor',
  hospitalId: '', department: '', licenseNumber: '', notes: ''
};

export default function AdminCreateUser() {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  const isDoctor = form.role === 'doctor';

  async function submit(e) {
    e.preventDefault();
    setErr(''); setOk(''); setBusy(true);
    try {
      const payload = {
        email: form.email.trim().toLowerCase(),
        password: form.password,
        fullName: form.fullName.trim(),
        role: form.role,
        notes: form.notes.trim() || undefined
      };
      if (isDoctor) {
        payload.hospitalId = form.hospitalId.trim();
        payload.department = form.department.trim();
        payload.licenseNumber = form.licenseNumber.trim();
      }
      const res = await api.post('/api/admin/users', payload);
      setOk(`User created: ${res.data.user.email} (${res.data.user.role}) — userId ${res.data.user.userId}`);
      setForm(initial);
    } catch (e) {
      setErr(e?.response?.data?.error || 'create failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="topbar"><h2>Create User</h2></div>
      {err && <div className="error">{err}</div>}
      {ok && <div className="ok-msg">{ok}</div>}

      <div className="card" style={{ maxWidth: 720 }}>
        <p style={{ color: '#94a3b8', fontSize: '0.85rem', marginTop: 0 }}>
          Provision a doctor, admin or auditor account. Patients register themselves at <code>/register</code>.
        </p>

        <form onSubmit={submit}>
          <label>Role</label>
          <select value={form.role} onChange={(e) => set('role', e.target.value)}>
            <option value="doctor">Doctor</option>
            <option value="admin">Admin</option>
            <option value="auditor">Auditor</option>
          </select>

          <label>Full name</label>
          <input required minLength={2} maxLength={120} value={form.fullName}
            onChange={(e) => set('fullName', e.target.value)} placeholder="e.g. Dr. Ayesha Khan" />

          <label>Email</label>
          <input type="email" required value={form.email}
            onChange={(e) => set('email', e.target.value)} placeholder="user@hospital.example" />

          <label>Password (min 10 chars)</label>
          <input type="password" required minLength={10} maxLength={128} value={form.password}
            onChange={(e) => set('password', e.target.value)} placeholder="temporary password" />

          {isDoctor && (
            <>
              <label>Hospital ID</label>
              <input required maxLength={120} value={form.hospitalId}
                onChange={(e) => set('hospitalId', e.target.value)} placeholder="e.g. AKUH-KHI" />

              <label>Department</label>
              <input required maxLength={120} value={form.department}
                onChange={(e) => set('department', e.target.value)} placeholder="e.g. Cardiology" />

              <label>License Number</label>
              <input required maxLength={120} value={form.licenseNumber}
                onChange={(e) => set('licenseNumber', e.target.value)} placeholder="e.g. PMDC-12345" />
            </>
          )}

          <label>Notes (optional)</label>
          <textarea rows={3} maxLength={1000} value={form.notes}
            onChange={(e) => set('notes', e.target.value)}
            placeholder="Provisioning context — e.g. approved by hospital HR on 2026-08-04" />

          <button type="submit" disabled={busy} style={{ marginTop: 16 }}>
            {busy ? 'Creating…' : 'Create User'}
          </button>
        </form>

        <p style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 16 }}>
          A user record is written to DynamoDB with a bcrypt-hashed password; an <code>ADMIN_USER_PROVISION</code> audit event is emitted.
          Give the temporary password to the user out-of-band; they should change it after first login.
        </p>
      </div>
    </div>
  );
}
