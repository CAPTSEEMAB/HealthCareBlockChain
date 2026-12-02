import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';

export default function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({
    email: '', password: '', fullName: ''
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  async function submit(e) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const payload = { ...form, role: 'patient' };
      await register(payload);
      nav('/');
    } catch (e) {
      setErr(e?.response?.data?.error || 'Registration failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center-card card">
      <h2>Create an account</h2>
      <form onSubmit={submit}>
        <label>Full name</label>
        <input required value={form.fullName} onChange={(e) => set('fullName', e.target.value)} />
        <label>Email</label>
        <input type="email" required value={form.email} onChange={(e) => set('email', e.target.value)} />
        <label>Password (min 8 chars)</label>
        <input type="password" minLength={8} required value={form.password} onChange={(e) => set('password', e.target.value)} />
        <p style={{ marginTop: 10, color: '#94a3b8', fontSize: '0.9rem' }}>
          Self-registration creates a <strong>patient</strong> account. Doctor, admin and auditor
          identities are provisioned by administrators.
        </p>
        {err && <div className="error">{err}</div>}
        <button type="submit" disabled={busy} style={{ marginTop: 16, width: '100%' }}>
          {busy ? 'Creating…' : 'Create account'}
        </button>
      </form>
      <p style={{ marginTop: 16, color: '#94a3b8' }}>
        Have an account? <Link to="/login">Sign in</Link>
      </p>
    </div>
  );
}
