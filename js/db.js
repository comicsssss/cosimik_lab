// Database locale (IndexedDB) di Cosimik Lab.
//
// L'app lavora SEMPRE su questo database: è veloce e funziona senza rete.
// Lo step 2 aggiungerà la sincronizzazione con Supabase usando i campi:
//   updatedAt  quando il record è stato modificato l'ultima volta
//   deletedAt  null, oppure la data di eliminazione ("eliminazione logica":
//              un record non si cancella davvero, così anche gli altri
//              dispositivi vengono a sapere che va tolto)
//   dirty      1 = modifica non ancora inviata al cloud, 0 = già inviata
//              (numero e non true/false: IndexedDB non accetta i booleani negli indici)

import { uuid, nowISO } from './utils.js';
import { SEED_EXERCISES, SEED_VERSION } from './seed.js';

export const DB_NAME = 'gymtracker'; // nome tecnico, non visibile all'utente
export const DB_VERSION = 1;

/** Archivi i cui record vanno sincronizzati con il cloud. */
export const SYNC_STORES = ['exercises', 'routines', 'sessions', 'sets'];

// ---------------------------------------------------------------------------
// Migrazioni: una funzione per ogni versione del database.
// Per le versioni future (V2 peso corporeo, V3 dieta...) basta aggiungere
// qui la funzione "2: (db, tx) => {...}" e aumentare DB_VERSION.
// I dati già presenti NON vengono toccati.
// ---------------------------------------------------------------------------
const MIGRATIONS = {
  1(db) {
    const exercises = db.createObjectStore('exercises', { keyPath: 'id' });
    exercises.createIndex('muscleGroup', 'muscleGroup');
    exercises.createIndex('name', 'name');
    exercises.createIndex('dirty', 'dirty');

    const routines = db.createObjectStore('routines', { keyPath: 'id' });
    routines.createIndex('dirty', 'dirty');

    const sessions = db.createObjectStore('sessions', { keyPath: 'id' });
    sessions.createIndex('startedAt', 'startedAt');
    sessions.createIndex('dirty', 'dirty');

    const sets = db.createObjectStore('sets', { keyPath: 'id' });
    sets.createIndex('sessionId', 'sessionId');
    sets.createIndex('exerciseId', 'exerciseId');
    sets.createIndex('dirty', 'dirty');

    // Impostazioni interne (es. data dell'ultima sincronizzazione)
    db.createObjectStore('meta', { keyPath: 'key' });
  },
};

// ---------------------------------------------------------------------------
// Apertura
// ---------------------------------------------------------------------------
let dbPromise = null;

/** Apre (o crea/aggiorna) il database. Chiamata una sola volta, poi riusa la connessione. */
export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('Questo browser non supporta il salvataggio locale dei dati (IndexedDB).'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      for (let v = event.oldVersion + 1; v <= event.newVersion; v++) {
        MIGRATIONS[v](db, request.transaction);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // Se un'altra scheda dell'app aggiorna il database, chiudiamo questa connessione.
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error('Impossibile aprire il database.'));
    request.onblocked = () => reject(new Error('Database bloccato: chiudi le altre schede dell\'app e ricarica.'));
  }).catch((err) => { dbPromise = null; throw err; });
  return dbPromise;
}

// ---------------------------------------------------------------------------
// Utilità interne
// ---------------------------------------------------------------------------
const reqToPromise = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Esegue fn(store) dentro una transazione e restituisce il risultato a transazione conclusa. */
async function withStore(storeName, mode, fn) {
  const db = await openDB();
  const tx = db.transaction(storeName, mode);
  const finished = new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Operazione annullata.'));
  });
  const result = await fn(tx.objectStore(storeName));
  await finished;
  return result;
}

const isDeleted = (record) => record && record.deletedAt;

/** Un record di serie (esercizio non personalizzato) non va mai inviato al cloud. */
const isSeedRecord = (storeName, record) => storeName === 'exercises' && record.isCustom === false;

// ---------------------------------------------------------------------------
// Lettura
// ---------------------------------------------------------------------------

/** Tutti i record dell'archivio, esclusi quelli eliminati. */
export async function getAll(storeName) {
  const all = await withStore(storeName, 'readonly', (s) => reqToPromise(s.getAll()));
  return all.filter((r) => !isDeleted(r));
}

/** Un record per id (undefined se non esiste o è eliminato). */
export async function getById(storeName, id) {
  const rec = await withStore(storeName, 'readonly', (s) => reqToPromise(s.get(id)));
  return isDeleted(rec) ? undefined : rec;
}

/** Record che hanno un certo valore in un indice (es. le serie di una sessione). Esclude gli eliminati. */
export async function getByIndex(storeName, indexName, value) {
  const found = await withStore(storeName, 'readonly', (s) => reqToPromise(s.index(indexName).getAll(value)));
  return found.filter((r) => !isDeleted(r));
}

// ---------------------------------------------------------------------------
// Scrittura (applica da sola updatedAt, deletedAt e dirty)
// ---------------------------------------------------------------------------

/** Crea o aggiorna un record. Se manca l'id ne genera uno. Restituisce il record salvato. */
export async function save(storeName, record) {
  const rec = {
    ...record,
    id: record.id || uuid(),
    updatedAt: nowISO(),
    deletedAt: record.deletedAt ?? null,
  };
  rec.dirty = isSeedRecord(storeName, rec) ? 0 : 1;
  await withStore(storeName, 'readwrite', (s) => reqToPromise(s.put(rec)));
  notifyChange(storeName, rec);
  return rec;
}

/** Avvisa la sincronizzazione che c'è qualcosa di nuovo da inviare. */
function notifyChange(storeName, rec) {
  if (SYNC_STORES.includes(storeName) && !isSeedRecord(storeName, rec)) {
    window.dispatchEvent(new CustomEvent('data-changed', { detail: { store: storeName } }));
  }
}

/** Eliminazione LOGICA: il record resta nel database con deletedAt valorizzato. */
export async function remove(storeName, id) {
  return withStore(storeName, 'readwrite', async (s) => {
    const rec = await reqToPromise(s.get(id));
    if (!rec) return false;
    if (isSeedRecord(storeName, rec)) {
      throw new Error('Gli esercizi di serie non si possono eliminare.');
    }
    const now = nowISO();
    await reqToPromise(s.put({ ...rec, deletedAt: now, updatedAt: now, dirty: 1 }));
    return true;
  }).then((done) => {
    if (done) notifyChange(storeName, { isCustom: true });
    return done;
  });
}

// ---------------------------------------------------------------------------
// Funzioni per la sincronizzazione (usate dallo step 2)
// ---------------------------------------------------------------------------

/** Record da inviare al cloud (compresi quelli eliminati, perché anche l'eliminazione va comunicata). */
export async function getDirty(storeName) {
  return withStore(storeName, 'readonly', (s) => reqToPromise(s.index('dirty').getAll(1)));
}

/** Un record per id, ANCHE se eliminato (serve alla sincronizzazione per confrontare le versioni). */
export async function getRecord(storeName, id) {
  return withStore(storeName, 'readonly', (s) => reqToPromise(s.get(id)));
}

/** Quante modifiche aspettano di essere inviate al cloud (somma di tutti gli archivi). */
export async function countDirty() {
  let total = 0;
  for (const name of SYNC_STORES) {
    total += await withStore(name, 'readonly', (s) => reqToPromise(s.index('dirty').count(1)));
  }
  return total;
}

/**
 * Registra che un record è stato inviato al cloud.
 * - serverUpdatedAt: la data che il SERVER ha assegnato al record; serve a riconoscere,
 *   al prossimo scarico, che il record "in arrivo" è solo l'eco di ciò che abbiamo inviato noi.
 * - dirty torna a 0 solo se nel frattempo il record non è stato modificato di nuovo
 *   (stesso updatedAt), altrimenti la nuova modifica andrebbe persa.
 * Restituisce true se il record risulta ora sincronizzato.
 */
export async function markSynced(storeName, id, updatedAt, serverUpdatedAt = null) {
  return withStore(storeName, 'readwrite', async (s) => {
    const rec = await reqToPromise(s.get(id));
    if (!rec) return false;
    const unchanged = rec.updatedAt === updatedAt;
    await reqToPromise(s.put({
      ...rec,
      serverUpdatedAt: serverUpdatedAt ?? rec.serverUpdatedAt ?? null,
      dirty: unchanged ? 0 : rec.dirty,
    }));
    return unchanged;
  });
}

/**
 * Salva un record arrivato dal cloud (senza toccare le date) e lo segna come già sincronizzato.
 * I campi che esistono solo su questo dispositivo (es. il "piano" di un allenamento in corso)
 * vengono conservati.
 */
export async function saveFromRemote(storeName, record) {
  return withStore(storeName, 'readwrite', async (s) => {
    const existing = await reqToPromise(s.get(record.id));
    const rec = { ...(existing || {}), ...record, dirty: 0, serverUpdatedAt: record.updatedAt };
    await reqToPromise(s.put(rec));
    return rec;
  });
}

/** Salva molti record in una sola operazione (usata dall'importazione). */
export async function saveMany(storeName, records) {
  const now = nowISO();
  const prepared = records.map((r) => {
    const rec = { ...r, id: r.id || uuid(), updatedAt: now, deletedAt: r.deletedAt ?? null };
    rec.dirty = isSeedRecord(storeName, rec) ? 0 : 1;
    return rec;
  });
  await withStore(storeName, 'readwrite', async (s) => {
    for (const rec of prepared) await reqToPromise(s.put(rec));
  });
  if (prepared.some((r) => !isSeedRecord(storeName, r))) notifyChange(storeName, { isCustom: true });
  return prepared.length;
}

/**
 * Cancella tutti i dati dell'utente (gli esercizi di serie restano).
 * - propagate = true: eliminazione logica, che la sincronizzazione porta anche sul cloud e sugli altri dispositivi.
 * - propagate = false: i record vengono rimossi solo da questo dispositivo.
 */
export async function wipeUserData({ propagate }) {
  const now = nowISO();
  let count = 0;
  for (const name of SYNC_STORES) {
    await withStore(name, 'readwrite', async (s) => {
      const all = await reqToPromise(s.getAll());
      for (const rec of all) {
        if (isSeedRecord(name, rec)) continue;
        if (propagate) {
          if (rec.deletedAt) continue;
          await reqToPromise(s.put({ ...rec, deletedAt: now, updatedAt: now, dirty: 1 }));
        } else {
          await reqToPromise(s.delete(rec.id));
        }
        count++;
      }
    });
  }
  if (propagate && count) notifyChange('sets', { isCustom: true });
  return count;
}

/** Legge un record dell'archivio "meta" (restituisce undefined se non esiste). */
export async function getMeta(key) {
  const row = await withStore('meta', 'readonly', (s) => reqToPromise(s.get(key)));
  return row ? row.value : undefined;
}

/** Scrive un valore nell'archivio "meta". */
export async function setMeta(key, value) {
  await withStore('meta', 'readwrite', (s) => reqToPromise(s.put({ key, value })));
}

// ---------------------------------------------------------------------------
// Informazioni di servizio
// ---------------------------------------------------------------------------

/** Numero di record (non eliminati / eliminati / da sincronizzare) per ogni archivio. */
export async function getStats() {
  const stats = {};
  for (const name of SYNC_STORES) {
    const all = await withStore(name, 'readonly', (s) => reqToPromise(s.getAll()));
    stats[name] = {
      attivi: all.filter((r) => !isDeleted(r)).length,
      eliminati: all.filter(isDeleted).length,
      daInviare: all.filter((r) => r.dirty === 1).length,
    };
  }
  return stats;
}

// ---------------------------------------------------------------------------
// Caricamento iniziale degli esercizi
// ---------------------------------------------------------------------------

/**
 * Salva gli esercizi del catalogo scaricato. Come quelli di serie NON sono "personalizzati":
 * restano solo su questo dispositivo (dirty=0) e non vengono mai inviati al cloud.
 */
export async function saveCatalog(records) {
  await withStore('exercises', 'readwrite', async (s) => {
    for (const rec of records) await reqToPromise(s.put(rec));
  });
}

/** Al primo avvio (o quando SEED_VERSION aumenta) carica l'elenco di esercizi di serie. */
export async function seedIfNeeded() {
  const done = await getMeta('seedVersion');
  if (done >= SEED_VERSION) return false;

  await withStore('exercises', 'readwrite', async (s) => {
    // Non sovrascriviamo un esercizio di serie già presente (potrebbe arrivare da un import)
    for (const ex of SEED_EXERCISES) {
      const existing = await reqToPromise(s.get(ex.id));
      if (!existing) await reqToPromise(s.put(ex));
    }
  });
  await setMeta('seedVersion', SEED_VERSION);
  return true;
}
