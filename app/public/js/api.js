/** Client REST minimal (cookie de session géré par le navigateur). */
export async function apiFetch(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin'
  });
  let data = {};
  try { data = await res.json(); } catch { /* corps non JSON */ }
  if (!res.ok) {
    const err = new Error(data.error || `Erreur ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  login: (email, password) => apiFetch('/api/auth/login', { method: 'POST', body: { email, password } }),
  logout: () => apiFetch('/api/auth/logout', { method: 'POST' }),
  me: () => apiFetch('/api/auth/me'),
  users: () => apiFetch('/api/users'),
  createUser: (payload) => apiFetch('/api/users', { method: 'POST', body: payload }),
  patchUser: (id, payload) => apiFetch(`/api/users/${id}`, { method: 'PATCH', body: payload }),
  mails: (filters = {}) => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '' && v != null));
    const s = qs.toString();
    return apiFetch(`/api/mails${s ? `?${s}` : ''}`);
  },
  mail: (id) => apiFetch(`/api/mails/${id}`),
  createMail: (payload) => apiFetch('/api/mails', { method: 'POST', body: payload }),
  patchMail: (id, payload) => apiFetch(`/api/mails/${id}`, { method: 'PATCH', body: payload }),
  act: (id, payload) => apiFetch(`/api/mails/${id}/actions`, { method: 'POST', body: payload }),
  stats: () => apiFetch('/api/stats')
};
