import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

export default function DoctorDashboard() {
  const [data, setData] = useState(null);
  const [notes, setNotes] = useState({ notifications: [], unreadCount: 0 });
  const [err, setErr] = useState('');

  function loadNotifications() {
    return api.get('/api/doctor/notifications')
      .then((r) => setNotes(r.data))
      .catch((e) => setErr(e?.response?.data?.error || 'failed to load notifications'));
  }

  useEffect(() => {
    api.get('/api/doctor/dashboard')
      .then((r) => setData(r.data))
      .catch((e) => setErr(e?.response?.data?.error || 'failed'));
    loadNotifications();
  }, []);

  async function markRead(id) {
    await api.post(`/api/doctor/notifications/${id}/read`).catch(() => {});
    loadNotifications();
  }

  return (
    <div>
      <div className="topbar"><h2>Doctor dashboard</h2></div>
      {err && <div className="error">{err}</div>}
      {!data ? <div>Loading…</div> : (
        <div className="grid">
          <div className="stat"><div className="num">{data.approvedRecordCount}</div><div className="label">Records accessible</div></div>
          <div className="stat"><div className="num">{notes.unreadCount}</div><div className="label">Unread notifications</div></div>
        </div>
      )}
      <div className="card" style={{ marginTop: 16 }}>
        <h3>New record notifications</h3>
        {notes.notifications.length === 0 ? <p>No notifications yet.</p> : (
          <table>
            <thead><tr><th>When</th><th>Message</th><th>Category</th><th></th></tr></thead>
            <tbody>
              {notes.notifications.map((n) => (
                <tr key={n.notificationId} style={{ fontWeight: n.read ? 'normal' : 600 }}>
                  <td>{new Date(n.createdAt).toLocaleString()}</td>
                  <td>{n.message}</td>
                  <td>{n.recordCategory}</td>
                  <td>{n.read ? 'Read' : <button className="secondary" onClick={() => markRead(n.notificationId)}>Mark read</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
