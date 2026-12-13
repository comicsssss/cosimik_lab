// Catalogo esteso di esercizi (oltre ai 60 di serie), con foto e istruzioni.
//
// Fonte: "free-exercise-db" (https://github.com/yuhonas/free-exercise-db), pubblico dominio
// (licenza Unlicense). Circa 800 esercizi, nomi e istruzioni in inglese, 2 foto ciascuno.
//
// Come funziona:
//  - L'elenco (un file JSON) viene scaricato UNA volta, trasformato e salvato nel database
//    locale come esercizi "non personalizzati": come quelli di serie, non vanno nel cloud.
//  - Ogni esercizio ha un id calcolato dal suo nome nel catalogo, quindi lo stesso esercizio
//    ha lo stesso id su telefono e PC (le schede sincronizzate lo ritrovano).
//  - Le foto NON vengono scaricate ora: si caricano da internet quando apri l'esercizio e
//    il service worker le tiene in memoria per rivederle offline.
import * as db from './db.js';

const BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main';
export const CATALOG_URL = `${BASE}/dist/exercises.json`;
export const IMAGE_BASE = `${BASE}/exercises/`;
const CATALOG_DATE = '2026-01-01T00:00:00.000Z';
const META_KEY = 'catalog';

// Muscoli del catalogo -> gruppi muscolari dell'app
const MUSCLES = {
  abdominals: 'addome', abductors: 'glutei', adductors: 'quadricipiti', biceps: 'bicipiti',
  calves: 'polpacci', chest: 'petto', forearms: 'avambracci', glutes: 'glutei',
  hamstrings: 'femorali', lats: 'schiena', 'lower back': 'schiena', 'middle back': 'schiena',
  neck: 'spalle', quadriceps: 'quadricipiti', shoulders: 'spalle', traps: 'spalle', triceps: 'tricipiti',
};

// Attrezzi del catalogo -> attrezzi in italiano
const EQUIPMENT = {
  'body only': 'corpo libero', machine: 'macchina', cable: 'cavi', dumbbell: 'manubri',
  barbell: 'bilanciere', kettlebells: 'kettlebell', bands: 'elastici', 'e-z curl bar': 'bilanciere EZ',
  'medicine ball': 'palla medica', 'exercise ball': 'fitball', 'foam roll': 'foam roller', other: 'altro',
};

const LEVELS = { beginner: 'principiante', intermediate: 'intermedio', expert: 'avanzato' };
const CATEGORIES = {
  strength: 'forza', stretching: 'stretching', cardio: 'cardio', powerlifting: 'powerlifting',
  strongman: 'strongman', 'olympic weightlifting': 'sollevamento olimpico', plyometrics: 'pliometria',
};

/** Hash a 53 bit (cyrb53): stesso testo, stesso numero, su ogni dispositivo. */
function hash53(str) {
  let h1 = 0xdeadbeef; let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** UUID valido e stabile per un esercizio del catalogo (diverso da quelli di serie, che finiscono con 0000...). */
export function catalogUuid(catalogId) {
  const hex = hash53(`cosimik-catalog:${catalogId}`).toString(16).padStart(14, '0').slice(-12);
  return `00000000-0000-4000-9000-${hex}`;
}

const text = (v, max) => String(v ?? '').trim().slice(0, max);

/** Una voce del catalogo -> esercizio dell'app (oppure null se inutilizzabile). */
export function convert(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = text(raw.name, 90);
  const catalogId = text(raw.id || raw.name, 120);
  const primary = Array.isArray(raw.primaryMuscles) ? raw.primaryMuscles[0] : null;
  const group = MUSCLES[String(primary || '').toLowerCase()];
  if (!name || !catalogId || !group) return null;
  const equipment = EQUIPMENT[String(raw.equipment || 'other').toLowerCase()] || 'altro';
  const images = (Array.isArray(raw.images) ? raw.images : [])
    .filter((p) => typeof p === 'string' && p && !p.includes('..') && !/^[a-z]+:/i.test(p)).slice(0, 4);
  const instructions = (Array.isArray(raw.instructions) ? raw.instructions : [])
    .map((t) => text(t, 600)).filter(Boolean).slice(0, 20);
  return {
    id: catalogUuid(catalogId),
    name,
    muscleGroup: group,
    equipment,
    notes: '',
    isCustom: false,
    catalogId,
    category: CATEGORIES[String(raw.category || '').toLowerCase()] || text(raw.category, 30),
    level: LEVELS[String(raw.level || '').toLowerCase()] || '',
    instructions,
    images,
    updatedAt: CATALOG_DATE,
    deletedAt: null,
    dirty: 0,
  };
}

/** Elenco intero del catalogo -> esercizi dell'app, senza doppioni. */
export function convertAll(list) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const ex = convert(raw);
    if (!ex || seen.has(ex.id)) continue;
    seen.add(ex.id);
    out.push(ex);
  }
  return out;
}

/** Indirizzo di una foto del catalogo. */
export const imageUrl = (path) => IMAGE_BASE + String(path).split('/').map(encodeURIComponent).join('/');

/** Ricerca dei video su YouTube per un esercizio (si apre in una nuova scheda). */
export function youtubeUrl(exercise) {
  const suffix = exercise.catalogId ? 'exercise proper form' : 'esecuzione corretta';
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${exercise.name} ${suffix}`)}`;
}

/** { count, at } dell'ultima installazione, oppure undefined. */
export const catalogStatus = () => db.getMeta(META_KEY);

let installing = null;

/**
 * Scarica il catalogo e lo salva. Con force=false non fa nulla se è già installato.
 * Restituisce il numero di esercizi, oppure 0 se non c'era niente da fare.
 */
export function installCatalog({ force = false } = {}) {
  if (installing) return installing;
  installing = (async () => {
    if (!force && await catalogStatus()) return 0;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    let response;
    try {
      response = await fetch(CATALOG_URL, { signal: ctrl.signal, cache: 'no-cache' });
    } catch (err) {
      throw new Error(err.name === 'AbortError' ? 'Tempo scaduto: connessione troppo lenta.' : 'Impossibile scaricare il catalogo: controlla la connessione.');
    } finally { clearTimeout(timer); }
    if (!response.ok) throw new Error(`Il catalogo non è raggiungibile (errore ${response.status}).`);
    let json;
    try { json = await response.json(); } catch { throw new Error('Il catalogo scaricato non è leggibile.'); }
    const exercises = convertAll(json);
    if (exercises.length < 50) throw new Error('Il catalogo scaricato sembra incompleto: non è stato salvato nulla.');
    await db.saveCatalog(exercises);
    await db.setMeta(META_KEY, { count: exercises.length, at: new Date().toISOString() });
    window.dispatchEvent(new Event('catalog-changed'));
    return exercises.length;
  })().finally(() => { installing = null; });
  return installing;
}
