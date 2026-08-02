/**
 * In development the Vite proxy forwards /api to localhost:3000, so the base is
 * empty and requests stay same-origin. In production the API lives on Railway,
 * and VITE_API_URL supplies its address at build time.
 */
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

let token = sessionStorage.getItem('bro_token') || null;

export function setToken(t) {
  token = t;
  if (t) sessionStorage.setItem('bro_token', t);
  else sessionStorage.removeItem('bro_token');
}

export async function api(path, options = {}) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (res.status === 401) {
    setToken(null);           // expired or invalid — drop it so the app shows login
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || 'Request failed');
  return data;
}

/**
 * Fetch a binary response and save it. A plain link can't be used because the
 * request needs the Authorization header.
 */
export async function downloadFile(path, filename) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error?.message || 'Download failed');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
