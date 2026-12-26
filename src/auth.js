/* src/auth.js — sign-in through hachi-core's GitHub login, check, sign-out.
   The server address is fixed on purpose: unlike the old quiz there is no ?api= override,
   because the token carries the same power as Dash's admin login. */

export const API = 'https://hachi-core-685554938840.asia-northeast1.run.app';
export const APP_URL = 'https://hachi-org.github.io/study/';
export const JWT_KEY = 'study.jwt';

export function loginUrl() { return `${API}/auth/login?return=${encodeURIComponent(APP_URL)}`; }

/* Takes ?token= off the address first (so it never stays in history), then keeps it. */
export function captureToken({ location, history, storage }) {
  const url = new URL(location.href);
  const token = url.searchParams.get('token');
  if (!token) return null;
  url.searchParams.delete('token');
  history.replaceState(null, '', url.pathname + url.search + url.hash);
  storage.setItem(JWT_KEY, token);
  return token;
}

export function getJwt(storage) { return storage.getItem(JWT_KEY) || ''; }
export function signOut(storage) { storage.removeItem(JWT_KEY); }

/* Reads the token's payload without checking its signature (the server checks it). */
export function decodeJwt(jwt) {
  try {
    const b64 = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(b64 + '='.repeat((4 - b64.length % 4) % 4)));
  } catch { return null; }
}

/* Result: {state:'ok', user} | {state:'offline', user} | {state:'login'} | {state:'denied', user}.
   - 200 with role admin → ok. Any other role → denied (the token is dropped).
   - 401 → the token is dropped; the unsent outbox is kept for the next sign-in.
   - No network → offline if the token has not expired and a local copy exists; else login. */
export async function verify({ storage, fetch, now = Date.now(), hasCache = () => false }) {
  const jwt = getJwt(storage);
  if (!jwt) return { state: 'login' };
  let r;
  try {
    r = await fetch(`${API}/auth/verify`, { headers: { Authorization: `Bearer ${jwt}` } });
  } catch {
    const p = decodeJwt(jwt);
    if (p && p.exp * 1000 > now && hasCache(p.sub)) {
      return { state: 'offline', user: { sub: p.sub, name: p.name, avatar: p.avatar, role: p.role || 'admin' } };
    }
    return { state: 'login' };
  }
  if (r.status === 401) { signOut(storage); return { state: 'login' }; }
  if (!r.ok) return { state: 'login' };
  const { user } = await r.json();
  if (!user || user.role !== 'admin') { signOut(storage); return { state: 'denied', user }; }
  return { state: 'ok', user };
}
