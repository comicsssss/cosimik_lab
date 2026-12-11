// Accesso (login) con email e "link magico", senza librerie esterne.
//
// Come funziona:
//  1. scrivi la tua email e premi "Inviami il link";
//  2. Supabase ti manda un'email con un link;
//  3. cliccando il link torni sull'app e l'indirizzo contiene i "gettoni" di accesso:
//     handleRedirect() li legge, li salva su questo dispositivo e pulisce l'indirizzo;
//  4. da quel momento l'app resta collegata e rinnova da sola l'accesso (refresh).
//
// La sessione è salvata in localStorage di questo browser.

import { SUPABASE_URL, SUPABASE_KEY, SUPABASE_CONFIGURED } from './config.js';

const SESSION_KEY = 'cosimik-auth';
const SKIP_KEY = 'cosimik-skip-login';

let session = loadSession();
let redirectError = null;

function loadSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch { return null; }
}

function persist(next) {
  session = next;
  try {
    if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else localStorage.removeItem(SESSION_KEY);
  } catch (err) { console.warn('Impossibile salvare la sessione', err); }
}

function emitChange() {
  window.dispatchEvent(new Event('auth-changed'));
}

// Se l'accesso cambia in un'altra scheda dell'app (es. hai cliccato il link nell'email), ce ne accorgiamo.
window.addEventListener('storage', (e) => {
  if (e.key === SESSION_KEY) { session = loadSession(); emitChange(); }
});

export class AuthError extends Error {}

// ---------------------------------------------------------------------------
// Stato
// ---------------------------------------------------------------------------
export const isConfigured = () => SUPABASE_CONFIGURED;
export const isLoggedIn = () => Boolean(session && session.refresh_token);
export const getUser = () => (session ? session.user : null);

/** True se l'app deve mostrare la schermata di login. */
export function authRequired() {
  return SUPABASE_CONFIGURED && !isLoggedIn() && localStorage.getItem(SKIP_KEY) !== '1';
}

/** "Continua senza accedere": l'app funziona solo su questo dispositivo, senza cloud. */
export function skipLogin() {
  try { localStorage.setItem(SKIP_KEY, '1'); } catch { /* niente */ }
  emitChange();
}

export function clearSkip() {
  try { localStorage.removeItem(SKIP_KEY); } catch { /* niente */ }
}

/** Messaggio d'errore arrivato dal link dell'email (es. link scaduto), da mostrare una volta sola. */
export function consumeRedirectError() {
  const msg = redirectError;
  redirectError = null;
  return msg;
}

// ---------------------------------------------------------------------------
// Chiamate al servizio di accesso di Supabase
// ---------------------------------------------------------------------------
async function authFetch(path, { method = 'POST', body, token } = {}) {
  const headers = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
}

async function readError(res) {
  try {
    const j = await res.json();
    return j.msg || j.message || j.error_description || j.error || `Errore ${res.status}`;
  } catch { return `Errore ${res.status}`; }
}

/** Chiede a Supabase di inviare il link magico all'indirizzo indicato. */
export async function sendMagicLink(email) {
  // Il link nell'email riporterà qui, alla stessa pagina da cui parte la richiesta.
  const redirectTo = location.origin + location.pathname;
  let res;
  try {
    res = await authFetch(`otp?redirect_to=${encodeURIComponent(redirectTo)}`, {
      body: { email, create_user: true },
    });
  } catch {
    throw new AuthError('Non riesco a raggiungere Supabase. Controlla la connessione e riprova.');
  }
  if (res.ok) return true;
  if (res.status === 429) {
    throw new AuthError('Hai richiesto troppe email in poco tempo. Aspetta qualche minuto e riprova.');
  }
  throw new AuthError(await readError(res));
}

async function fetchUser(accessToken) {
  const res = await authFetch('user', { method: 'GET', token: accessToken });
  if (!res.ok) throw new AuthError(await readError(res));
  return res.json();
}

/**
 * Da chiamare all'avvio, PRIMA del router: se l'indirizzo contiene i gettoni di accesso
 * (arrivo dal link dell'email) li salva; se contiene un errore lo memorizza.
 * Restituisce true se è stato fatto un accesso.
 */
export async function handleRedirect() {
  const raw = location.hash.startsWith('#') ? location.hash.slice(1) : '';
  if (!raw.includes('access_token=') && !raw.includes('error=')) return false;

  const params = new URLSearchParams(raw);
  // Puliamo subito l'indirizzo: i gettoni non devono restare visibili o nella cronologia.
  history.replaceState(null, '', location.pathname + location.search + '#/home');

  if (params.get('error')) {
    const code = params.get('error_code') || params.get('error');
    redirectError = code === 'otp_expired'
      ? 'Il link è scaduto o è già stato usato. Richiedine uno nuovo.'
      : (params.get('error_description') || 'Accesso non riuscito.').replace(/\+/g, ' ');
    return false;
  }

  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  const expiresIn = Number(params.get('expires_in')) || 3600;
  try {
    const user = await fetchUser(accessToken);
    persist({
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_at: Math.floor(Date.now() / 1000) + expiresIn,
      user: { id: user.id, email: user.email },
    });
    clearSkip();
    emitChange();
    return true;
  } catch (err) {
    redirectError = `Accesso non riuscito: ${err.message}`;
    return false;
  }
}

// ---------------------------------------------------------------------------
// Rinnovo automatico dell'accesso
// ---------------------------------------------------------------------------
let refreshing = null;

/** Rinnova i gettoni. Se Supabase li rifiuta, l'accesso è scaduto davvero: si esce. */
export function refresh() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    if (!session) throw new AuthError('Non hai effettuato l\'accesso.');
    const res = await authFetch('token?grant_type=refresh_token', {
      body: { refresh_token: session.refresh_token },
    });
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      persist(null);
      emitChange();
      throw new AuthError('Accesso scaduto: effettua di nuovo il login.');
    }
    if (!res.ok) throw new AuthError(await readError(res));
    const j = await res.json();
    persist({
      access_token: j.access_token,
      refresh_token: j.refresh_token || session.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + (Number(j.expires_in) || 3600),
      user: j.user ? { id: j.user.id, email: j.user.email } : session.user,
    });
    return session.access_token;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

/** Gettone valido per le chiamate al database (lo rinnova se sta per scadere). */
export async function getAccessToken() {
  if (!session) return null;
  const secondsLeft = session.expires_at - Math.floor(Date.now() / 1000);
  if (secondsLeft > 60) return session.access_token;
  try {
    return await refresh();
  } catch (err) {
    // Senza rete non possiamo rinnovare: se il gettone vale ancora, proviamo a usarlo.
    if (err instanceof AuthError || secondsLeft <= 0) throw err;
    return session.access_token;
  }
}

/** Esce dall'account. I dati già presenti su questo dispositivo restano. */
export async function signOut() {
  const token = session && session.access_token;
  persist(null);
  emitChange();
  if (token) {
    try { await authFetch('logout', { token }); } catch { /* senza rete va bene lo stesso */ }
  }
}
