import { createContext, useContext, useEffect, useState } from 'react';
import { api, setAccessToken } from '../services/api.js';

const AuthContext = createContext(null);
const SESSION_KEY = 'ehr_session';

function readSession() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    return parsed && parsed.token && parsed.user ? parsed : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const clearSession = () => {
      localStorage.removeItem(SESSION_KEY);
      setAccessToken(null);
      setUser(null);
    };

    const saved = readSession();
    if (saved) {
      setAccessToken(saved.token);
      setUser(saved.user);
    }
    setLoading(false);

    window.addEventListener('ehr:unauthorized', clearSession);
    return () => window.removeEventListener('ehr:unauthorized', clearSession);
  }, []);

  function startSession(data) {
    const user = {
      userId: data.userId,
      email: data.email,
      role: data.role || 'patient',
      fullName: data.fullName || ''
    };
    setAccessToken(data.token);
    localStorage.setItem(SESSION_KEY, JSON.stringify({ token: data.token, user }));
    setUser(user);
    return user;
  }

  async function login(email, password) {
    const { data } = await api.post('/api/auth/login', { email, password });
    return startSession(data);
  }

  async function register(payload) {
    const { data } = await api.post('/api/auth/register', payload);
    return startSession(data);
  }

  async function logout() {
    try { await api.post('/api/auth/logout'); } catch { /* ignore */ }
    localStorage.removeItem(SESSION_KEY);
    setAccessToken(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
