// Sincronizzazione tra il database locale (IndexedDB) e Supabase.
//
// Principio "local-first": l'app legge e scrive sempre in locale. Questo modulo, in
// background, INVIA al cloud le modifiche (push) e SCARICA quelle fatte altrove (pull).
//
//  Ad ogni sincronizzazione si fa prima il PULL e poi il PUSH.
//  PULL  righe con updated_at più recente dell'ultimo scarico -> salvate in locale.
//  PUSH  record con dirty=1 -> upsert su Supabase, a lotti. Poi dirty=0.
//  CONFLITTI  vince l'ultima scrittura ("last write wins"): se lo stesso record è stato
//             modificato qui (non ancora inviato) e altrove, resta la versione più recente.
//  ELIMINAZIONI  viaggiano come deletedAt: il record non sparisce, viene solo marcato.
//
// Gli esercizi di serie (isCustom=false) non vengono mai sincronizzati.

import { SUPABASE_URL, SUPABASE_KEY, SUPABASE_CONFIGURED } from './config.js';
import * as db from './db.js';
import * as auth from './auth.js';

const PUSH_BATCH = 200;
const PULL_PAGE = 500;
const STORES = ['exercises', 'routines', 'sessions', 'sets']; // ordine di invio

// Corrispondenza tra i campi locali (camelCase) e le colonne del database (snake_case).
// [campoLocale, colonna, valorePredefinito]. NB: updated_at NON si invia, lo decide il server.
const MAPPING = {
  exercises: {
    fields: [['id', 'id'], ['name', 'name', ''], ['muscleGroup', 'muscle_group', ''],
      ['equipment', 'equipment', null], ['notes', 'notes', null], ['deletedAt', 'deleted_at', null]],
    onPull: { isCustom: true },
  },
  routines: {
    fields: [['id', 'id'], ['name', 'name', ''], ['isActive', 'is_active', false], ['days', 'days', []],
      ['createdAt', 'created_at', () => new Date().toISOString()], ['deletedAt', 'deleted_at', null]],
    onPull: {},
  },
  sessions: {
    fields: [['id', 'id'], ['routineId', 'routine_id', null], ['dayId', 'day_id', null],
      ['dayName', 'day_name', null], ['startedAt', 'started_at'], ['endedAt', 'ended_at', null],
      ['notes', 'notes', null], ['deletedAt', 'deleted_at', null]],
    onPull: {},
  },
  sets: {
    fields: [['id', 'id'], ['sessionId', 'session_id'], ['exerciseId', 'exercise_id'],
      ['setNumber', 'set_number'], ['reps', 'reps'], ['weightKg', 'weight_kg'],
      ['completedAt', 'completed_at'], ['deletedAt', 'deleted_at', null]],
    onPull: {},
  },
};

/** Record locale -> riga per Supabase. */
export function toRemote(store, rec) {
  const row = {};
  for (const [local, column, fallback] of MAPPING[store].fields) {
    let value = rec[local];
    if (value === undefined || value === null) {
      value = typeof fallback === 'function' ? fallback() : fallback;
    }
    row[column] = value === undefined ? null : value;
  }
  return row;
}

/** Riga di Supabase -> record locale. */
export function fromRemote(store, row) {
  const rec = { ...MAPPING[store].onPull };
  for (const [local, column] of MAPPING[store].fields) rec[local] = row[column] ?? null;
  rec.updatedAt = row.updated_at;
  return rec;
}

// ---------------------------------------------------------------------------
// Stato (mostrato nell'interfaccia)
// ---------------------------------------------------------------------------
let state = { status: 'idle', pending: 0, lastSyncAt: null, error: null };

export const getState = () => state;

function setState(patch) {
  state = { ...state, ...patch };
  window.dispatchEvent(new CustomEvent('sync-state', { detail: state }));
}

async function refreshPending() {
  try { setState({ pending: await db.countDirty() }); } catch { /* niente */ }
}

// ---------------------------------------------------------------------------
// Chiamate al database remoto
// ---------------------------------------------------------------------------
class SyncHttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function api(path, { method = 'GET', body, prefer, canRetryAuth = true } = {}) {
  const token = await auth.getAccessToken();
  if (!token) throw new auth.AuthError('Non hai effettuato l\'accesso.');
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && canRetryAuth) {
    await auth.refresh(); // se fallisce, auth.js esce dall'account
    return api(path, { method, body, prefer, canRetryAuth: false });
  }
  if (!res.ok) {
    let message = `Errore ${res.status}`;
    try { const j = await res.json(); message = j.message || j.hint || message; } catch { /* niente */ }
    throw new SyncHttpError(res.status, message);
  }
  return res.status === 204 ? null : res.json();
}

// ---------------------------------------------------------------------------
// PUSH
// ---------------------------------------------------------------------------
async function pushBatch(store, records) {
  const rows = records.map((r) => toRemote(store, r));
  const result = await api(`${store}?on_conflict=id&select=id,updated_at`, {
    method: 'POST',
    body: rows,
    prefer: 'resolution=merge-duplicates,return=representation',
  });
  const serverDates = new Map(result.map((r) => [r.id, r.updated_at]));
  for (const rec of records) {
    await db.markSynced(store, rec.id, rec.updatedAt, serverDates.get(rec.id) ?? null);
  }
}

/** Invia tutte le modifiche locali. Restituisce quanti record il server ha rifiutato. */
export async function pushAll() {
  let rejected = 0;
  for (const store of STORES) {
    const dirty = await db.getDirty(store);
    for (let i = 0; i < dirty.length; i += PUSH_BATCH) {
      const batch = dirty.slice(i, i + PUSH_BATCH);
      try {
        await pushBatch(store, batch);
      } catch (err) {
        const clientError = err instanceof SyncHttpError && err.status >= 400 && err.status < 500
          && err.status !== 401 && err.status !== 429;
        if (!clientError) throw err; // rete, server o accesso: si riprova più tardi
        // Un record non valido non deve bloccare tutti gli altri: li proviamo uno per uno.
        for (const rec of batch) {
          try { await pushBatch(store, [rec]); } catch (e) {
            if (!(e instanceof SyncHttpError) || e.status >= 500 || e.status === 401 || e.status === 429) throw e;
            rejected++;
            console.error(`Record rifiutato dal server (${store}, ${rec.id}):`, e.message);
          }
        }
      }
    }
  }
  return rejected;
}

// ---------------------------------------------------------------------------
// PULL
// ---------------------------------------------------------------------------
async function applyRemoteRow(store, row) {
  const local = await db.getRecord(store, row.id);
  if (local && local.dirty === 1) {
    // Abbiamo una modifica locale non ancora inviata.
    if (local.serverUpdatedAt === row.updated_at) return false; // è solo l'eco di ciò che abbiamo inviato noi
    if (Date.parse(row.updated_at) <= Date.parse(local.updatedAt)) return false; // la nostra è più recente: resta
    console.warn(`Conflitto su ${store} ${row.id}: vince la versione più recente (quella del cloud).`);
  }
  await db.saveFromRemote(store, fromRemote(store, row));
  return true;
}

async function pullStore(store) {
  const metaKey = `lastPullAt_${store}`;
  const last = (await db.getMeta(metaKey)) || null;
  let newest = last;
  let offset = 0;
  let applied = 0;
  for (;;) {
    let query = `${store}?select=*&order=updated_at.asc,id.asc&limit=${PULL_PAGE}&offset=${offset}`;
    if (last) query += `&updated_at=gt.${encodeURIComponent(last)}`; // il "+" del fuso orario va codificato
    const rows = await api(query);
    for (const row of rows) {
      if (await applyRemoteRow(store, row)) applied++;
      newest = row.updated_at; // le righe arrivano in ordine: l'ultima è la più recente
    }
    if (rows.length < PULL_PAGE) break;
    offset += PULL_PAGE;
  }
  if (newest !== last) await db.setMeta(metaKey, newest);
  return applied;
}

/** Scarica le novità dal cloud. Restituisce quanti record locali sono stati aggiornati. */
export async function pullAll() {
  let applied = 0;
  for (const store of STORES) applied += await pullStore(store);
  return applied;
}

// ---------------------------------------------------------------------------
// Sincronizzazione completa
// ---------------------------------------------------------------------------
let running = false;
let rerunRequested = false;
let timer = null;
let retryTimer = null;
let failures = 0;

const isNetworkError = (err) => err instanceof TypeError; // fetch senza rete

function scheduleSync(delayMs) {
  clearTimeout(timer);
  timer = setTimeout(() => syncNow(), delayMs);
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  const delay = Math.min(5 * 60_000, 5_000 * 2 ** (failures - 1)); // 5 s, 10 s, 20 s ... max 5 min
  retryTimer = setTimeout(() => syncNow(), delay);
}

/** Esegue una sincronizzazione (mai due in parallelo). */
export async function syncNow() {
  if (!SUPABASE_CONFIGURED || !auth.isLoggedIn()) {
    setState({ status: 'disabled', error: null });
    return state;
  }
  if (!navigator.onLine) {
    await refreshPending();
    setState({ status: 'offline' });
    return state;
  }
  if (running) { rerunRequested = true; return state; }

  running = true;
  clearTimeout(retryTimer);
  setState({ status: 'syncing', error: null });
  try {
    // Prima SCARICA, poi INVIA: così una nostra modifica vecchia, fatta offline, non
    // sovrascrive una modifica più recente fatta da un altro dispositivo.
    const received = await pullAll();
    const rejected = await pushAll();
    failures = 0;
    const pending = await db.countDirty();
    setState({
      status: rejected ? 'error' : (pending ? 'pending' : 'ok'),
      pending,
      lastSyncAt: new Date().toISOString(),
      error: rejected ? `${rejected} modifiche rifiutate dal server (dettagli nella console del browser).` : null,
    });
    if (received) window.dispatchEvent(new CustomEvent('data-synced', { detail: { received } }));
  } catch (err) {
    failures++;
    await refreshPending();
    if (isNetworkError(err) && !navigator.onLine) {
      setState({ status: 'offline' });
    } else {
      console.error('Errore di sincronizzazione:', err);
      setState({
        status: 'error',
        error: isNetworkError(err) ? 'Server non raggiungibile.' : err.message,
      });
    }
    if (auth.isLoggedIn()) scheduleRetry();
  } finally {
    running = false;
    if (rerunRequested) { rerunRequested = false; scheduleSync(1000); }
  }
  return state;
}

// ---------------------------------------------------------------------------
// Quando sincronizzare
// ---------------------------------------------------------------------------
let started = false;

export function startSync() {
  if (started) return;
  started = true;
  window.addEventListener('online', () => syncNow());
  window.addEventListener('offline', async () => { await refreshPending(); setState({ status: 'offline' }); });
  window.addEventListener('data-changed', async () => { // dopo ogni salvataggio, con calma
    await refreshPending();
    // Non resta scritto "Sincronizzato" mentre c'è qualcosa in coda
    if (state.status === 'ok' || state.status === 'idle') setState({ status: 'pending' });
    scheduleSync(3000);
  });
  window.addEventListener('auth-changed', () => syncNow());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
  setInterval(() => { if (!document.hidden) syncNow(); }, 60_000);
  refreshPending();
  syncNow();
}
