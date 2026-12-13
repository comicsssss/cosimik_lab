// Allenamento in corso: serie con ripetizioni e kg, timer di recupero, note, riepilogo finale.
//
// Ogni serie completata viene salvata SUBITO nel database (nessun dato va perso se chiudi l'app).
// Se l'app si chiude o si ricarica, l'allenamento aperto viene ripreso da dove era.
import * as db from '../db.js';
import { escapeHtml, formatDuration, formatNum, nowISO } from '../utils.js';
import {
  DEFAULT_REST, ts, exerciseMap, getOpenSession, sessionSets, lastPerformance, sessionSummary,
} from '../data.js';
import { guard, toast, go, parseNumber, exerciseOptions, enhanceExerciseSelect } from '../ui.js';
import { openExerciseInfo } from './exerciseInfo.js';
import { renderStartPicker } from './startPicker.js';
import { sessionDetailHtml } from './sessionView.js';

// Stato che sopravvive al cambio di schermata (il timer continua anche se vai altrove e torni).
let rest = null; // { endsAt, totalSec, label, alerted }
let wakeLock = null;

export async function render(container) {
  const root = document.createElement('div');
  container.appendChild(root);
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  if (parts[1] === 'summary') return renderSummary(root, parts[2]);

  const session = await getOpenSession();
  if (!session) {
    releaseWakeLock();
    root.innerHTML = '<h1>Allenamento</h1><p class="muted">Nessun allenamento in corso. Scegli come iniziare:</p><div id="picker"></div>';
    return renderStartPicker(root.querySelector('#picker'));
  }
  return renderSession(root, session);
}

// ---------------------------------------------------------------------------
// Riepilogo (dopo "Termina allenamento")
// ---------------------------------------------------------------------------
async function renderSummary(root, sessionId) {
  const summary = await sessionSummary(sessionId);
  if (!summary) {
    root.innerHTML = '<div class="notice error">Allenamento non trovato.</div><a class="btn" href="#/home">Torna alla home</a>';
    return;
  }
  root.innerHTML = `
    <h1>Allenamento completato 💪</h1>
    <p class="muted">${escapeHtml(summary.session.dayName)}</p>
    ${sessionDetailHtml(summary)}
    <div class="row-actions"><a class="btn" href="#/home">Torna alla home</a>
      <a class="btn secondary" href="#/history">Vai allo storico</a></div>`;
}

// ---------------------------------------------------------------------------
// Wake Lock: tiene lo schermo acceso durante l'allenamento (se il browser lo permette)
// ---------------------------------------------------------------------------
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { /* non supportato o negato: si ignora */ }
}

function releaseWakeLock() {
  try { if (wakeLock) wakeLock.release(); } catch { /* niente */ }
  wakeLock = null;
}

// ---------------------------------------------------------------------------
// Allenamento
// ---------------------------------------------------------------------------

/** Piano dell'allenamento: gli esercizi previsti + quelli aggiunti al volo. */
async function resolvePlan(session, sets) {
  let plan = Array.isArray(session.plan) ? session.plan.map((p) => ({ ...p })) : null;
  if (!plan) { // allenamento ripreso da un altro dispositivo: lo ricostruiamo dalla scheda
    plan = [];
    if (session.routineId) {
      const routine = await db.getById('routines', session.routineId);
      const day = routine && routine.days.find((d) => d.id === session.dayId);
      if (day) plan = day.items.map((i) => ({ exerciseId: i.exerciseId, targetSets: i.targetSets, targetReps: i.targetReps, restSec: i.restSec }));
    }
  }
  for (const set of sets) {
    if (!plan.some((p) => p.exerciseId === set.exerciseId)) {
      plan.push({ exerciseId: set.exerciseId, targetSets: 0, targetReps: 10, restSec: DEFAULT_REST });
    }
  }
  return plan;
}

async function renderSession(root, initialSession) {
  let S = initialSession;
  const exMap = await exerciseMap();
  const allExercises = [...exMap.values()];
  let sets = await sessionSets(S.id);
  let plan = await resolvePlan(S, sets);
  const perf = new Map(); // esercizio -> serie dell'ultima volta (o null)

  async function ensurePerf(exerciseId) {
    if (!perf.has(exerciseId)) perf.set(exerciseId, await lastPerformance(exerciseId, S));
  }
  for (const p of plan) await ensurePerf(p.exerciseId);

  async function savePlan() {
    S = await db.save('sessions', { ...S, plan });
  }

  // ----- calcoli sulle serie già fatte -----
  const doneOf = (exerciseId) => {
    const byNumber = new Map();
    for (const s of sets) {
      if (s.exerciseId !== exerciseId) continue;
      const current = byNumber.get(s.setNumber);
      if (!current || ts(s.completedAt) >= ts(current.completedAt)) byNumber.set(s.setNumber, s);
    }
    return byNumber;
  };

  /** Valori proposti per una serie non ancora fatta. */
  function prefill(item, n, done) {
    if (n > 1 && done.get(n - 1)) return { reps: done.get(n - 1).reps, kg: done.get(n - 1).weightKg };
    const last = perf.get(item.exerciseId);
    if (last && last.length) { const q = last[n - 1] || last[last.length - 1]; return { reps: q.reps, kg: q.weightKg }; }
    return { reps: item.targetReps, kg: null };
  }

  // ----- HTML -----
  function rowHtml(item, n, done, override) {
    const completed = done.get(n);
    const v = completed ? { reps: completed.reps, kg: completed.weightKg } : (override || prefill(item, n, done));
    const kgText = v.kg === null || v.kg === undefined ? '' : formatNum(v.kg);
    const id = `${item.exerciseId}-${n}`;
    return `
      <div class="set-row${completed ? ' done' : ''}" data-ex="${escapeHtml(item.exerciseId)}" data-n="${n}">
        <div class="set-label"><span>Serie ${n}</span><span>${completed ? '✓ fatta' : ''}</span></div>
        <div class="set-controls">
          <div class="stepper">
            <button type="button" data-act="step" data-field="reps" data-delta="-1" aria-label="Meno una ripetizione">−</button>
            <input class="reps" inputmode="numeric" value="${v.reps ?? ''}" aria-label="Ripetizioni, serie ${n}" id="r-${id}" placeholder="rip">
            <button type="button" data-act="step" data-field="reps" data-delta="1" aria-label="Una ripetizione in più">+</button>
          </div>
          <div class="stepper">
            <button type="button" data-act="step" data-field="kg" data-delta="-0.5" aria-label="Meno 0,5 chilogrammi">−</button>
            <input class="kg" inputmode="decimal" value="${kgText}" aria-label="Chilogrammi, serie ${n}" id="k-${id}" placeholder="kg">
            <button type="button" data-act="step" data-field="kg" data-delta="0.5" aria-label="Più 0,5 chilogrammi">+</button>
          </div>
          ${completed
    ? '<button class="btn secondary set-done" type="button" data-act="undo" aria-label="Annulla serie">↩</button>'
    : '<button class="btn set-done" type="button" data-act="complete" aria-label="Serie completata">✓</button>'}
        </div>
      </div>`;
  }

  function cardHtml(item, overrides = new Map()) {
    const ex = exMap.get(item.exerciseId);
    const name = ex ? ex.name : 'Esercizio eliminato';
    const done = doneOf(item.exerciseId);
    const doneCount = done.size;
    const maxDone = Math.max(0, ...done.keys());
    const total = Math.max(item.targetSets, maxDone);

    if (item.skipped && doneCount === 0) {
      return `<div class="card ex-card skipped" data-card="${escapeHtml(item.exerciseId)}">
        <div class="ex-title"><h3>${escapeHtml(name)}</h3><span class="badge">saltato</span></div>
        <div class="row-actions"><button class="btn small secondary" data-act="unskip" data-ex="${escapeHtml(item.exerciseId)}" type="button">Riattiva</button></div>
      </div>`;
    }
    const last = perf.get(item.exerciseId);
    const lastText = last && last.length
      ? `Ultima volta: ${last.map((s) => `${s.reps}×${formatNum(s.weightKg)}`).join(' · ')}`
      : 'Prima volta con questo esercizio';
    let rows = '';
    for (let n = 1; n <= total; n++) rows += rowHtml(item, n, done, overrides.get(n));
    const lastIsPending = total > 0 && !done.has(total);
    return `
      <div class="card ex-card" data-card="${escapeHtml(item.exerciseId)}">
        <div class="ex-title"><h3>${escapeHtml(name)}</h3>
          ${ex ? `<button class="btn small secondary info-btn" data-act="info" data-ex="${escapeHtml(item.exerciseId)}" type="button" aria-label="Informazioni, foto e video">ⓘ</button>` : ''}
          <span class="small muted" data-progress>${doneCount}/${total} serie</span></div>
        <div class="ex-last">${escapeHtml(lastText)} · recupero ${item.restSec} s</div>
        ${rows || '<p class="muted small">Nessuna serie prevista: aggiungine una.</p>'}
        <div class="row-actions" data-ex="${escapeHtml(item.exerciseId)}">
          <button class="btn small secondary" data-act="add-set" type="button">+ Serie</button>
          ${lastIsPending ? '<button class="btn small secondary" data-act="remove-set" type="button">− Serie</button>' : ''}
          ${doneCount === 0 ? '<button class="btn small secondary" data-act="skip" type="button">Salta esercizio</button>' : ''}
        </div>
      </div>`;
  }

  root.innerHTML = `
    <div class="workout-head">
      <div><div class="small muted">${escapeHtml(S.dayName)}</div><div class="elapsed" id="elapsed">0:00</div></div>
      <button class="btn danger small" data-act="finish" type="button">Termina allenamento</button>
    </div>
    <div id="cards">${plan.map((p) => cardHtml(p)).join('') || '<div class="card empty"><p>Allenamento libero: aggiungi il primo esercizio qui sotto.</p></div>'}</div>
    <div class="card">
      <h2>Aggiungi un esercizio</h2>
      <div class="add-row">
        <select id="extra-select" aria-label="Esercizio da aggiungere">${exerciseOptions(allExercises)}</select>
        <button class="btn secondary" data-act="add-exercise" type="button">Aggiungi</button>
      </div>
    </div>
    <div class="card"><label for="notes">Note dell'allenamento</label>
      <textarea id="notes" placeholder="Come è andata, sensazioni, dolori…">${escapeHtml(S.notes || '')}</textarea></div>
    <div class="rest-bar" id="rest-bar" hidden>
      <span id="rest-label" class="small"></span><span class="time" id="rest-time">0:00</span>
      <button class="btn small secondary" data-act="rest-minus" type="button">−15 s</button>
      <button class="btn small secondary" data-act="rest-plus" type="button">+15 s</button>
      <button class="btn small" data-act="rest-skip" type="button" id="rest-skip">Salta</button>
    </div>`;

  enhanceExerciseSelect(root.querySelector('#extra-select'), allExercises);
  const cardsEl = root.querySelector('#cards');
  const restBar = root.querySelector('#rest-bar');

  /** Ridisegna la scheda di un esercizio, conservando ciò che hai scritto nelle serie non ancora fatte. */
  function repaintCard(exerciseId) {
    const old = cardsEl.querySelector(`[data-card="${CSS.escape(exerciseId)}"]`);
    const item = plan.find((p) => p.exerciseId === exerciseId);
    if (!old || !item) return;
    const overrides = new Map();
    old.querySelectorAll('.set-row:not(.done)').forEach((row) => {
      overrides.set(Number(row.dataset.n), { reps: row.querySelector('.reps').value, kg: parseNumber(row.querySelector('.kg').value) });
    });
    const tmp = document.createElement('div');
    tmp.innerHTML = cardHtml(item, overrides);
    old.replaceWith(tmp.firstElementChild);
  }

  // ----- lettura e controllo dei campi di una serie -----
  function readRow(row) {
    const reps = parseNumber(row.querySelector('.reps').value);
    const kg = parseNumber(row.querySelector('.kg').value);
    if (reps === null || Number.isNaN(reps) || !Number.isInteger(reps) || reps < 1 || reps > 999) {
      return { error: 'Scrivi le ripetizioni: un numero intero da 1 in su.', field: '.reps' };
    }
    const weight = kg === null ? 0 : kg; // vuoto = 0 kg (corpo libero)
    if (Number.isNaN(weight) || weight < 0 || weight > 1000) return { error: 'Il peso deve essere un numero da 0 in su.', field: '.kg' };
    if (Math.abs(weight * 2 - Math.round(weight * 2)) > 1e-9) return { error: 'Il peso va a passi di 0,5 kg (es. 22 oppure 22,5).', field: '.kg' };
    return { reps, weightKg: weight };
  }

  /** Aggiorna riga e contatore dopo un cambiamento, senza toccare le altre righe. */
  function repaintRow(exerciseId, n) {
    const card = cardsEl.querySelector(`[data-card="${CSS.escape(exerciseId)}"]`);
    const item = plan.find((p) => p.exerciseId === exerciseId);
    const row = card.querySelector(`.set-row[data-n="${n}"]`);
    const tmp = document.createElement('div');
    tmp.innerHTML = rowHtml(item, n, doneOf(exerciseId));
    row.replaceWith(tmp.firstElementChild);
    const done = doneOf(exerciseId);
    card.querySelector('[data-progress]').textContent = `${done.size}/${Math.max(item.targetSets, Math.max(0, ...done.keys()))} serie`;
  }

  // ----- timer di recupero -----
  function startRest(item) {
    const ex = exMap.get(item.exerciseId);
    rest = { endsAt: Date.now() + item.restSec * 1000, totalSec: item.restSec, label: ex ? ex.name : '', alerted: false };
    paintRest();
  }

  function paintRest() {
    if (!rest) { restBar.hidden = true; root.classList.remove('with-rest'); return; }
    const left = Math.ceil((rest.endsAt - Date.now()) / 1000);
    restBar.hidden = false;
    root.classList.add('with-rest');
    if (left > 0) {
      restBar.classList.remove('finished');
      root.querySelector('#rest-label').textContent = 'Recupero';
      root.querySelector('#rest-time').textContent = formatDuration(left);
      root.querySelector('#rest-skip').textContent = 'Salta';
    } else {
      restBar.classList.add('finished');
      root.querySelector('#rest-label').textContent = 'Recupero finito! Prossima serie';
      root.querySelector('#rest-time').textContent = '0:00';
      root.querySelector('#rest-skip').textContent = 'OK';
      if (!rest.alerted) {
        rest.alerted = true;
        try { navigator.vibrate?.([300, 150, 300]); } catch { /* niente */ }
      }
    }
  }

  // ----- orologio (tempo trascorso + timer) -----
  const elapsedEl = root.querySelector('#elapsed');
  const tick = () => {
    if (!root.isConnected) { clearInterval(timer); releaseWakeLock(); return; } // schermata lasciata
    elapsedEl.textContent = formatDuration((Date.now() - ts(S.startedAt)) / 1000);
    paintRest();
  };
  const timer = setInterval(tick, 500);
  tick();

  // Lo schermo acceso va richiesto di nuovo quando si torna sull'app.
  requestWakeLock();
  const onVisible = () => {
    if (!root.isConnected) { document.removeEventListener('visibilitychange', onVisible); return; }
    if (!document.hidden) { requestWakeLock(); tick(); }
  };
  document.addEventListener('visibilitychange', onVisible);

  // ----- azioni -----
  const completeSet = async (row) => {
    const exerciseId = row.dataset.ex;
    const n = Number(row.dataset.n);
    const result = readRow(row);
    if (result.error) { toast(result.error, 'error'); row.querySelector(result.field).focus(); return; }
    const saved = await db.save('sets', {
      sessionId: S.id, exerciseId, setNumber: n, reps: result.reps, weightKg: result.weightKg, completedAt: nowISO(),
    });
    sets.push(saved);
    repaintRow(exerciseId, n);
    // La serie successiva parte con lo stesso peso, se non l'hai già scelto tu.
    const next = root.querySelector(`.set-row[data-ex="${CSS.escape(exerciseId)}"][data-n="${n + 1}"]:not(.done)`);
    const nextKg = next && next.querySelector('.kg');
    if (nextKg && result.weightKg > 0 && (!nextKg.value.trim() || nextKg.dataset.auto === '1')) {
      nextKg.value = formatNum(result.weightKg);
      nextKg.dataset.auto = '1'; // proposto dall'app: se lo cambi tu, non viene più sovrascritto
    }
    startRest(plan.find((p) => p.exerciseId === exerciseId));
  };

  const undoSet = async (row) => {
    const exerciseId = row.dataset.ex;
    const n = Number(row.dataset.n);
    const set = doneOf(exerciseId).get(n);
    if (!set) return;
    await db.remove('sets', set.id);
    sets = sets.filter((s) => s.id !== set.id);
    repaintRow(exerciseId, n);
  };

  /** Modifica di una serie già fatta (cambio di ripetizioni o kg). */
  const editCompleted = async (row) => {
    const exerciseId = row.dataset.ex;
    const n = Number(row.dataset.n);
    const set = doneOf(exerciseId).get(n);
    if (!set) return;
    const result = readRow(row);
    if (result.error) { toast(result.error, 'error'); repaintRow(exerciseId, n); return; }
    if (result.reps === set.reps && result.weightKg === set.weightKg) return;
    const saved = await db.save('sets', { ...set, reps: result.reps, weightKg: result.weightKg });
    sets = sets.map((s) => (s.id === saved.id ? saved : s));
    repaintRow(exerciseId, n);
    toast('Serie aggiornata.', 'ok', 1500);
  };

  const step = async (btn) => {
    const row = btn.closest('.set-row');
    const input = row.querySelector(btn.dataset.field === 'kg' ? '.kg' : '.reps');
    const current = parseNumber(input.value);
    const base = current === null || Number.isNaN(current) ? 0 : current;
    const next = Math.max(0, Math.round((base + Number(btn.dataset.delta)) * 100) / 100);
    input.value = formatNum(next);
    delete input.dataset.auto;
    if (row.classList.contains('done')) await editCompleted(row);
  };

  const finish = async () => {
    if (sets.length === 0) {
      if (!confirm('Non hai registrato nessuna serie. Vuoi annullare questo allenamento?')) return;
      await db.remove('sessions', S.id);
      rest = null;
      releaseWakeLock();
      go('#/home');
      return;
    }
    if (!confirm('Terminare l\'allenamento?')) return;
    const notes = root.querySelector('#notes').value;
    await db.save('sessions', { ...S, notes, endedAt: nowISO() });
    rest = null;
    releaseWakeLock();
    go(`#/workout/summary/${S.id}`);
  };

  root.addEventListener('click', guard(async (ev) => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const row = btn.closest('.set-row');
    const exId = btn.closest('[data-ex]')?.dataset.ex || btn.dataset.ex;

    switch (act) {
      case 'step': return step(btn);
      case 'complete': return completeSet(row);
      case 'undo': return undoSet(row);
      case 'add-set': {
        const item = plan.find((p) => p.exerciseId === exId);
        const done = doneOf(exId);
        item.targetSets = Math.max(item.targetSets, Math.max(0, ...done.keys())) + 1;
        await savePlan();
        return repaintCard(exId);
      }
      case 'remove-set': {
        const item = plan.find((p) => p.exerciseId === exId);
        const done = doneOf(exId);
        const total = Math.max(item.targetSets, Math.max(0, ...done.keys()));
        if (total > 0 && !done.has(total)) {
          item.targetSets = total - 1;
          await savePlan();
          repaintCard(exId);
        }
        return undefined;
      }
      case 'skip':
      case 'unskip': {
        const item = plan.find((p) => p.exerciseId === exId);
        item.skipped = act === 'skip';
        await savePlan();
        return repaintCard(exId);
      }
      case 'info': openExerciseInfo(exMap.get(exId)); return undefined;
      case 'add-exercise': {
        const select = root.querySelector('#extra-select');
        if (!select.value) { toast('Scegli prima un esercizio dall\'elenco.', 'error'); return undefined; }
        if (plan.some((p) => p.exerciseId === select.value)) { toast('Questo esercizio è già nell\'allenamento.', 'error'); return undefined; }
        const item = { exerciseId: select.value, targetSets: 3, targetReps: 10, restSec: DEFAULT_REST };
        plan.push(item);
        await ensurePerf(item.exerciseId);
        await savePlan();
        if (cardsEl.querySelector('.empty')) cardsEl.innerHTML = '';
        const tmp = document.createElement('div');
        tmp.innerHTML = cardHtml(item);
        cardsEl.appendChild(tmp.firstElementChild);
        select.value = '';
        return undefined;
      }
      case 'rest-plus': if (rest) { rest.endsAt += 15000; rest.alerted = false; paintRest(); } return undefined;
      case 'rest-minus': if (rest) { rest.endsAt -= 15000; paintRest(); } return undefined;
      case 'rest-skip': rest = null; return paintRest();
      case 'finish': return finish();
      default: return undefined;
    }
  }));

  // Se scrivi tu il peso, non viene più cambiato in automatico.
  root.addEventListener('input', (ev) => { if (ev.target.classList && ev.target.classList.contains('kg')) delete ev.target.dataset.auto; });

  // Modifica diretta dei numeri di una serie già completata.
  root.addEventListener('change', guard(async (ev) => {
    const row = ev.target.closest('.set-row.done');
    if (row && (ev.target.classList.contains('reps') || ev.target.classList.contains('kg'))) await editCompleted(row);
    if (ev.target.id === 'notes') S = await db.save('sessions', { ...S, notes: ev.target.value });
  }));
}
