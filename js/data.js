// Funzioni di lettura e calcolo sui dati degli allenamenti, condivise dalle schermate.
import * as db from './db.js';
import { nowISO } from './utils.js';

export const DEFAULT_REST = 90; // secondi di recupero predefiniti

/** Istante di una data ISO in millisecondi (funziona anche con i formati ricevuti dal cloud). */
export const ts = (iso) => Date.parse(iso);

export const volumeOf = (sets) => sets.reduce((total, s) => total + s.reps * s.weightKg, 0);

/** Mappa id -> esercizio (solo quelli non eliminati). */
export async function exerciseMap() {
  const all = await db.getAll('exercises');
  return new Map(all.map((e) => [e.id, e]));
}

/** L'allenamento iniziato e non ancora terminato (il più recente), oppure null. */
export async function getOpenSession() {
  const open = (await db.getAll('sessions')).filter((s) => !s.endedAt);
  open.sort((a, b) => ts(b.startedAt) - ts(a.startedAt));
  return open[0] || null;
}

/** Serie di un allenamento, in ordine di esecuzione. */
export async function sessionSets(sessionId) {
  const sets = await db.getByIndex('sets', 'sessionId', sessionId);
  return sets.sort((a, b) => ts(a.completedAt) - ts(b.completedAt));
}

/**
 * Storico di un esercizio: un elemento per allenamento, dal più vecchio al più recente.
 * { session, sets, maxKg, volume }
 */
export async function exerciseHistory(exerciseId) {
  const [sets, sessions] = await Promise.all([
    db.getByIndex('sets', 'exerciseId', exerciseId),
    db.getAll('sessions'),
  ]);
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  const groups = new Map();
  for (const set of sets) {
    const session = sessionById.get(set.sessionId);
    if (!session) continue; // serie di un allenamento eliminato
    if (!groups.has(session.id)) groups.set(session.id, { session, sets: [] });
    groups.get(session.id).sets.push(set);
  }
  const list = [...groups.values()];
  for (const g of list) {
    g.sets.sort((a, b) => a.setNumber - b.setNumber || ts(a.completedAt) - ts(b.completedAt));
    g.maxKg = Math.max(...g.sets.map((s) => s.weightKg));
    g.volume = volumeOf(g.sets);
  }
  return list.sort((a, b) => ts(a.session.startedAt) - ts(b.session.startedAt));
}

/** Le serie dell'ultima volta che si è fatto l'esercizio (prima dell'allenamento indicato), o null. */
export async function lastPerformance(exerciseId, beforeSession) {
  const history = await exerciseHistory(exerciseId);
  const previous = history.filter((h) =>
    h.session.id !== beforeSession.id && ts(h.session.startedAt) < ts(beforeSession.startedAt));
  return previous.length ? previous[previous.length - 1].sets : null;
}

/** Il giorno della scheda da fare adesso: quello dopo l'ultimo svolto, a rotazione. */
export async function suggestedDay(routine) {
  if (!routine.days.length) return null;
  const sessions = (await db.getAll('sessions')).filter((s) => s.routineId === routine.id);
  sessions.sort((a, b) => ts(b.startedAt) - ts(a.startedAt));
  const last = sessions[0];
  const idx = last ? routine.days.findIndex((d) => d.id === last.dayId) : -1;
  return routine.days[(idx + 1) % routine.days.length];
}

/** Crea un nuovo allenamento (da un giorno di scheda, oppure libero). */
export async function startWorkout({ routine = null, day = null } = {}) {
  const plan = day
    ? day.items.map((i) => ({
      exerciseId: i.exerciseId, targetSets: i.targetSets, targetReps: i.targetReps, restSec: i.restSec,
    }))
    : [];
  return db.save('sessions', {
    routineId: routine ? routine.id : null,
    dayId: day ? day.id : null,
    dayName: day ? day.name : 'Allenamento libero',
    startedAt: nowISO(),
    endedAt: null,
    notes: '',
    plan, // resta solo su questo dispositivo, non viene sincronizzato
  });
}

/**
 * Riepilogo di un allenamento: serie raggruppate per esercizio, durata, volume e record personali.
 * Un record è un carico massimo più alto di tutti quelli degli allenamenti precedenti
 * (solo se l'esercizio era già stato fatto).
 */
export async function sessionSummary(sessionId) {
  const session = await db.getById('sessions', sessionId);
  if (!session) return null;
  const [sets, exMap] = await Promise.all([sessionSets(sessionId), exerciseMap()]);

  const byExercise = new Map();
  for (const set of sets) {
    if (!byExercise.has(set.exerciseId)) byExercise.set(set.exerciseId, []);
    byExercise.get(set.exerciseId).push(set);
  }
  const groups = [];
  const prs = [];
  for (const [exerciseId, list] of byExercise) {
    list.sort((a, b) => a.setNumber - b.setNumber || ts(a.completedAt) - ts(b.completedAt));
    const name = exMap.get(exerciseId)?.name ?? 'Esercizio eliminato';
    groups.push({ exerciseId, name, sets: list });

    const maxKg = Math.max(...list.map((s) => s.weightKg));
    const before = (await exerciseHistory(exerciseId)).filter((h) =>
      h.session.id !== session.id && ts(h.session.startedAt) < ts(session.startedAt));
    if (before.length) {
      const previousMax = Math.max(...before.map((h) => h.maxKg));
      if (maxKg > previousMax) prs.push({ exerciseId, name, kg: maxKg, previous: previousMax });
    }
  }
  const end = session.endedAt ? ts(session.endedAt) : Date.now();
  return {
    session,
    sets,
    groups,
    prs,
    volume: volumeOf(sets),
    durationSec: Math.max(0, (end - ts(session.startedAt)) / 1000),
  };
}
