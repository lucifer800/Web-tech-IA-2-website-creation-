export const API_URL =
  import.meta.env.VITE_API_URL || 'https://energy-cup-backend-192e.onrender.com';

export const HCAPTCHA_SITE_KEY =
  import.meta.env.VITE_HCAPTCHA_SITE_KEY || 'f7426ac4-51b0-4e14-b6f4-79aa02627ada';

const ADMIN_KEY = 'ec27_admin_token';
const TEAM_KEY = 'ec27_team_token';
// Kept apart from the organiser's token on purpose: a secretary signing in on
// a shared phone must not inherit, or hand on, admin rights.
const STAFF_KEY = 'ec27_staff_token';

export const adminToken = {
  get: () => localStorage.getItem(ADMIN_KEY),
  set: t => localStorage.setItem(ADMIN_KEY, t),
  clear: () => localStorage.removeItem(ADMIN_KEY),
};

export const teamToken = {
  get: () => localStorage.getItem(TEAM_KEY),
  set: t => localStorage.setItem(TEAM_KEY, t),
  clear: () => localStorage.removeItem(TEAM_KEY),
};

export const staffToken = {
  get: () => localStorage.getItem(STAFF_KEY),
  set: t => localStorage.setItem(STAFF_KEY, t),
  clear: () => localStorage.removeItem(STAFF_KEY),
};

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body || {};
  }
}

// Render's free tier sleeps, so the first request of a session can take ~50s.
export async function api(path, { method = 'GET', body, token, timeout = 90000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new ApiError(data.error || `Server returned ${res.status}`, res.status, data);
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err.name === 'AbortError') {
      throw new ApiError('Request timed out. The server may be waking up — try again in 30 seconds.', 0);
    }
    throw new ApiError('Could not reach the server. Check your connection.', 0);
  } finally {
    clearTimeout(timer);
  }
}

export async function download(path, token, filename) {
  const res = await fetch(`${API_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new ApiError('Export failed', res.status);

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

export const rupees = n => `₹${Number(n || 0).toLocaleString('en-IN')}`;
