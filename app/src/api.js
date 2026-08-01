// Minimal API client. Token kept in memory + sessionStorage survives refresh.
let token = sessionStorage.getItem('bro_token') || null;

export function setToken(t) {
  token = t;
  if (t) sessionStorage.setItem('bro_token', t);
  else sessionStorage.removeItem('bro_token');
}

export async function api(path, options = {}) {
  const res = await fetch(`/api/v1${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || 'Request failed');
  return data;
}
