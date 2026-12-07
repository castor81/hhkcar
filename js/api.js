import { API_BASE } from './config.js';

const KEY = 'hhkcar.session';
let session = null;
try { session = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { /* ignore */ }

export const getSession = () => session;
export function setSession(s) { session = s; try { s ? sessionStorage.setItem(KEY, JSON.stringify(s)) : sessionStorage.removeItem(KEY); } catch { /* ignore */ } }
export const user = () => session?.user;

export class ApiError extends Error { constructor(m, status) { super(m); this.status = status; } }

export async function api(path, { method = 'GET', body, auth = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && session?.token) headers.Authorization = `Bearer ${session.token}`;
  let res;
  try {
    res = await fetch(API_BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError('Nincs kapcsolat a szerverrel. Ellenőrizze az internetkapcsolatot.', 0);
  }
  let data = null;
  try { data = await res.json(); } catch { /* ignore */ }
  if (!res.ok) {
    if (res.status === 401 && auth && session) { setSession(null); window.dispatchEvent(new Event('hhkcar:logout')); }
    throw new ApiError(data?.error || `Hiba (${res.status})`, res.status);
  }
  return data;
}
