import axios from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL || 'https://ibvaplb3r3.execute-api.us-east-1.amazonaws.com/prod';
let accessToken = null;
let refreshPromise = null;

export const api = axios.create({ baseURL });

export function setAccessToken(token) {
  accessToken = token || null;
}

api.interceptors.request.use((cfg) => {
  if (accessToken) cfg.headers.Authorization = `Bearer ${accessToken}`;
  return cfg;
});

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const request = err.config;
    const url = String(request?.url || '');
    const isAuthBootstrap = ['/api/auth/login', '/api/auth/register', '/api/auth/refresh']
      .some((path) => url.endsWith(path));

    if (err?.response?.status === 401 && request && !request._retry && !isAuthBootstrap) {
      request._retry = true;
      try {
        refreshPromise ||= api.post('/api/auth/refresh')
          .then(({ data }) => {
            setAccessToken(data.token);
            return data.token;
          })
          .finally(() => {
            refreshPromise = null;
          });
        const token = await refreshPromise;
        request.headers.Authorization = `Bearer ${token}`;
        return api(request);
      } catch {
        setAccessToken(null);
        window.dispatchEvent(new Event('ehr:unauthorized'));
      }
    }
    return Promise.reject(err);
  }
);
