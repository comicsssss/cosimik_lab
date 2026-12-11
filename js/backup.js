// Backup manuale: esportazione e importazione di tutti i dati in un file JSON.
//
// Il file contiene esercizi personalizzati, schede, allenamenti e serie
// (gli esercizi di serie non servono: li ha già ogni installazione).
// Importando, i record con lo stesso identificativo vengono SOSTITUITI, gli altri aggiunti;
// tutto ciò che viene importato risulta "da inviare" e quindi arriva anche sul cloud.

import * as db from './db.js';
import { MUSCLE_GROUPS } from './seed.js';
import { nowISO } from './utils.js';

export const BACKUP_MARKER = 'cosimik-lab-backup';
const STORES = ['exercises', 'routines', 'sessions', 'sets'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v) => typeof v === 'string' && UUID.test(v);
const isDate = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isStr = (v) => typeof v === 'string';
const isNum = (v, min = -Infinity, max = Infinity) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

/** Un controllo per ogni archivio: restituisce il record pulito, oppure un messaggio d'errore (stringa). */
const VALIDATORS = {
  exercises(r) {
    if (!isId(r.id)) return 'id non valido';
    if (!isStr(r.name) || !r.name.trim()) return 'nome mancante';
    if (!MUSCLE_GROUPS.includes(r.muscleGroup)) return 'gruppo muscolare non valido';
    return {
      id: r.id, name: r.name.trim(), muscleGroup: r.muscleGroup,
      equipment: isStr(r.equipment) ? r.equipment : '', notes: isStr(r.notes) ? r.notes : '', isCustom: true,
    };
  },
  routines(r) {
    if (!isId(r.id)) return 'id non valido';
    if (!isStr(r.name) || !r.name.trim()) return 'nome mancante';
    if (!Array.isArray(r.days)) return 'giorni mancanti';
    const days = [];
    for (const d of r.days) {
      if (!d || !isStr(d.id) || !isStr(d.name) || !Array.isArray(d.items)) return 'giorno non valido';
      const items = [];
      for (const i of d.items) {
        if (!i || !isId(i.exerciseId) || !isInt(i.targetSets, 0, 100) || !isInt(i.targetReps, 0, 1000)
          || !isInt(i.restSec, 0, 3600)) return 'esercizio della scheda non valido';
        items.push({ exerciseId: i.exerciseId, targetSets: i.targetSets, targetReps: i.targetReps, restSec: i.restSec });
      }
      days.push({ id: d.id, name: d.name, items });
    }
    return {
      id: r.id, name: r.name.trim(), isActive: Boolean(r.isActive), days,
      createdAt: isDate(r.createdAt) ? r.createdAt : nowISO(),
    };
  },
  sessions(r) {
    if (!isId(r.id)) return 'id non valido';
    if (!isDate(r.startedAt)) return 'data di inizio non valida';
    if (r.endedAt != null && !isDate(r.endedAt)) return 'data di fine non valida';
    return {
      id: r.id,
      routineId: isStr(r.routineId) ? r.routineId : null,
      dayId: isStr(r.dayId) ? r.dayId : null,
      dayName: isStr(r.dayName) ? r.dayName : 'Allenamento',
      startedAt: r.startedAt,
      endedAt: r.endedAt ?? null,
      notes: isStr(r.notes) ? r.notes : '',
      ...(Array.isArray(r.plan) ? { plan: r.plan } : {}),
    };
  },
  sets(r) {
    if (!isId(r.id) || !isId(r.sessionId) || !isId(r.exerciseId)) return 'id non valido';
    if (!isInt(r.setNumber, 1, 1000)) return 'numero serie non valido';
    if (!isInt(r.reps, 0, 10000)) return 'ripetizioni non valide';
    if (!isNum(r.weightKg, 0, 10000)) return 'peso non valido';
    if (!isDate(r.completedAt)) return 'data non valida';
    return {
      id: r.id, sessionId: r.sessionId, exerciseId: r.exerciseId, setNumber: r.setNumber,
      reps: r.reps, weightKg: r.weightKg, completedAt: r.completedAt,
    };
  },
};

/** Costruisce il contenuto del file di backup (solo record non eliminati). */
export async function buildBackup() {
  const data = {};
  for (const store of STORES) {
    let records = await db.getAll(store);
    if (store === 'exercises') records = records.filter((e) => e.isCustom);
    data[store] = records.map(({ dirty, serverUpdatedAt, updatedAt, deletedAt, ...rest }) => rest); // eslint-disable-line no-unused-vars
  }
  return { app: BACKUP_MARKER, version: 1, exportedAt: nowISO(), data };
}

/** Legge e controlla un file di backup. Restituisce { ok, error?, records, invalid }. */
export function parseBackup(text) {
  let json;
  try { json = JSON.parse(text); } catch { return { ok: false, error: 'Il file non è un backup valido (non è un JSON leggibile).' }; }
  if (!json || json.app !== BACKUP_MARKER || typeof json.data !== 'object' || json.data === null) {
    return { ok: false, error: 'Questo file non è un backup di Cosimik Lab.' };
  }
  const records = {};
  const invalid = [];
  for (const store of STORES) {
    records[store] = [];
    const list = Array.isArray(json.data[store]) ? json.data[store] : [];
    list.forEach((raw, index) => {
      const result = raw && typeof raw === 'object' ? VALIDATORS[store](raw) : 'voce non valida';
      if (typeof result === 'string') invalid.push(`${store} #${index + 1}: ${result}`);
      else records[store].push(result);
    });
  }
  return { ok: true, records, invalid };
}

/** Quanti record verrebbero aggiunti e quanti sostituiti. */
export async function previewImport(records) {
  const preview = {};
  for (const store of STORES) {
    const existing = new Set((await db.getAll(store)).map((r) => r.id));
    const replaced = records[store].filter((r) => existing.has(r.id)).length;
    preview[store] = { total: records[store].length, replaced, added: records[store].length - replaced };
  }
  return preview;
}

/** Salva i record importati. Restituisce il numero totale di record salvati. */
export async function applyImport(records) {
  let total = 0;
  for (const store of STORES) {
    if (records[store].length) total += await db.saveMany(store, records[store]);
  }
  return total;
}
